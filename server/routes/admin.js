const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticate, requireAdmin } = require('../middleware/auth');

// All admin routes require authentication + admin role
router.use(authenticate);
router.use(requireAdmin);

// GET /api/admin/members - list all members
router.get('/members', async (req, res) => {
  try {
    const members = await db.all(`
      SELECT id, email, username, display_name, role, avatar_color, created_at, updated_at
      FROM users
      ORDER BY created_at DESC
    `);
    res.json({ members });
  } catch (err) {
    console.error('List members error:', err);
    res.status(500).json({ error: 'Failed to fetch members' });
  }
});

// DELETE /api/admin/members/:id - remove member
router.delete('/members/:id', async (req, res) => {
  try {
    const targetId = parseInt(req.params.id, 10);

    if (targetId === req.user.id) {
      return res.status(400).json({ error: 'You cannot remove yourself' });
    }

    const target = await db.get('SELECT id, email, username, display_name, role FROM users WHERE id = ?', [targetId]);
    if (!target) {
      return res.status(404).json({ error: 'Member not found' });
    }

    // Remove user's content
    await db.run('DELETE FROM upvotes WHERE user_id = ?', [targetId]);
    await db.run('DELETE FROM comments WHERE author_id = ?', [targetId]);
    // Update comment counts for posts that had comments from this user
    await db.run(`
      UPDATE posts SET comment_count = (
        SELECT COUNT(*) FROM comments WHERE comments.post_id = posts.id
      )
    `);
    // Delete posts and their associated data
    await db.run('DELETE FROM upvotes WHERE post_id IN (SELECT id FROM posts WHERE author_id = ?)', [targetId]);
    await db.run('DELETE FROM comments WHERE post_id IN (SELECT id FROM posts WHERE author_id = ?)', [targetId]);
    await db.run('DELETE FROM posts WHERE author_id = ?', [targetId]);
    await db.run('DELETE FROM users WHERE id = ?', [targetId]);

    // Log to audit
    await db.run(
      `INSERT INTO audit_logs (admin_id, action, target_user_id, details)
       VALUES (?, 'remove_member', ?, ?)`,
      [req.user.id, targetId, `Removed user: ${target.display_name} (${target.email})`]
    );

    res.json({ message: 'Member removed successfully' });
  } catch (err) {
    console.error('Remove member error:', err);
    res.status(500).json({ error: 'Failed to remove member' });
  }
});

// GET /api/admin/audit-logs - list audit logs
router.get('/audit-logs', async (req, res) => {
  try {
    const logs = await db.all(`
      SELECT al.*,
        u.display_name AS admin_display_name,
        u.username AS admin_username
      FROM audit_logs al
      JOIN users u ON u.id = al.admin_id
      ORDER BY al.created_at DESC
      LIMIT 100
    `);
    res.json({ logs });
  } catch (err) {
    console.error('List audit logs error:', err);
    res.status(500).json({ error: 'Failed to fetch audit logs' });
  }
});

module.exports = router;
