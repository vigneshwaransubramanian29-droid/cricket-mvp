import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api } from '../../utils/api';
import CategoryTag from '../common/CategoryTag';
import AnonymousBadge from '../common/AnonymousBadge';
import UpvoteButton from '../common/UpvoteButton';
import { formatTimeAgo } from '../../utils/time';

function CommentItem({ comment, onReply }) {
  const [showReplyForm, setShowReplyForm] = useState(false);
  const [replyBody, setReplyBody] = useState('');
  const [replyAnonymous, setReplyAnonymous] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmitReply = async () => {
    if (!replyBody.trim()) return;
    setSubmitting(true);
    try {
      await onReply(comment.id, replyBody.trim(), replyAnonymous);
      setReplyBody('');
      setReplyAnonymous(false);
      setShowReplyForm(false);
    } catch {
      // error handled in parent
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={`comment-item ${comment.parent_id ? 'reply' : ''}`}>
      <div className="comment-header">
        {comment.is_anonymous ? (
          <AnonymousBadge />
        ) : (
          <span className="comment-author">
            {comment.author_display_name || comment.author_username || 'Unknown'}
          </span>
        )}
        <span className="comment-time">{formatTimeAgo(comment.created_at)}</span>
      </div>
      <div className="comment-body">{comment.body}</div>
      {!comment.parent_id && (
        <button className="btn-reply" onClick={() => setShowReplyForm(!showReplyForm)}>
          {showReplyForm ? 'Cancel' : 'Reply'}
        </button>
      )}
      {showReplyForm && (
        <div className="comment-form" style={{ marginTop: 10 }}>
          <textarea
            value={replyBody}
            onChange={(e) => setReplyBody(e.target.value)}
            placeholder="Write a reply..."
            rows={2}
          />
          <div className="comment-form-actions">
            <label className="anonymous-check" style={{ cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={replyAnonymous}
                onChange={(e) => setReplyAnonymous(e.target.checked)}
              />
              <div className="anonymous-check-label">
                <h4>Reply anonymously</h4>
              </div>
            </label>
            <button
              className="btn-comment"
              disabled={!replyBody.trim() || submitting}
              onClick={handleSubmitReply}
            >
              {submitting ? 'Posting...' : 'Reply'}
            </button>
          </div>
        </div>
      )}
      {comment.replies && comment.replies.map((reply) => (
        <CommentItem key={reply.id} comment={{ ...reply, parent_id: comment.id }} onReply={onReply} />
      ))}
    </div>
  );
}

export default function PostDetailPage() {
  const { id } = useParams();
  const [post, setPost] = useState(null);
  const [comments, setComments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [commentBody, setCommentBody] = useState('');
  const [commentAnonymous, setCommentAnonymous] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const fetchPost = async () => {
    try {
      const data = await api.get(`/posts/${id}`);
      setPost(data.post || data);
      setComments(data.comments || data.post?.comments || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPost();
  }, [id]);

  const handleSubmitComment = async (e) => {
    e.preventDefault();
    if (!commentBody.trim()) return;
    setSubmitting(true);
    try {
      await api.post(`/posts/${id}/comments`, {
        body: commentBody.trim(),
        is_anonymous: commentAnonymous,
      });
      setCommentBody('');
      setCommentAnonymous(false);
      await fetchPost();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleReply = async (parentId, body, isAnonymous) => {
    await api.post(`/posts/${id}/comments`, {
      body,
      parent_id: parentId,
      is_anonymous: isAnonymous,
    });
    await fetchPost();
  };

  if (loading) {
    return (
      <div className="loading-spinner">
        <div className="spinner" />
        Loading post...
      </div>
    );
  }

  if (error && !post) {
    return <div className="auth-error">{error}</div>;
  }

  if (!post) {
    return <div className="empty-state"><h3>Post not found</h3></div>;
  }

  return (
    <div className="post-detail-page">
      <div className="post-detail-card">
        <div className="post-detail-header">
          <UpvoteButton
            postId={post.id}
            initialCount={post.upvote_count || 0}
            initialVoted={post.user_has_upvoted || false}
          />
          <div>
            <h1 className="post-detail-title">{post.title}</h1>
            <div className="post-detail-meta">
              {post.is_anonymous ? (
                <AnonymousBadge />
              ) : (
                <span>
                  <strong>{post.author_display_name || post.author_username || 'Unknown'}</strong>
                </span>
              )}
              <span>{formatTimeAgo(post.created_at)}</span>
              {post.category && <CategoryTag category={post.category} />}
              {post.channel_name && (
                <Link to={`/channels/${post.channel_slug || ''}`} className="post-card-channel">
                  {post.channel_name}
                </Link>
              )}
            </div>
          </div>
        </div>
        <div className="post-detail-body">{post.body}</div>
      </div>

      <div className="comments-section">
        <h3>Comments ({comments.length})</h3>

        <form className="comment-form" onSubmit={handleSubmitComment}>
          <textarea
            value={commentBody}
            onChange={(e) => setCommentBody(e.target.value)}
            placeholder="Share your thoughts... All perspectives are valued here."
            rows={3}
          />
          <div className="comment-form-actions">
            <label className="anonymous-check" style={{ cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={commentAnonymous}
                onChange={(e) => setCommentAnonymous(e.target.checked)}
              />
              <div className="anonymous-check-label">
                <h4>Comment anonymously</h4>
              </div>
            </label>
            <button
              type="submit"
              className="btn-comment"
              disabled={!commentBody.trim() || submitting}
            >
              {submitting ? 'Posting...' : 'Post Comment'}
            </button>
          </div>
        </form>

        {comments.length === 0 ? (
          <div className="empty-state" style={{ padding: '30px 20px' }}>
            <p>No comments yet. Be the first to share your thoughts!</p>
          </div>
        ) : (
          <div className="comment-list">
            {comments.map((comment) => (
              <CommentItem key={comment.id} comment={comment} onReply={handleReply} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
