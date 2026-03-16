import React, { useState, useEffect } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../utils/api';

export default function Sidebar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [channels, setChannels] = useState([]);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    api.get('/channels')
      .then((data) => setChannels(Array.isArray(data) ? data : data.channels || []))
      .catch(() => setChannels([]));
  }, []);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const closeMobile = () => setMobileOpen(false);

  const userInitial = user?.display_name
    ? user.display_name.charAt(0).toUpperCase()
    : user?.username
      ? user.username.charAt(0).toUpperCase()
      : '?';

  return (
    <>
      <button className="hamburger-btn" onClick={() => setMobileOpen(!mobileOpen)}>
        {mobileOpen ? '\u2715' : '\u2630'}
      </button>

      <div className={`sidebar-overlay ${mobileOpen ? 'open' : ''}`} onClick={closeMobile} />

      <aside className={`sidebar ${mobileOpen ? 'open' : ''}`}>
        <div className="sidebar-header">
          <h1>AGILYSYS</h1>
          <p>Innovation Forum</p>
        </div>

        <nav className="sidebar-nav">
          <div className="sidebar-section-label">Main</div>
          <NavLink
            to="/"
            end
            className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
            onClick={closeMobile}
          >
            <span className="link-icon">{'\uD83D\uDCCA'}</span>
            Dashboard
          </NavLink>
          <NavLink
            to="/channels"
            className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
            onClick={closeMobile}
          >
            <span className="link-icon">{'\uD83D\uDCC1'}</span>
            All Channels
          </NavLink>

          {channels.length > 0 && (
            <>
              <div className="sidebar-section-label">Channels</div>
              {channels.map((ch) => (
                <NavLink
                  key={ch.id}
                  to={`/channels/${ch.slug}`}
                  className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
                  onClick={closeMobile}
                >
                  <span className="link-icon">{ch.icon || '\uD83D\uDCAC'}</span>
                  {ch.name}
                </NavLink>
              ))}
            </>
          )}

          {user?.role === 'admin' && (
            <>
              <div className="sidebar-section-label">Admin</div>
              <NavLink
                to="/admin"
                className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
                onClick={closeMobile}
              >
                <span className="link-icon">{'\u2699\uFE0F'}</span>
                Admin Panel
              </NavLink>
            </>
          )}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-user">
            <div className="sidebar-user-avatar">{userInitial}</div>
            <div className="sidebar-user-info">
              <div className="sidebar-user-name">{user?.display_name || user?.username}</div>
              <div className="sidebar-user-role">{user?.role || 'member'}</div>
            </div>
          </div>
          <button className="sidebar-logout" onClick={handleLogout}>
            Sign Out
          </button>
        </div>
      </aside>
    </>
  );
}
