import React, { useState, useEffect } from 'react';
import { api } from '../../utils/api';
import PostCard from '../common/PostCard';

export default function DashboardPage() {
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/dashboard')
      .then((data) => setDashboard(data))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="loading-spinner">
        <div className="spinner" />
        Loading dashboard...
      </div>
    );
  }

  if (error) {
    return <div className="auth-error">{error}</div>;
  }

  const stats = dashboard?.stats || {};
  const trending = dashboard?.trending || [];
  const latest = dashboard?.latest || [];
  const topUpvoted = dashboard?.top_upvoted || [];
  const aiHighlights = dashboard?.ai_highlights || [];

  return (
    <div className="dashboard-page">
      <h1 className="page-title">Dashboard</h1>
      <p className="page-subtitle">Welcome back! Here is what is happening across the forum.</p>

      <div className="stats-bar">
        <div className="stat-card">
          <div className="stat-icon">{'\uD83D\uDCDD'}</div>
          <div className="stat-value">{stats.total_posts ?? 0}</div>
          <div className="stat-label">Total Posts</div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">{'\uD83D\uDC65'}</div>
          <div className="stat-value">{stats.total_members ?? 0}</div>
          <div className="stat-label">Members</div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">{'\uD83D\uDCC1'}</div>
          <div className="stat-value">{stats.total_channels ?? 0}</div>
          <div className="stat-label">Channels</div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">{'\u2B06\uFE0F'}</div>
          <div className="stat-value">{stats.total_upvotes ?? 0}</div>
          <div className="stat-label">Upvotes</div>
        </div>
      </div>

      {trending.length > 0 && (
        <div className="dashboard-section">
          <div className="dashboard-section-header">
            <h2>Trending Ideas</h2>
          </div>
          <div className="post-list">
            {trending.map((post) => (
              <PostCard key={post.id} post={post} />
            ))}
          </div>
        </div>
      )}

      {latest.length > 0 && (
        <div className="dashboard-section">
          <div className="dashboard-section-header">
            <h2>Latest Discussions</h2>
          </div>
          <div className="post-list">
            {latest.map((post) => (
              <PostCard key={post.id} post={post} />
            ))}
          </div>
        </div>
      )}

      {topUpvoted.length > 0 && (
        <div className="dashboard-section">
          <div className="dashboard-section-header">
            <h2>Top Upvoted All Time</h2>
          </div>
          <div className="post-list">
            {topUpvoted.map((post) => (
              <PostCard key={post.id} post={post} />
            ))}
          </div>
        </div>
      )}

      {aiHighlights.length > 0 && (
        <div className="dashboard-section">
          <div className="dashboard-section-header">
            <h2>AI Learning Highlights</h2>
          </div>
          <div className="post-list">
            {aiHighlights.map((post) => (
              <PostCard key={post.id} post={post} />
            ))}
          </div>
        </div>
      )}

      {trending.length === 0 && latest.length === 0 && (
        <div className="empty-state">
          <div className="empty-icon">{'\uD83D\uDCA1'}</div>
          <h3>No posts yet</h3>
          <p>Be the first to share an idea or start a discussion!</p>
        </div>
      )}
    </div>
  );
}
