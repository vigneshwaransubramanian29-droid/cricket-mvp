const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticate } = require('../middleware/auth');

// GET /api/posts - list posts with filters
router.get('/', async (req, res) => {
  try {
    const {
      channel_id,
      category,
      sort = 'latest',
      search,
      page = 1,
      limit = 20
    } = req.query;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const offset = (pageNum - 1) * limitNum;

    let where = ['1=1'];
    let params = [];

    if (channel_id) {
      where.push('p.channel_id = ?');
      params.push(channel_id);
    }

    if (category) {
      where.push('p.category = ?');
      params.push(category);
    }

    if (search) {
      where.push('(p.title LIKE ? OR p.body LIKE ?)');
      params.push(`%${search}%`, `%${search}%`);
    }

    let orderBy;
    if (sort === 'popular') {
      orderBy = 'p.upvote_count DESC, p.created_at DESC';
    } else if (sort === 'trending') {
      where.push("p.created_at >= datetime('now', '-7 days')");
      orderBy = 'p.upvote_count DESC, p.created_at DESC';
    } else {
      orderBy = 'p.created_at DESC';
    }

    const whereClause = where.join(' AND ');

    const countRow = await db.get(
      `SELECT COUNT(*) AS total FROM posts p WHERE ${whereClause}`,
      params
    );

    const posts = await db.all(`
      SELECT p.*,
        CASE WHEN p.is_anonymous = 1 THEN NULL ELSE u.id END AS author_user_id,
        CASE WHEN p.is_anonymous = 1 THEN 'Anonymous' ELSE u.display_name END AS author_display_name,
        CASE WHEN p.is_anonymous = 1 THEN NULL ELSE u.username END AS author_username,
        CASE WHEN p.is_anonymous = 1 THEN '#9CA3AF' ELSE u.avatar_color END AS author_avatar_color,
        c.name AS channel_name,
        c.slug AS channel_slug,
        c.icon AS channel_icon
      FROM posts p
      JOIN users u ON u.id = p.author_id
      JOIN channels c ON c.id = p.channel_id
      WHERE ${whereClause}
      ORDER BY ${orderBy}
      LIMIT ? OFFSET ?
    `, [...params, limitNum, offset]);

    res.json({
      posts,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total: countRow.total,
        totalPages: Math.ceil(countRow.total / limitNum)
      }
    });
  } catch (err) {
    console.error('List posts error:', err);
    res.status(500).json({ error: 'Failed to fetch posts' });
  }
});

// POST /api/posts - create a post
router.post('/', authenticate, async (req, res) => {
  try {
    const { title, body, channel_id, is_anonymous = false, category } = req.body;

    if (!title || !body || !channel_id) {
      return res.status(400).json({ error: 'Title, body, and channel_id are required' });
    }

    const channel = await db.get('SELECT id FROM channels WHERE id = ?', [channel_id]);
    if (!channel) {
      return res.status(404).json({ error: 'Channel not found' });
    }

    const result = await db.run(
      `INSERT INTO posts (title, body, author_id, channel_id, is_anonymous, category)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [title, body, req.user.id, channel_id, is_anonymous ? 1 : 0, category || null]
    );

    const post = await db.get('SELECT * FROM posts WHERE id = ?', [result.lastID]);
    res.status(201).json({ post });
  } catch (err) {
    console.error('Create post error:', err);
    res.status(500).json({ error: 'Failed to create post' });
  }
});

// GET /api/posts/:id - single post with author and comments
router.get('/:id', async (req, res) => {
  try {
    const post = await db.get(`
      SELECT p.*,
        CASE WHEN p.is_anonymous = 1 THEN NULL ELSE u.id END AS author_user_id,
        CASE WHEN p.is_anonymous = 1 THEN 'Anonymous' ELSE u.display_name END AS author_display_name,
        CASE WHEN p.is_anonymous = 1 THEN NULL ELSE u.username END AS author_username,
        CASE WHEN p.is_anonymous = 1 THEN '#9CA3AF' ELSE u.avatar_color END AS author_avatar_color,
        c.name AS channel_name,
        c.slug AS channel_slug,
        c.icon AS channel_icon
      FROM posts p
      JOIN users u ON u.id = p.author_id
      JOIN channels c ON c.id = p.channel_id
      WHERE p.id = ?
    `, [req.params.id]);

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
    `, [req.params.id]);

    res.json({ post, comments });
  } catch (err) {
    console.error('Get post error:', err);
    res.status(500).json({ error: 'Failed to fetch post' });
  }
});

// PUT /api/posts/:id - update post (author only)
router.put('/:id', authenticate, async (req, res) => {
  try {
    const post = await db.get('SELECT * FROM posts WHERE id = ?', [req.params.id]);
    if (!post) {
      return res.status(404).json({ error: 'Post not found' });
    }

    if (post.author_id !== req.user.id) {
      return res.status(403).json({ error: 'You can only edit your own posts' });
    }

    const { title, body, category } = req.body;

    await db.run(
      `UPDATE posts SET
        title = COALESCE(?, title),
        body = COALESCE(?, body),
        category = COALESCE(?, category),
        updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [title || null, body || null, category || null, req.params.id]
    );

    const updated = await db.get('SELECT * FROM posts WHERE id = ?', [req.params.id]);
    res.json({ post: updated });
  } catch (err) {
    console.error('Update post error:', err);
    res.status(500).json({ error: 'Failed to update post' });
  }
});

// DELETE /api/posts/:id - delete post (author only)
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const post = await db.get('SELECT * FROM posts WHERE id = ?', [req.params.id]);
    if (!post) {
      return res.status(404).json({ error: 'Post not found' });
    }

    if (post.author_id !== req.user.id) {
      return res.status(403).json({ error: 'You can only delete your own posts' });
    }

    await db.run('DELETE FROM comments WHERE post_id = ?', [req.params.id]);
    await db.run('DELETE FROM upvotes WHERE post_id = ?', [req.params.id]);
    await db.run('DELETE FROM posts WHERE id = ?', [req.params.id]);

    res.json({ message: 'Post deleted successfully' });
  } catch (err) {
    console.error('Delete post error:', err);
    res.status(500).json({ error: 'Failed to delete post' });
  }
});

module.exports = router;
