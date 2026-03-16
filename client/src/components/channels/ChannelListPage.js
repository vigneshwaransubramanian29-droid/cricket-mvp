import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../utils/api';

export default function ChannelListPage() {
  const [channels, setChannels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    api.get('/channels')
      .then((data) => setChannels(Array.isArray(data) ? data : data.channels || []))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="loading-spinner">
        <div className="spinner" />
        Loading channels...
      </div>
    );
  }

  if (error) {
    return <div className="auth-error">{error}</div>;
  }

  return (
    <div>
      <h1 className="page-title">Channels</h1>
      <p className="page-subtitle">Browse discussion channels and find your community.</p>

      {channels.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon">{'\uD83D\uDCC1'}</div>
          <h3>No channels available</h3>
          <p>Channels will appear here once they are created.</p>
        </div>
      ) : (
        <div className="channel-grid">
          {channels.map((channel) => (
            <div
              key={channel.id}
              className="channel-card"
              onClick={() => navigate(`/channels/${channel.slug}`)}
            >
              <div className="channel-card-icon">{channel.icon || '\uD83D\uDCAC'}</div>
              <h3>{channel.name}</h3>
              <p>{channel.description}</p>
              <div className="channel-card-stat">
                {channel.post_count ?? 0} post{(channel.post_count ?? 0) !== 1 ? 's' : ''}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
