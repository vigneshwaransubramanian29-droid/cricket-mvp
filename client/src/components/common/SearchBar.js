import React, { useState, useEffect, useRef } from 'react';

export default function SearchBar({ onSearch, placeholder = 'Search posts...' }) {
  const [query, setQuery] = useState('');
  const timerRef = useRef(null);

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      onSearch(query);
    }, 350);
    return () => clearTimeout(timerRef.current);
  }, [query, onSearch]);

  return (
    <div className="search-bar">
      <span className="search-icon">{'\uD83D\uDD0D'}</span>
      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={placeholder}
      />
    </div>
  );
}
