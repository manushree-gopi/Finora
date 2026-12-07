import React, { useState } from 'react';
import { requestPasswordReset } from '../utils/accountTypes';

// "Forgot password" screen: asks for the email and sends a reset link.
// Accounts saved only on this device (no server login) cannot be reset here.
function ForgotPassword({ onBack }) {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);

  const goBack = () => {
    if (typeof onBack === 'function') onBack();
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (loading) return;

    setError('');
    setMessage('');

    if (!email.trim()) return setError('Please enter your email.');

    setLoading(true);

    try {
      const result = await requestPasswordReset(email);

      if (!result || !result.ok) {
        setError((result && result.error) || 'Could not send the reset email.');
        return;
      }

      setMessage(result.message);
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

  return (
    <div style={page}>
      <div style={card}>
        <h2 style={{ margin: '0 0 8px', fontSize: '24px' }}>Forgot your password?</h2>
        <p style={{ margin: '0 0 20px', color: '#7b8499', fontSize: '14px', lineHeight: 1.6 }}>
          Enter your email and we will send you a link to choose a new password.
        </p>

        <form onSubmit={handleSubmit} noValidate>
          <label
            htmlFor="forgot-email"
            style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}
          >
            Email address
          </label>
          <input
            id="forgot-email"
            style={input}
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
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

          {message && (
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
                lineHeight: 1.5,
              }}
            >
              {message} Please also check your spam folder.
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
            {loading ? 'Please wait...' : 'Send reset link'}
          </button>
        </form>

        <p style={{ margin: '16px 0 0', fontSize: '12px', color: '#a0a6b5', lineHeight: 1.5 }}>
          Accounts saved only on this device (no server login) cannot be reset.
        </p>

        <button
          type="button"
          onClick={goBack}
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
      </div>
    </div>
  );
}

export default ForgotPassword;