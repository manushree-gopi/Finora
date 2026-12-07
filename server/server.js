// server/server.js
// MyMoney AI server. The Gemini API key stays here (in .env), never in the browser.

import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import authRoutes from './routes/auth.js';
import dataRoutes from './routes/data.js';
import fileRoutes from './routes/files.js';
import { authLimiter, signupLimiter } from './middleware/rateLimit.js';
import passwordResetRoutes from './routes/passwordReset.js';
import { requireAuth } from './middleware/auth.js';
import {
  ALLOWED_IMAGE_TYPES,
  buildGeminiRequest,
  parseBillAnswer,
} from './aiBill.js';
import dns from 'node:dns';

// Some networks block the SRV lookup Node uses for MongoDB Atlas.
// Asking Google DNS directly fixes "querySrv ECONNREFUSED".
dns.setServers(['8.8.8.8', '8.8.4.4']);

const app = express();

// Render sits behind a proxy: needed so every visitor gets their own limit
app.set('trust proxy', 1);

const PORT = process.env.PORT || 5000;
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const MAX_IMAGE_CHARS = 14 * 1024 * 1024; // base64 text length
const THINKING_LEVEL = (process.env.GEMINI_THINKING_LEVEL || '').toLowerCase();
const THINKING_LEVELS = ['low', 'medium', 'high'];

app.use(cors({ origin: CLIENT_ORIGIN }));
app.use(express.json({ limit: '25mb' }));
// Slow down password guessing (must come before the auth routes)
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/password', authLimiter);
app.use('/api/auth/signup', signupLimiter);

// Forgot / reset password (before the auth routes)
app.use('/api/auth', passwordResetRoutes);

// Login / signup routes (MongoDB)
app.use('/api/auth', authRoutes);
app.use('/api/data', dataRoutes);
app.use('/api/files', fileRoutes);

// 1. Is the server running? (never shows the key itself)
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    hasKey: Boolean(process.env.GEMINI_API_KEY),
    model: process.env.GEMINI_MODEL || null,
  });
});

// 2. Which Gemini models can this key use?
app.get('/api/models', requireAuth, async (req, res) => {
  const key = process.env.GEMINI_API_KEY;

  if (!key) {
    return res.status(500).json({ error: 'GEMINI_API_KEY is missing in .env' });
  }

  try {
    const response = await fetch(`${GEMINI_URL}?pageSize=100`, {
      headers: { 'x-goog-api-key': key },
    });

    const data = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        error: (data.error && data.error.message) || 'Google API error',
      });
    }

    const models = (data.models || [])
      .filter(
        (item) =>
          item.supportedGenerationMethods &&
          item.supportedGenerationMethods.includes('generateContent')
      )
      .map((item) => item.name.replace('models/', ''));

    res.json({ count: models.length, models });
  } catch (error) {
    res.status(500).json({ error: 'Could not reach the Google API.' });
  }
});

// 3. Read a bill picture with the AI.
// Body: { image: "<base64 text, no data: prefix>", mimeType: "image/jpeg" }
// Answer: { ok: true, bill: { amount, language, vendor, date, billNumber,
//                             handwritten, confidence, text } }
app.post('/api/read-bill', requireAuth, async (req, res) => {
  const key = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL;

  if (!key || !model) {
    return res
      .status(500)
      .json({ error: 'GEMINI_API_KEY or GEMINI_MODEL is missing in .env' });
  }

  const { image, mimeType } = req.body || {};

  if (typeof image !== 'string' || image.length < 100) {
    return res.status(400).json({ error: 'No picture was sent.' });
  }

  if (!ALLOWED_IMAGE_TYPES.includes(mimeType)) {
    return res
      .status(400)
      .json({ error: 'Only JPG, PNG or WEBP pictures can be read.' });
  }

  if (image.length > MAX_IMAGE_CHARS) {
    return res.status(413).json({ error: 'The picture is too large.' });
  }

  let answer;

  const requestBody = buildGeminiRequest(image, mimeType);

  // Less thinking gives a much faster answer (set GEMINI_THINKING_LEVEL in .env)
  if (THINKING_LEVELS.includes(THINKING_LEVEL)) {
    requestBody.generationConfig.thinkingConfig = {
      thinkingLevel: THINKING_LEVEL,
    };
  }

  const startedAt = Date.now();

  try {
    const response = await fetch(
      `${GEMINI_URL}/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': key,
        },
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(90000),
      }
    );

    answer = await response.json().catch(() => ({}));

    console.log(`AI read: status ${response.status} in ${Date.now() - startedAt} ms`);

    if (!response.ok) {
      // Log only the status and message (never the key or the picture)
      console.error(
        'Gemini error',
        response.status,
        answer.error && answer.error.message
      );

      if (response.status === 429) {
        return res
          .status(429)
          .json({ error: 'The AI limit is reached. Please try again later.' });
      }

      return res
        .status(502)
        .json({ error: 'The AI service could not read this bill.' });
    }
  } catch (error) {
    if (error && error.name === 'TimeoutError') {
      return res.status(504).json({ error: 'The AI took too long. Try again.' });
    }

    console.error('Gemini request failed:', error && error.message);
    return res.status(502).json({ error: 'Could not reach the AI service.' });
  }

  try {
    res.json({ ok: true, bill: parseBillAnswer(answer) });
  } catch (error) {
    res.status(502).json({ error: error.message });
  }
});

// Errors from the body parser (too large, bad JSON) answered as JSON
app.use((error, req, res, next) => {
  if (error && error.type === 'entity.too.large') {
    return res.status(413).json({ error: 'The picture is too large.' });
  }

  if (error && error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Bad request.' });
  }

  console.error('Server error:', error && error.message);
  res.status(500).json({ error: 'Server error.' });
});

// Connect to MongoDB first, then start the server.
// If MongoDB cannot be reached, the server still starts (Gemini bill reader keeps working)
// and the login routes answer with a clear error instead of crashing.
const MONGODB_URI = process.env.MONGODB_URI;

async function connectDatabase() {
  if (!MONGODB_URI) {
    console.error('MONGODB_URI is missing in .env. Login will not work.');
    return;
  }

  try {
    await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    console.log('MongoDB connected.');
  } catch (error) {
    console.error('MongoDB connection failed:', error && error.message);
  }
}

// Stop requests from waiting forever when the database is down
mongoose.set('bufferCommands', false);

connectDatabase();

app.listen(PORT, () => {
  console.log(`MyMoney server running on http://localhost:${PORT}`);
});