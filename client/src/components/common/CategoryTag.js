import React from 'react';

const CATEGORY_CLASSES = {
  'Product Improvement': 'product-improvement',
  'AI Learning': 'ai-learning',
  'Internal Discussion': 'internal-discussion',
  'Innovation Ideas': 'innovation-ideas',
  'Process Improvement': 'process-improvement',
};

export default function CategoryTag({ category }) {
  if (!category) return null;

  const className = CATEGORY_CLASSES[category] || 'internal-discussion';

  return (
    <span className={`category-tag ${className}`}>
      {category}
    </span>
  );
}
