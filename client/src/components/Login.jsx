import React, { useState } from 'react';
import { ACCOUNT_TYPES, DEFAULT_TYPE, signupUser, loginUser } from '../utils/accountTypes';

function Login({ onLogin, onForgot = () => {} }) {
  const [isSignup, setIsSignup] = useState(true);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [userType, setUserType] = useState(DEFAULT_TYPE);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;
    setError('');

    if (isSignup && !name.trim()) return setError('Please enter your name');
    if (!email.trim() || !password.trim()) return setError('Please enter email and password');
    if (isSignup && password.length < 6) return setError('Password must be at least 6 characters');

    setLoading(true);
    try {
      const result = isSignup
        ? await signupUser({ name, email, password, accountType: userType })
        : await loginUser({ email, password });

      if (!result.ok) {
        setError(result.error);
        return;
      }
      // Login: userType comes from the saved profile, so it never overwrites the old type
      if (typeof onLogin === 'function') onLogin(result.user);
    } catch (err) {
      console.error(err);
      setError('Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const toggleMode = () => {
    setIsSignup((v) => !v);
    setError('');
  };

  return (
    <div className="auth-page">
      <style>{`
        * { box-sizing: border-box; }
        .auth-page { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 35px 20px; background: #f3f5fb; font-family: 'Segoe UI', Arial, sans-serif; color: #17213b; }
        .auth-container { width: 100%; max-width: 1050px; min-height: 650px; display: grid; grid-template-columns: 0.9fr 1.1fr; background: white; border-radius: 24px; overflow: hidden; box-shadow: 0 20px 60px rgba(29,41,75,0.12); }
        .auth-brand { background: linear-gradient(145deg, #172554, #312e81, #5145b8); color: white; padding: 55px 42px; display: flex; flex-direction: column; justify-content: space-between; }
        .brand-logo { font-size: 23px; font-weight: 800; letter-spacing: -0.5px; }
        .brand-logo span { color: #a5f3dc; }
        .brand-content h1 { font-size: 38px; line-height: 1.2; margin: 0 0 18px; }
        .brand-content p { color: #d7dcf5; line-height: 1.8; font-size: 15px; }
        .brand-art { margin-top: 35px; padding: 25px; border-radius: 18px; background: rgba(255,255,255,0.10); border: 1px solid rgba(255,255,255,0.15); }
        .art-icon { font-size: 52px; margin-bottom: 12px; }
        .art-title { font-size: 17px; font-weight: 700; }
        .art-text { color: #d7dcf5; font-size: 13px; margin-top: 7px; }
        .brand-footer { color: #c4c9e7; font-size: 12px; margin-top: 35px; }
        .auth-form-area { padding: 48px 55px; display: flex; flex-direction: column; justify-content: center; }
        .form-heading { font-size: 29px; font-weight: 750; margin: 0 0 8px; color: #17213b; }
        .form-subheading { color: #7b8499; font-size: 14px; margin: 0 0 28px; }
        .field-label { display: block; font-size: 13px; font-weight: 650; margin-bottom: 8px; color: #34405a; }
        .auth-input { width: 100%; height: 47px; border: 1px solid #dfe3ed; border-radius: 10px; padding: 0 14px; font-size: 14px; outline: none; margin-bottom: 18px; color: #17213b; background: #fff; transition: 0.2s; }
        .auth-input:focus { border-color: #6658d3; box-shadow: 0 0 0 3px rgba(102,88,211,0.10); }
        .account-heading { font-size: 14px; font-weight: 700; margin: 4px 0 12px; }
        .account-options { display: grid; gap: 9px; margin-bottom: 22px; }
        .account-card { display: flex; align-items: center; gap: 12px; padding: 12px; border: 1px solid #e1e5ef; border-radius: 11px; cursor: pointer; transition: 0.2s; background: white; }
        .account-card:hover { border-color: #8b80e5; background: #faf9ff; }
        .account-card.selected { border: 2px solid #6658d3; background: #f5f3ff; padding: 11px; }
        .account-icon { width: 39px; height: 39px; display: flex; align-items: center; justify-content: center; background: #eeecff; border-radius: 10px; font-size: 20px; flex-shrink: 0; }
        .account-name { font-size: 13px; font-weight: 700; color: #26304a; }
        .account-description { font-size: 11px; color: #7b8499; margin-top: 4px; }
        .account-radio { margin-left: auto; accent-color: #6658d3; width: 17px; height: 17px; }
        .auth-error { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; border-radius: 10px; padding: 10px 14px; font-size: 13px; margin-bottom: 16px; }
        .auth-button { width: 100%; border: none; border-radius: 10px; padding: 15px; background: linear-gradient(100deg, #5145b8, #7565df); color: white; font-size: 15px; font-weight: 700; cursor: pointer; transition: 0.2s; box-shadow: 0 7px 17px rgba(81,69,184,0.2); }
        .auth-button:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 10px 20px rgba(81,69,184,0.25); }
        .auth-button:disabled { opacity: 0.65; cursor: not-allowed; }
        .auth-switch { text-align: center; font-size: 13px; color: #7b8499; margin-top: 22px; }
        .auth-switch button { border: none; background: none; color: #5145b8; font-weight: 750; cursor: pointer; font-size: 13px; }
        .auth-note { text-align: center; color: #a0a6b5; font-size: 11px; margin-top: 25px; }
        @media (max-width: 760px) {
          .auth-container { grid-template-columns: 1fr; max-width: 480px; }
          .auth-brand { padding: 28px; }
          .brand-content { margin-top: 35px; }
          .brand-content h1 { font-size: 29px; }
          .brand-art { display: none; }
          .brand-footer { margin-top: 25px; }
          .auth-form-area { padding: 35px 25px; }
        }
      `}</style>

      <div className="auth-container">
        <section className="auth-brand">
          <div className="brand-logo">My<span>Money</span> Manager.</div>

          <div className="brand-content">
            <h1>Take control of your money.</h1>
            <p>A smarter way to manage your income, expenses, savings and everyday financial activities.</p>

            <div className="brand-art">
              <div className="art-icon">💳</div>
              <div className="art-title">Your money. Your decisions.</div>
              <div className="art-text">Plan better, spend smarter and stay organised.</div>
            </div>
          </div>

          <div className="brand-footer">Smart money management starts here.</div>
        </section>

        <section className="auth-form-area">
          <h2 className="form-heading">{isSignup ? 'Create your account' : 'Welcome back'}</h2>
          <p className="form-subheading">
            {isSignup ? 'Get started with your personal money manager.' : 'Sign in to continue managing your money.'}
          </p>

          <form onSubmit={handleSubmit} noValidate>
            {isSignup && (
              <>
                <label className="field-label" htmlFor="auth-name">Full name</label>
                <input
                  id="auth-name"
                  className="auth-input"
                  type="text"
                  placeholder="Enter your full name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="name"
                />
              </>
            )}

            <label className="field-label" htmlFor="auth-email">Email address</label>
            <input
              id="auth-email"
              className="auth-input"
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
            />

            <label className="field-label" htmlFor="auth-password">Password</label>
            <input
              id="auth-password"
              className="auth-input"
              type="password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={isSignup ? 'new-password' : 'current-password'}
            />

            {isSignup && (
              <>
                <div className="account-heading">Choose your account type</div>
                <div className="account-options">
                  {ACCOUNT_TYPES.map((type) => (
                    <label key={type.key} className={`account-card ${userType === type.key ? 'selected' : ''}`}>
                      <div className="account-icon">{type.icon}</div>
                      <div>
                        <div className="account-name">{type.title}</div>
                        <div className="account-description">{type.description}</div>
                      </div>
                      <input
                        className="account-radio"
                        type="radio"
                        name="userType"
                        value={type.key}
                        checked={userType === type.key}
                        onChange={() => setUserType(type.key)}
                      />
                    </label>
                  ))}
                </div>
              </>
            )}

            {error && <div className="auth-error" role="alert">{error}</div>}

            {!isSignup && (
              <div style={{ textAlign: 'right', margin: '-6px 0 14px' }}>
                <button
                  type="button"
                  onClick={onForgot}
                  style={{
                    border: 'none',
                    background: 'none',
                    color: '#5145b8',
                    fontWeight: 700,
                    fontSize: '13px',
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  Forgot password?
                </button>
              </div>
            )}

            <button className="auth-button" type="submit" disabled={loading}>
              {loading ? 'Please wait...' : isSignup ? 'Create Account →' : 'Login →'}
            </button>
          </form>

          <div className="auth-switch">
            {isSignup ? 'Already have an account? ' : "Don't have an account? "}
            <button type="button" onClick={toggleMode}>{isSignup ? 'Login' : 'Sign Up'}</button>
          </div>

          <div className="auth-note">Personal finance management made simple.</div>
        </section>
      </div>
    </div>
  );
}

export default Login;