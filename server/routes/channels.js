const express = require('express');
const router = express.Router();
const db = require('../db');

// GET /api/channels - list all channels with post counts
router.get('/', async (req, res) => {
  try {
    const channels = await db.all(`
      SELECT c.*,
        COUNT(p.id) AS post_count
      FROM channels c
      LEFT JOIN posts p ON p.channel_id = c.id
      GROUP BY c.id
      ORDER BY c.sort_order ASC, c.name ASC
    `);
    res.json({ channels });
  } catch (err) {
    console.error('List channels error:', err);
    res.status(500).json({ error: 'Failed to fetch channels' });
  }
});

// GET /api/channels/:slug - single channel with details
router.get('/:slug', async (req, res) => {
  try {
    const channel = await db.get(`
      SELECT c.*,
        COUNT(p.id) AS post_count
      FROM channels c
      LEFT JOIN posts p ON p.channel_id = c.id
      WHERE c.slug = ?
      GROUP BY c.id
    `, [req.params.slug]);

    if (!channel) {
      return res.status(404).json({ error: 'Channel not found' });
    }

    res.json({ channel });
  } catch (err) {
    console.error('Get channel error:', err);
    res.status(500).json({ error: 'Failed to fetch channel' });
  }
});

module.exports = router;
