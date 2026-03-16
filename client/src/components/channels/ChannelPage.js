import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { api } from '../../utils/api';
import PostCard from '../common/PostCard';
import SearchBar from '../common/SearchBar';

const CATEGORIES = [
  'All Categories',
  'Product Improvement',
  'AI Learning',
  'Internal Discussion',
  'Innovation Ideas',
  'Process Improvement',
];

export default function ChannelPage() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const [channel, setChannel] = useState(null);
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [category, setCategory] = useState('All Categories');
  const [sort, setSort] = useState('latest');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  useEffect(() => {
    api.get(`/channels/${slug}`)
      .then((data) => setChannel(data.channel || data))
      .catch((err) => setError(err.message));
  }, [slug]);

  useEffect(() => {
    if (!channel) return;
    setLoading(true);
    const params = new URLSearchParams();
    params.set('channel_id', channel.id);
    params.set('sort', sort);
    params.set('page', page);
    if (category !== 'All Categories') params.set('category', category);
    if (search) params.set('search', search);

    api.get(`/posts?${params.toString()}`)
      .then((data) => {
        setPosts(Array.isArray(data) ? data : data.posts || []);
        setTotalPages(data.total_pages || 1);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [channel, sort, category, search, page]);

  const handleSearch = useCallback((q) => {
    setSearch(q);
    setPage(1);
  }, []);

  if (error && !channel) {
    return <div className="auth-error">{error}</div>;
  }

  return (
    <div>
      {channel && (
        <div className="channel-header">
          <div className="channel-header-icon">{channel.icon || '\uD83D\uDCAC'}</div>
          <div className="channel-header-info">
            <h1>{channel.name}</h1>
            <p>{channel.description}</p>
          </div>
        </div>
      )}

      <div className="channel-toolbar">
        <select value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }}>
          {CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>{cat}</option>
          ))}
        </select>
        <select value={sort} onChange={(e) => { setSort(e.target.value); setPage(1); }}>
          <option value="latest">Latest</option>
          <option value="popular">Most Popular</option>
          <option value="trending">Trending</option>
        </select>
        <SearchBar onSearch={handleSearch} placeholder="Search in channel..." />
        <button className="btn-new-post" onClick={() => navigate('/posts/new')}>
          + New Post
        </button>
      </div>

      {loading ? (
        <div className="loading-spinner">
          <div className="spinner" />
          Loading posts...
        </div>
      ) : posts.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon">{'\uD83D\uDCDD'}</div>
          <h3>No posts found</h3>
          <p>Be the first to start a discussion in this channel!</p>
        </div>
      ) : (
        <>
          <div className="post-list">
            {posts.map((post) => (
              <PostCard key={post.id} post={post} />
            ))}
          </div>
          {totalPages > 1 && (
            <div className="pagination">
              <button disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
              {Array.from({ length: totalPages }, (_, i) => i + 1).slice(
                Math.max(0, page - 3),
                Math.min(totalPages, page + 2)
              ).map((p) => (
                <button
                  key={p}
                  className={p === page ? 'active' : ''}
                  onClick={() => setPage(p)}
                >
                  {p}
                </button>
              ))}
              <button disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Next</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
