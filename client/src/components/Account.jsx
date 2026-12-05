import React, { useState } from 'react';
import { changePassword, getAuthToken } from '../utils/accountTypes';

// Account / Settings screen.
// Shows name and email (read-only) and a "Change password" form.
// Local-only accounts (no server login) cannot change the password here.
function Account({ user }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);

  const safeUser = user && typeof user === 'object' ? user : {};
  const hasServerLogin = Boolean(getAuthToken());

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (loading) return;

    setError('');
    setSuccess('');

    if (!currentPassword || !newPassword || !confirmPassword) {
      return setError('Please fill in all the password boxes.');
    }

    if (newPassword.length < 6) {
      return setError('New password must be at least 6 characters.');
    }

    if (newPassword !== confirmPassword) {
      return setError('New password and confirm password do not match.');
    }

    if (newPassword === currentPassword) {
      return setError('New password must be different from the current one.');
    }

    setLoading(true);

    try {
      const result = await changePassword({ currentPassword, newPassword });

      if (!result || !result.ok) {
        setError((result && result.error) || 'Could not change the password.');
        return;
      }

      setSuccess('Password changed successfully.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      console.error(err);
      setError('Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const cardStyle = {
    background: '#fff',
    borderRadius: '14px',
    padding: '24px',
    boxShadow: '0 4px 18px rgba(29,41,75,0.08)',
    marginBottom: '20px',
    maxWidth: '520px',
    color: '#17213b',
  };

  const labelStyle = {
    display: 'block',
    fontSize: '13px',
    fontWeight: 600,
    margin: '0 0 6px',
    color: '#34405a',
  };

  const inputStyle = {
    width: '100%',
    height: '44px',
    border: '1px solid #dfe3ed',
    borderRadius: '10px',
    padding: '0 12px',
    fontSize: '14px',
    marginBottom: '16px',
    boxSizing: 'border-box',
    color: '#17213b',
    background: '#fff',
  };

  const readOnlyStyle = {
    ...inputStyle,
    background: '#f3f5fb',
    color: '#5b6478',
  };

  return (
    <section className="expense-section">
      <div style={cardStyle}>
        <h3 style={{ margin: '0 0 16px' }}>Your account</h3>

        <label style={labelStyle} htmlFor="acc-name">Name</label>
        <input
          id="acc-name"
          style={readOnlyStyle}
          type="text"
          value={safeUser.name || ''}
          readOnly
        />

        <label style={labelStyle} htmlFor="acc-email">Email</label>
        <input
          id="acc-email"
          style={readOnlyStyle}
          type="text"
          value={safeUser.email || ''}
          readOnly
        />
      </div>

      <div style={cardStyle}>
        <h3 style={{ margin: '0 0 16px' }}>Change password</h3>

        {!hasServerLogin ? (
          <p style={{ margin: 0, color: '#7b8499', lineHeight: 1.6 }}>
            Password change needs a server login. This account is saved only on
            this device, so the password cannot be changed here.
          </p>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            <label style={labelStyle} htmlFor="acc-current">Current password</label>
            <input
              id="acc-current"
              style={inputStyle}
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
            />

            <label style={labelStyle} htmlFor="acc-new">New password</label>
            <input
              id="acc-new"
              style={inputStyle}
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
            />

            <label style={labelStyle} htmlFor="acc-confirm">Confirm new password</label>
            <input
              id="acc-confirm"
              style={inputStyle}
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
            />

            {error && (
              <div
                role="alert"
                style={{
                  background: '#fef2f2',
                  color: '#b91c1c',
                  border: '1px solid #fecaca',
                  borderRadius: '10px',
                  padding: '10px 14px',
                  fontSize: '13px',
                  marginBottom: '16px',
                }}
              >
                {error}
              </div>
            )}

            {success && (
              <div
                role="status"
                style={{
                  background: '#f0fdf4',
                  color: '#166534',
                  border: '1px solid #bbf7d0',
                  borderRadius: '10px',
                  padding: '10px 14px',
                  fontSize: '13px',
                  marginBottom: '16px',
                }}
              >
                {success}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              style={{
                width: '100%',
                border: 'none',
                borderRadius: '10px',
                padding: '14px',
                background: 'linear-gradient(100deg, #5145b8, #7565df)',
                color: '#fff',
                fontSize: '15px',
                fontWeight: 700,
                cursor: loading ? 'not-allowed' : 'pointer',
                opacity: loading ? 0.65 : 1,
              }}
            >
              {loading ? 'Please wait...' : 'Change password'}
            </button>
          </form>
        )}
      </div>
    </section>
  );
}

export default Account;