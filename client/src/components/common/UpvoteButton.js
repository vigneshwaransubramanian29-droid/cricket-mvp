import React, { useState } from 'react';
import { api } from '../../utils/api';

export default function UpvoteButton({ postId, initialCount = 0, initialVoted = false }) {
  const [count, setCount] = useState(initialCount);
  const [voted, setVoted] = useState(initialVoted);
  const [justVoted, setJustVoted] = useState(false);

  const handleToggle = async (e) => {
    e.stopPropagation();
    try {
      const res = await api.post(`/posts/${postId}/upvote`);
      setCount(res.upvote_count ?? (voted ? count - 1 : count + 1));
      setVoted(!voted);
      if (!voted) {
        setJustVoted(true);
        setTimeout(() => setJustVoted(false), 400);
      }
    } catch (err) {
      console.error('Upvote failed:', err);
    }
  };

  return (
    <button
      className={`upvote-btn ${voted ? 'active' : ''} ${justVoted ? 'just-voted' : ''}`}
      onClick={handleToggle}
      title={voted ? 'Remove upvote' : 'Upvote this post'}
    >
      <span className="upvote-arrow">{voted ? '\u25B2' : '\u25B3'}</span>
      <span>{count}</span>
    </button>
  );
}
