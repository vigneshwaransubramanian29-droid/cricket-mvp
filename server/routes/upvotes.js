const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticate } = require('../middleware/auth');

// POST /api/posts/:postId/upvote - toggle upvote
router.post('/:postId/upvote', authenticate, async (req, res) => {
  try {
    const post = await db.get('SELECT id FROM posts WHERE id = ?', [req.params.postId]);
    if (!post) {
      return res.status(404).json({ error: 'Post not found' });
    }

    const existing = await db.get(
      'SELECT id FROM upvotes WHERE user_id = ? AND post_id = ?',
      [req.user.id, req.params.postId]
    );

    let upvoted;
    if (existing) {
      // Remove upvote
      await db.run('DELETE FROM upvotes WHERE id = ?', [existing.id]);
      await db.run(
        'UPDATE posts SET upvote_count = MAX(0, upvote_count - 1) WHERE id = ?',
        [req.params.postId]
      );
      upvoted = false;
    } else {
      // Add upvote
      await db.run(
        'INSERT INTO upvotes (user_id, post_id) VALUES (?, ?)',
        [req.user.id, req.params.postId]
      );
      await db.run(
        'UPDATE posts SET upvote_count = upvote_count + 1 WHERE id = ?',
        [req.params.postId]
      );
      upvoted = true;
    }

    const updated = await db.get('SELECT upvote_count FROM posts WHERE id = ?', [req.params.postId]);

    res.json({ upvoted, upvote_count: updated.upvote_count });
  } catch (err) {
    console.error('Toggle upvote error:', err);
    res.status(500).json({ error: 'Failed to toggle upvote' });
  }
});

// GET /api/posts/:postId/upvote - check if current user upvoted
router.get('/:postId/upvote', authenticate, async (req, res) => {
  try {
    const existing = await db.get(
      'SELECT id FROM upvotes WHERE user_id = ? AND post_id = ?',
      [req.user.id, req.params.postId]
    );

    res.json({ upvoted: !!existing });
  } catch (err) {
    console.error('Check upvote error:', err);
    res.status(500).json({ error: 'Failed to check upvote status' });
  }
});

module.exports = router;
