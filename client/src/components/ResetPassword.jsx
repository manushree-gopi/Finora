import React, { useState } from 'react';
import { resetPasswordWithToken } from '../utils/accountTypes';

// "Choose a new password" screen. The token comes from the link in the email.
function ResetPassword({ token, onDone }) {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  const finish = () => {
    if (typeof onDone === 'function') onDone();
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (loading) return;

    setError('');

    if (!newPassword || !confirmPassword) {
      return setError('Please fill in both password boxes.');
    }

    if (newPassword.length < 6) {
      return setError('New password must be at least 6 characters.');
    }

    if (newPassword !== confirmPassword) {
      return setError('The two passwords do not match.');
    }

    setLoading(true);

    try {
      const result = await resetPasswordWithToken({ token, newPassword });

      if (!result || !result.ok) {
        setError((result && result.error) || 'Could not reset the password.');
        return;
      }

      setSuccess(true);
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      console.error(err);
      setError('Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const page = {
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '24px',
    background: '#f3f5fb',
    fontFamily: "'Segoe UI', Arial, sans-serif",
    boxSizing: 'border-box',
  };

  const card = {
    width: '100%',
    maxWidth: '420px',
    background: '#fff',
    borderRadius: '18px',
    padding: '32px 28px',
    boxShadow: '0 20px 60px rgba(29,41,75,0.12)',
    color: '#17213b',
    boxSizing: 'border-box',
  };

  const input = {
    width: '100%',
    height: '46px',
    border: '1px solid #dfe3ed',
    borderRadius: '10px',
    padding: '0 14px',
    fontSize: '14px',
    marginBottom: '16px',
    boxSizing: 'border-box',
    color: '#17213b',
    background: '#fff',
  };

  const label = { display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' };

  const primaryButton = {
    width: '100%',
    border: 'none',
    borderRadius: '10px',
    padding: '14px',
    background: 'linear-gradient(100deg, #5145b8, #7565df)',
    color: '#fff',
    fontSize: '15px',
    fontWeight: 700,
    cursor: 'pointer',
  };

  return (
    <div style={page}>
      <div style={card}>
        {success ? (
          <>
            <h2 style={{ margin: '0 0 8px', fontSize: '24px' }}>Password changed</h2>
            <p style={{ margin: '0 0 20px', color: '#7b8499', fontSize: '14px', lineHeight: 1.6 }}>
              Your password has been changed. You can now log in with the new password.
            </p>
            <button type="button" style={primaryButton} onClick={finish}>
              Go to login
            </button>
          </>
        ) : (
          <>
            <h2 style={{ margin: '0 0 8px', fontSize: '24px' }}>Choose a new password</h2>
            <p style={{ margin: '0 0 20px', color: '#7b8499', fontSize: '14px', lineHeight: 1.6 }}>
              Enter your new password below.
            </p>

            <form onSubmit={handleSubmit} noValidate>
              <label htmlFor="reset-new" style={label}>New password</label>
              <input
                id="reset-new"
                style={input}
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
              />

              <label htmlFor="reset-confirm" style={label}>Confirm new password</label>
              <input
                id="reset-confirm"
                style={input}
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

              <button
                type="submit"
                disabled={loading}
                style={{
                  ...primaryButton,
                  cursor: loading ? 'not-allowed' : 'pointer',
                  opacity: loading ? 0.65 : 1,
                }}
              >
                {loading ? 'Please wait...' : 'Change password'}
              </button>
            </form>

            <button
              type="button"
              onClick={finish}
              style={{
                marginTop: '14px',
                border: 'none',
                background: 'none',
                color: '#5145b8',
                fontWeight: 700,
                fontSize: '13px',
                cursor: 'pointer',
                padding: 0,
              }}
            >
              Back to login
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export default ResetPassword;