import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../utils/api';

const CATEGORIES = [
  'Product Improvement',
  'AI Learning',
  'Internal Discussion',
  'Innovation Ideas',
  'Process Improvement',
];

export default function CreatePostPage() {
  const navigate = useNavigate();
  const [channels, setChannels] = useState([]);
  const [form, setForm] = useState({
    title: '',
    body: '',
    channel_id: '',
    category: CATEGORIES[0],
    is_anonymous: false,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/channels')
      .then((data) => {
        const list = Array.isArray(data) ? data : data.channels || [];
        setChannels(list);
        if (list.length > 0 && !form.channel_id) {
          setForm((f) => ({ ...f, channel_id: list[0].id }));
        }
      })
      .catch(() => {});
  }, []);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setForm({ ...form, [name]: type === 'checkbox' ? checked : value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!form.title.trim()) {
      setError('Title is required.');
      return;
    }
    if (!form.body.trim()) {
      setError('Post body is required.');
      return;
    }
    if (!form.channel_id) {
      setError('Please select a channel.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.post('/posts', {
        title: form.title.trim(),
        body: form.body.trim(),
        channel_id: Number(form.channel_id),
        category: form.category,
        is_anonymous: form.is_anonymous,
      });
      const postId = res.post?.id || res.id;
      navigate(`/posts/${postId}`);
    } catch (err) {
      setError(err.message || 'Failed to create post.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="create-post-page">
      <h1 className="page-title">Create New Post</h1>

      <div className="form-card">
        {error && <div className="auth-error">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="title">Title</label>
            <input
              id="title"
              name="title"
              type="text"
              value={form.title}
              onChange={handleChange}
              placeholder="Give your idea a clear title"
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="body">Description</label>
            <textarea
              id="body"
              name="body"
              value={form.body}
              onChange={handleChange}
              placeholder="Share your thoughts, ideas, or questions in detail..."
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="channel_id">Channel</label>
            <select
              id="channel_id"
              name="channel_id"
              value={form.channel_id}
              onChange={handleChange}
            >
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.icon || ''} {ch.name}
                </option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label htmlFor="category">Category</label>
            <select
              id="category"
              name="category"
              value={form.category}
              onChange={handleChange}
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <div className="anonymous-check">
              <input
                id="is_anonymous"
                name="is_anonymous"
                type="checkbox"
                checked={form.is_anonymous}
                onChange={handleChange}
              />
              <div className="anonymous-check-label">
                <h4>Post Anonymously</h4>
                <p>
                  Your identity will be hidden from other members. Only admins can see who
                  posted anonymous content. Feel free to share openly!
                </p>
              </div>
            </div>
          </div>

          <div className="form-actions">
            <button type="submit" className="btn-submit" disabled={loading}>
              {loading ? 'Publishing...' : 'Publish Post'}
            </button>
            <button type="button" className="btn-cancel" onClick={() => navigate(-1)}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
