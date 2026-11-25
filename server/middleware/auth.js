// server/middleware/auth.js
// Checks the login token (JWT) on a request.
// If the token is good, req.user is filled in and the request goes on.
// If not, the browser gets a clear JSON error (401) and nothing crashes.

import jwt from 'jsonwebtoken';
import User from '../models/User.js';

const TOKEN_DAYS = 7;

// Make a login token for a user (used by signup and login routes)
function signToken(user) {
  const secret = process.env.JWT_SECRET;

  if (!secret) {
    throw new Error('JWT_SECRET is missing in .env');
  }

  return jwt.sign({ sub: String(user._id) }, secret, {
    expiresIn: `${TOKEN_DAYS}d`,
  });
}

// Reads "Authorization: Bearer <token>" from the request
function readToken(req) {
  const header = req.headers && req.headers.authorization;

  if (typeof header !== 'string') {
    return null;
  }

  const parts = header.split(' ');

  if (parts.length !== 2 || parts[0] !== 'Bearer' || !parts[1]) {
    return null;
  }

  return parts[1];
}

// The "security guard": use it on routes that need a logged-in user
async function requireAuth(req, res, next) {
  try {
    const secret = process.env.JWT_SECRET;

    if (!secret) {
      console.error('JWT_SECRET is missing in .env');
      return res.status(500).json({ error: 'Server is not set up correctly.' });
    }

    const token = readToken(req);

    if (!token) {
      return res.status(401).json({ error: 'Please log in.' });
    }

    let payload;

    try {
      payload = jwt.verify(token, secret);
    } catch (error) {
      return res
        .status(401)
        .json({ error: 'Your login has expired. Please log in again.' });
    }

    const user = await User.findById(payload && payload.sub);

    if (!user) {
      return res
        .status(401)
        .json({ error: 'This account no longer exists. Please log in again.' });
    }

    req.user = user;
    next();
  } catch (error) {
    console.error('Auth check failed:', error && error.message);
    res.status(500).json({ error: 'Server error.' });
  }
}

export { signToken, requireAuth };