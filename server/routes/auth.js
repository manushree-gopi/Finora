// server/routes/auth.js
// Signup, login, "who am I" and account-type change.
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

export default router;