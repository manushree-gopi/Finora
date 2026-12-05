// server/middleware/rateLimit.js
// Stops people from guessing passwords again and again.
// Login and password change: only FAILED tries are counted (a normal user is never blocked).
// Signup: every try is counted.

import rateLimit from 'express-rate-limit';

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;

const authLimiter = rateLimit({
  windowMs: FIFTEEN_MINUTES,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { error: 'Too many attempts. Please wait 15 minutes and try again.' },
});

const signupLimiter = rateLimit({
  windowMs: ONE_HOUR,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many sign-ups from this network. Please try again later.' },
});

export { authLimiter, signupLimiter };