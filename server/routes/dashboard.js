const express = require('express');
const router = express.Router();
const db = require('../db');

// GET /api/dashboard - dashboard data with trending, latest, top, AI highlights, stats
router.get('/', async (req, res) => {
  try {
    // Trending posts: top 5 by upvotes in last 7 days
    const trending = await db.all(`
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
      WHERE p.created_at >= datetime('now', '-7 days')
      ORDER BY p.upvote_count DESC, p.created_at DESC
      LIMIT 5
    `);

    // Latest posts: top 5 most recent
    const latest = await db.all(`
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
      ORDER BY p.created_at DESC
      LIMIT 5
    `);

    // Top upvoted all time: top 5
    const topUpvoted = await db.all(`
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
      ORDER BY p.upvote_count DESC, p.created_at DESC
      LIMIT 5
    `);

    // AI Learning highlights: top 5 from AI-related channels
    const aiHighlights = await db.all(`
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
      WHERE c.slug IN ('ai-best-practices', 'ai-learning-hub')
      ORDER BY p.upvote_count DESC, p.created_at DESC
      LIMIT 5
    `);

    // Stats
    const totalPosts = await db.get('SELECT COUNT(*) AS count FROM posts');
    const totalMembers = await db.get('SELECT COUNT(*) AS count FROM users');
    const totalChannels = await db.get('SELECT COUNT(*) AS count FROM channels');

    res.json({
      trending,
      latest,
      topUpvoted,
      aiHighlights,
      stats: {
        totalPosts: totalPosts.count,
        totalMembers: totalMembers.count,
        totalChannels: totalChannels.count
      }
    });
  } catch (err) {
    console.error('Dashboard error:', err);
    res.status(500).json({ error: 'Failed to fetch dashboard data' });
  }
});

module.exports = router;
