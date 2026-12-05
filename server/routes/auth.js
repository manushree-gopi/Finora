// server/routes/auth.js
// Signup, login, "who am I", account-type change and password change.
// Every route has try/catch, so a bad request never crashes the server.
// Success answers look like: { ok: true, token, user } (user has no passwordHash).

import express from 'express';
import bcrypt from 'bcryptjs';
import User, { ACCOUNT_TYPES } from '../models/User.js';
import { signToken, requireAuth } from '../middleware/auth.js';

const router = express.Router();

const MIN_PASSWORD_LENGTH = 6;
const MAX_PASSWORD_LENGTH = 100;
const BCRYPT_ROUNDS = 10;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Makes sure a value is a plain string (stops odd inputs like objects)
function cleanText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

// POST /api/auth/signup
// Body: { name, email, password, accountType }
router.post('/signup', async (req, res) => {
  try {
    const body = req.body || {};
    const name = cleanText(body.name);
    const email = cleanText(body.email).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    const accountType = cleanText(body.accountType) || 'student';

    if (!name) {
      return res.status(400).json({ error: 'Please enter your name.' });
    }

    if (!EMAIL_PATTERN.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email.' });
    }

    if (password.length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({
        error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
      });
    }

    if (password.length > MAX_PASSWORD_LENGTH) {
      return res.status(400).json({ error: 'Password is too long.' });
    }

    if (!ACCOUNT_TYPES.includes(accountType)) {
      return res.status(400).json({ error: 'Please choose a valid account type.' });
    }

    const existing = await User.findOne({ email });

    if (existing) {
      return res
        .status(409)
        .json({ error: 'This email is already registered. Please log in.' });
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const user = await User.create({ name, email, passwordHash, accountType });
    const token = signToken(user);

    res.status(201).json({ ok: true, token, user: user.toSafeJSON() });
  } catch (error) {
    // 11000 = duplicate email (two signups at the same moment)
    if (error && error.code === 11000) {
      return res
        .status(409)
        .json({ error: 'This email is already registered. Please log in.' });
    }

    console.error('Signup failed:', error && error.message);
    res.status(500).json({ error: 'Could not create the account. Try again.' });
  }
});

// POST /api/auth/login
// Body: { email, password }
router.post('/login', async (req, res) => {
  try {
    const body = req.body || {};
    const email = cleanText(body.email).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password) {
      return res.status(400).json({ error: 'Please enter email and password.' });
    }

    // passwordHash is hidden by default, so ask for it here
    const user = await User.findOne({ email }).select('+passwordHash');

    // Same message for "no such email" and "wrong password" (safer)
    const wrongMessage = 'Email or password is not correct.';

    if (!user || !user.passwordHash) {
      return res.status(401).json({ error: wrongMessage });
    }

    const matches = await bcrypt.compare(password, user.passwordHash);

    if (!matches) {
      return res.status(401).json({ error: wrongMessage });
    }

    const token = signToken(user);

    res.json({ ok: true, token, user: user.toSafeJSON() });
  } catch (error) {
    console.error('Login failed:', error && error.message);
    res.status(500).json({ error: 'Could not log in. Try again.' });
  }
});

// GET /api/auth/me   (needs the login token)
router.get('/me', requireAuth, (req, res) => {
  try {
    res.json({ ok: true, user: req.user.toSafeJSON() });
  } catch (error) {
    console.error('Me failed:', error && error.message);
    res.status(500).json({ error: 'Server error.' });
  }
});

// PATCH /api/auth/account-type   (needs the login token)
// Body: { accountType }
// Only the account type changes. No data is touched or deleted.
router.patch('/account-type', requireAuth, async (req, res) => {
  try {
    const accountType = cleanText(req.body && req.body.accountType);

    if (!ACCOUNT_TYPES.includes(accountType)) {
      return res.status(400).json({ error: 'Please choose a valid account type.' });
    }

    req.user.accountType = accountType;
    await req.user.save();

    res.json({ ok: true, user: req.user.toSafeJSON() });
  } catch (error) {
    console.error('Account type change failed:', error && error.message);
    res.status(500).json({ error: 'Could not change the account type.' });
  }
});

// PATCH /api/auth/password   (needs the login token)
// Body: { currentPassword, newPassword }
// Only the password hash changes. No data is touched or deleted.
// A wrong current password answers 400 (not 401), so the app does not
// think the login has expired.
router.patch('/password', requireAuth, async (req, res) => {
  try {
    const body = req.body || {};
    const currentPassword =
      typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword =
      typeof body.newPassword === 'string' ? body.newPassword : '';

    if (!currentPassword || !newPassword) {
      return res
        .status(400)
        .json({ error: 'Please enter your current and new password.' });
    }

    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({
        error: `New password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
      });
    }

    if (newPassword.length > MAX_PASSWORD_LENGTH) {
      return res.status(400).json({ error: 'New password is too long.' });
    }

    if (newPassword === currentPassword) {
      return res
        .status(400)
        .json({ error: 'New password must be different from the current one.' });
    }

    // req.user does not carry passwordHash, so load it again with the hash
    const user = await User.findById(req.user._id).select('+passwordHash');

    if (!user || !user.passwordHash) {
      return res.status(400).json({ error: 'Could not change the password.' });
    }

    const matches = await bcrypt.compare(currentPassword, user.passwordHash);

    if (!matches) {
      return res.status(400).json({ error: 'Current password is not correct.' });
    }

    user.passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    await user.save();

    res.json({ ok: true });
  } catch (error) {
    console.error('Password change failed:', error && error.message);
    res.status(500).json({ error: 'Could not change the password. Try again.' });
  }
});

export default router;