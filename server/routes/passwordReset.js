// server/routes/passwordReset.js
// "Forgot password" by email.
//   POST /api/auth/forgot-password  { email }
//   POST /api/auth/reset-password   { token, newPassword }
// The reset token is random. Only its SHA-256 hash is saved, and it expires in 1 hour.
// forgot-password gives the same answer whether the email exists or not.
// Every route has try/catch, so a bad request never crashes the server.

import crypto from 'node:crypto';
import express from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import User from '../models/User.js';
import { sendResetEmail } from '../mailer.js';

const router = express.Router();

const MIN_PASSWORD_LENGTH = 6;
const MAX_PASSWORD_LENGTH = 100;
const BCRYPT_ROUNDS = 10;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TOKEN_MS = 60 * 60 * 1000; // reset link works for 1 hour
const RESEND_WAIT_MS = 60 * 1000; // at most one email per minute for the same account

const forgotLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many reset requests. Please try again later.' },
});

const resetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { error: 'Too many attempts. Please wait 15 minutes and try again.' },
});

function cleanText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

const SAME_ANSWER = {
  ok: true,
  message: 'If this email has an account, a reset link has been sent.',
};

router.post('/forgot-password', forgotLimiter, async (req, res) => {
  try {
    const email = cleanText(req.body && req.body.email).toLowerCase();

    if (!EMAIL_PATTERN.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email.' });
    }

    const user = await User.findOne({ email }).select('+resetTokenExpires');

    if (user) {
      const issuedAt = user.resetTokenExpires
        ? user.resetTokenExpires.getTime() - TOKEN_MS
        : 0;

      // Do not send many emails to the same address in a short time
      if (Date.now() - issuedAt >= RESEND_WAIT_MS) {
        const token = crypto.randomBytes(32).toString('hex');

        user.resetTokenHash = hashToken(token);
        user.resetTokenExpires = new Date(Date.now() + TOKEN_MS);
        await user.save();

        const origin = (process.env.CLIENT_ORIGIN || 'http://localhost:5173').replace(/\/+$/, '');
        const sent = await sendResetEmail(email, `${origin}/?reset=${token}`);

        if (!sent) {
          console.error('Reset email could not be sent.');
        }
      }
    }

    res.json(SAME_ANSWER);
  } catch (error) {
    console.error('Forgot password failed:', error && error.message);
    res.status(500).json({ error: 'Could not send the reset email. Try again.' });
  }
});

router.post('/reset-password', resetLimiter, async (req, res) => {
  try {
    const body = req.body || {};
    const token = cleanText(body.token);
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    if (!token || token.length > 200) {
      return res.status(400).json({ error: 'This reset link is not valid.' });
    }

    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({
        error: `New password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
      });
    }

    if (newPassword.length > MAX_PASSWORD_LENGTH) {
      return res.status(400).json({ error: 'New password is too long.' });
    }

    const user = await User.findOne({
      resetTokenHash: hashToken(token),
      resetTokenExpires: { $gt: new Date() },
    }).select('+resetTokenHash +resetTokenExpires');

    if (!user) {
      return res
        .status(400)
        .json({ error: 'This reset link is invalid or has expired. Please ask for a new one.' });
    }

    user.passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    user.resetTokenHash = undefined; // the link works only once
    user.resetTokenExpires = undefined;
    await user.save();

    res.json({ ok: true });
  } catch (error) {
    console.error('Reset password failed:', error && error.message);
    res.status(500).json({ error: 'Could not reset the password. Try again.' });
  }
});

export default router;