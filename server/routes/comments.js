const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticate } = require('../middleware/auth');

// GET /api/posts/:postId/comments - threaded comments
router.get('/:postId/comments', async (req, res) => {
  try {
    const post = await db.get('SELECT id FROM posts WHERE id = ?', [req.params.postId]);
    if (!post) {
      return res.status(404).json({ error: 'Post not found' });
    }

    const comments = await db.all(`
      SELECT cm.*,
        CASE WHEN cm.is_anonymous = 1 THEN NULL ELSE u.id END AS author_user_id,
        CASE WHEN cm.is_anonymous = 1 THEN 'Anonymous' ELSE u.display_name END AS author_display_name,
        CASE WHEN cm.is_anonymous = 1 THEN NULL ELSE u.username END AS author_username,
        CASE WHEN cm.is_anonymous = 1 THEN '#9CA3AF' ELSE u.avatar_color END AS author_avatar_color
      FROM comments cm
      JOIN users u ON u.id = cm.author_id
      WHERE cm.post_id = ?
      ORDER BY cm.created_at ASC
    `, [req.params.postId]);

    // Build threaded structure
    const commentMap = {};
    const rootComments = [];

    comments.forEach(c => {
      c.replies = [];
      commentMap[c.id] = c;
    });

    comments.forEach(c => {
      if (c.parent_id && commentMap[c.parent_id]) {
        commentMap[c.parent_id].replies.push(c);
      } else {
        rootComments.push(c);
      }
    });

    res.json({ comments: rootComments });
  } catch (err) {
    console.error('List comments error:', err);
    res.status(500).json({ error: 'Failed to fetch comments' });
  }
});

// POST /api/posts/:postId/comments - create comment
router.post('/:postId/comments', authenticate, async (req, res) => {
  try {
    const post = await db.get('SELECT id FROM posts WHERE id = ?', [req.params.postId]);
    if (!post) {
      return res.status(404).json({ error: 'Post not found' });
    }

    const { body, parent_id, is_anonymous = false } = req.body;

    if (!body) {
      return res.status(400).json({ error: 'Comment body is required' });
    }

    if (parent_id) {
      const parent = await db.get(
        'SELECT id FROM comments WHERE id = ? AND post_id = ?',
        [parent_id, req.params.postId]
      );
      if (!parent) {
        return res.status(404).json({ error: 'Parent comment not found' });
      }
    }

    const result = await db.run(
      `INSERT INTO comments (body, author_id, post_id, parent_id, is_anonymous)
       VALUES (?, ?, ?, ?, ?)`,
      [body, req.user.id, req.params.postId, parent_id || null, is_anonymous ? 1 : 0]
    );

    // Update post comment_count
    await db.run(
      'UPDATE posts SET comment_count = comment_count + 1 WHERE id = ?',
      [req.params.postId]
    );

    const comment = await db.get(`
      SELECT cm.*,
        CASE WHEN cm.is_anonymous = 1 THEN NULL ELSE u.id END AS author_user_id,
        CASE WHEN cm.is_anonymous = 1 THEN 'Anonymous' ELSE u.display_name END AS author_display_name,
        CASE WHEN cm.is_anonymous = 1 THEN NULL ELSE u.username END AS author_username,
        CASE WHEN cm.is_anonymous = 1 THEN '#9CA3AF' ELSE u.avatar_color END AS author_avatar_color
      FROM comments cm
      JOIN users u ON u.id = cm.author_id
      WHERE cm.id = ?
    `, [result.lastID]);

    res.status(201).json({ comment });
  } catch (err) {
    console.error('Create comment error:', err);
    res.status(500).json({ error: 'Failed to create comment' });
  }
});

module.exports = router;
