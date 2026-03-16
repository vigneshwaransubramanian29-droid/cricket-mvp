import React from 'react';

export default function AnonymousBadge() {
  return (
    <span className="anonymous-badge">
      <span className="mask-icon" role="img" aria-label="anonymous">&#128279;</span>
      Anonymous
    </span>
  );
}
