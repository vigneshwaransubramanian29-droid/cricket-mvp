import React, { useState, useEffect } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../utils/api';
import { formatTimeAgo } from '../../utils/time';

export default function AdminPage() {
  const { user } = useAuth();
  const [members, setMembers] = useState([]);
  const [auditLog, setAuditLog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(null);

  useEffect(() => {
    if (user?.role !== 'admin') {
      setLoading(false);
      return;
    }

    Promise.all([
      api.get('/admin/members').catch(() => ({ members: [] })),
      api.get('/admin/audit-log').catch(() => ({ logs: [] })),
    ])
      .then(([membersData, logData]) => {
        setMembers(Array.isArray(membersData) ? membersData : membersData.members || []);
        setAuditLog(Array.isArray(logData) ? logData : logData.logs || []);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [user]);

  const handleRemoveMember = async (memberId) => {
    try {
      await api.delete(`/admin/members/${memberId}`);
      setMembers(members.filter((m) => m.id !== memberId));
      setConfirmDelete(null);
    } catch (err) {
      setError(err.message);
      setConfirmDelete(null);
    }
  };

  if (user?.role !== 'admin') {
    return (
      <div className="access-denied">
        <h2>Access Denied</h2>
        <p>You do not have permission to view this page. Admin access is required.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="loading-spinner">
        <div className="spinner" />
        Loading admin panel...
      </div>
    );
  }

  return (
    <div className="admin-page">
      <h1 className="page-title">Admin Panel</h1>

      {error && <div className="auth-error">{error}</div>}

      <div className="admin-section">
        <h2>Members ({members.length})</h2>
        {members.length === 0 ? (
          <p style={{ color: 'var(--text-muted)' }}>No members found.</p>
        ) : (
          <table className="admin-table">
            <thead>
              <tr>
                <th>Display Name</th>
                <th>Email</th>
                <th>Username</th>
                <th>Role</th>
                <th>Joined</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.id}>
                  <td>{member.display_name}</td>
                  <td>{member.email}</td>
                  <td>{member.username}</td>
                  <td>
                    <span className={`role-badge ${member.role}`}>
                      {member.role}
                    </span>
                  </td>
                  <td>{formatTimeAgo(member.created_at)}</td>
                  <td>
                    {member.role !== 'admin' && (
                      <button
                        className="btn-remove"
                        onClick={() => setConfirmDelete(member)}
                      >
                        Remove
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="admin-section">
        <h2>Audit Log</h2>
        {auditLog.length === 0 ? (
          <p style={{ color: 'var(--text-muted)' }}>No audit log entries yet.</p>
        ) : (
          <div className="audit-log-list">
            {auditLog.map((entry, idx) => (
              <div key={entry.id || idx} className="audit-log-item">
                <span className="audit-log-action">
                  {entry.action || entry.description}
                </span>
                <span> &mdash; {entry.performed_by || entry.user || 'System'}</span>
                <span className="audit-log-time">{formatTimeAgo(entry.created_at)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {confirmDelete && (
        <div className="modal-overlay" onClick={() => setConfirmDelete(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3>Remove Member</h3>
            <p>
              Are you sure you want to remove <strong>{confirmDelete.display_name}</strong> ({confirmDelete.email})?
              This action cannot be undone.
            </p>
            <div className="modal-actions">
              <button className="btn-modal-cancel" onClick={() => setConfirmDelete(null)}>
                Cancel
              </button>
              <button className="btn-modal-confirm" onClick={() => handleRemoveMember(confirmDelete.id)}>
                Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
