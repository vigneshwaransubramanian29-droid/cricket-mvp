const express = require('express');
const router = express.Router();
const db = require('../db');
const {
  hashPassword,
  verifyPassword,
  createSession,
  destroySession,
  authenticate
} = require('../middleware/auth');

// Random avatar colors
const AVATAR_COLORS = [
  '#4F46E5', '#7C3AED', '#DB2777', '#DC2626',
  '#EA580C', '#D97706', '#65A30D', '#059669',
  '#0891B2', '#2563EB', '#4338CA', '#6D28D9'
];

function randomColor() {
  return AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
}

// POST /api/auth/signup
router.post('/signup', async (req, res) => {
  try {
    const { email, username, display_name, password } = req.body;

    if (!email || !username || !display_name || !password) {
      return res.status(400).json({ error: 'All fields are required' });
    }

    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    const existing = await db.get(
      'SELECT id FROM users WHERE email = ? OR username = ?',
      [email, username]
    );
    if (existing) {
      return res.status(409).json({ error: 'Email or username already exists' });
    }

    const password_hash = await hashPassword(password);
    const avatar_color = randomColor();

    const result = await db.run(
      `INSERT INTO users (email, username, display_name, password_hash, role, avatar_color)
       VALUES (?, ?, ?, ?, 'member', ?)`,
      [email, username, display_name, password_hash, avatar_color]
    );

    const user = await db.get(
      'SELECT id, email, username, display_name, role, avatar_color, created_at FROM users WHERE id = ?',
      [result.lastID]
    );

    const token = createSession(user.id);

    res.status(201).json({ token, user });
  } catch (err) {
    console.error('Signup error:', err);
    res.status(500).json({ error: 'Failed to create account' });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const user = await db.get('SELECT * FROM users WHERE email = ?', [email]);
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const valid = await verifyPassword(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const token = createSession(user.id);

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        display_name: user.display_name,
        role: user.role,
        avatar_color: user.avatar_color,
        created_at: user.created_at
      }
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed' });
  }
});

// POST /api/auth/logout
router.post('/logout', authenticate, async (req, res) => {
  try {
    destroySession(req.token);
    res.json({ message: 'Logged out successfully' });
  } catch (err) {
    console.error('Logout error:', err);
    res.status(500).json({ error: 'Logout failed' });
  }
});

// GET /api/auth/me
router.get('/me', authenticate, async (req, res) => {
  try {
    res.json({ user: req.user });
  } catch (err) {
    console.error('Me error:', err);
    res.status(500).json({ error: 'Failed to get user info' });
  }
});

module.exports = router;
