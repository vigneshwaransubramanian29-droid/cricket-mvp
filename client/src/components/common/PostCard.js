import React from 'react';
import { useNavigate } from 'react-router-dom';
import CategoryTag from './CategoryTag';
import AnonymousBadge from './AnonymousBadge';
import UpvoteButton from './UpvoteButton';
import { formatTimeAgo } from '../../utils/time';

export default function PostCard({ post }) {
  const navigate = useNavigate();

  const bodyPreview = post.body && post.body.length > 150
    ? post.body.substring(0, 150) + '...'
    : post.body;

  const handleClick = () => {
    navigate(`/posts/${post.id}`);
  };

  return (
    <div className="post-card" onClick={handleClick}>
      <div className="post-card-vote">
        <UpvoteButton
          postId={post.id}
          initialCount={post.upvote_count || 0}
          initialVoted={post.user_has_upvoted || false}
        />
      </div>
      <div className="post-card-content">
        <div className="post-card-header">
          {post.category && <CategoryTag category={post.category} />}
        </div>
        <div className="post-card-title">{post.title}</div>
        {bodyPreview && <div className="post-card-body">{bodyPreview}</div>}
        <div className="post-card-meta">
          <span>
            {post.is_anonymous
              ? <AnonymousBadge />
              : <strong>{post.author_display_name || post.author_username || 'Unknown'}</strong>
            }
          </span>
          <span>{formatTimeAgo(post.created_at)}</span>
          <span>{'\uD83D\uDCAC'} {post.comment_count || 0}</span>
          {post.channel_name && (
            <span className="post-card-channel">{post.channel_name}</span>
          )}
        </div>
      </div>
    </div>
  );
}
