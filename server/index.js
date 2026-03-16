const express = require('express');
const cors = require('cors');
const path = require('path');
const { initialize } = require('./db');

const authRoutes = require('./routes/auth');
const channelRoutes = require('./routes/channels');
const postRoutes = require('./routes/posts');
const commentRoutes = require('./routes/comments');
const upvoteRoutes = require('./routes/upvotes');
const adminRoutes = require('./routes/admin');
const dashboardRoutes = require('./routes/dashboard');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());

// Serve static files from client build
app.use(express.static(path.join(__dirname, '..', 'client', 'build')));

// API routes
app.use('/api/auth', authRoutes);
app.use('/api/channels', channelRoutes);
app.use('/api/posts', postRoutes);
app.use('/api/posts', commentRoutes);
app.use('/api/posts', upvoteRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/dashboard', dashboardRoutes);

// SPA fallback - serve client index.html for non-API routes
app.get('*splat', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'client', 'build', 'index.html'));
});

// Initialize database and start server
async function start() {
  try {
    await initialize();
    app.listen(PORT, () => {
      console.log(`Agilysys Forum server running on port ${PORT}`);
    });
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
}

start();

module.exports = app;
