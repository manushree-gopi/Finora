// server/routes/files.js
// Upload, download and delete of the real file content (stored in Backblaze B2).
// Every route needs the login token. A user can only touch his OWN files,
// because the B2 key is built from req.user._id (from the token, never from the browser).
// Every route has try/catch, so a bad request never crashes the server.

import express from 'express';
import multer from 'multer';
import mongoose from 'mongoose';
import { requireAuth } from '../middleware/auth.js';
import DocumentModel from '../models/Document.js';
import { isB2Ready, putFile, getFile, deleteFile } from '../b2.js';

const router = express.Router();

const MAX_FILE_BYTES = 50 * 1024 * 1024; // 50 MB

// Keeps the uploaded file in memory (max 50 MB, one file per request)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: 1 },
});

// Stops requests when the database is not ready yet
function requireDatabase(req, res, next) {
  if (mongoose.connection.readyState !== 1) {
    return res
      .status(503)
      .json({ error: 'Database is not ready yet. Please try again in a moment.' });
  }

  next();
}

// Stops requests when the B2 settings are missing in .env
function requireStorage(req, res, next) {
  if (!isB2Ready()) {
    return res.status(503).json({ error: 'File storage is not set up on the server.' });
  }

  next();
}

// The document id from the web address (text). Returns null if it looks wrong.
function readDocumentId(req) {
  const id = String((req.params && req.params.documentId) || '').trim();

  if (!id || id.length > 200 || id.includes('/') || id.includes('\\')) {
    return null;
  }

  return id;
}

// Document ids are usually text, but a number-looking id is matched both ways
function idCandidates(id) {
  const list = [id];

  if (/^-?\d+(\.\d+)?$/.test(id)) {
    const asNumber = Number(id);
    if (Number.isFinite(asNumber)) list.push(asNumber);
  }

  return list;
}

// Runs multer and answers a clear JSON error (too big, wrong field) instead of crashing
function receiveFile(req, res, next) {
  upload.single('file')(req, res, (error) => {
    if (!error) return next();

    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'The file is too large. The limit is 50 MB.' });
    }

    console.error('Upload failed:', error && error.message);
    return res.status(400).json({ error: 'Could not read the uploaded file.' });
  });
}

// POST /api/files/:documentId   (needs the login token)
// Body: multipart/form-data with one field called "file".
// The document details must already be saved (POST /api/data/documents).
router.post(
  '/:documentId',
  requireAuth,
  requireDatabase,
  requireStorage,
  receiveFile,
  async (req, res) => {
    try {
      const documentId = readDocumentId(req);

      if (!documentId) {
        return res.status(400).json({ error: 'Please give the document id.' });
      }

      if (!req.file || !req.file.buffer || req.file.size === 0) {
        return res.status(400).json({ error: 'No file was sent.' });
      }

      const userId = req.user._id;

      const document = await DocumentModel.findOne({
        userId,
        clientId: { $in: idCandidates(documentId) },
      });

      if (!document) {
        return res
          .status(404)
          .json({ error: 'Save the document details first, then upload the file.' });
      }

      await putFile(
        String(userId),
        documentId,
        req.file.buffer,
        req.file.mimetype
      );

      document.fileStored = true;
      await document.save();

      res.json({ ok: true, documentId, size: req.file.size });
    } catch (error) {
      console.error('File upload failed:', error && error.message);
      res.status(500).json({ error: 'Could not save the file.' });
    }
  }
);

// GET /api/files/:documentId   (needs the login token)
// Sends the file back to the browser.
router.get('/:documentId', requireAuth, requireStorage, async (req, res) => {
  try {
    const documentId = readDocumentId(req);

    if (!documentId) {
      return res.status(400).json({ error: 'Please give the document id.' });
    }

    const file = await getFile(String(req.user._id), documentId);

    if (!file) {
      return res.status(404).json({ error: 'File not found.' });
    }

    res.setHeader('Content-Type', file.contentType);

    if (file.size) {
      res.setHeader('Content-Length', String(file.size));
    }

    // If the connection breaks half way, stop quietly (no crash)
    file.stream.on('error', (error) => {
      console.error('File download stream failed:', error && error.message);
      res.destroy();
    });

    file.stream.pipe(res);
  } catch (error) {
    console.error('File download failed:', error && error.message);

    if (!res.headersSent) {
      res.status(500).json({ error: 'Could not read the file.' });
    }
  }
});

// DELETE /api/files/:documentId   (needs the login token)
// Deletes exactly ONE file (the file content only, not the document details).
router.delete(
  '/:documentId',
  requireAuth,
  requireDatabase,
  requireStorage,
  async (req, res) => {
    try {
      const documentId = readDocumentId(req);

      if (!documentId) {
        return res.status(400).json({ error: 'Please give the document id.' });
      }

      await deleteFile(String(req.user._id), documentId);

      await DocumentModel.updateOne(
        { userId: req.user._id, clientId: { $in: idCandidates(documentId) } },
        { $set: { fileStored: false } }
      );

      res.json({ ok: true, documentId });
    } catch (error) {
      console.error('File delete failed:', error && error.message);
      res.status(500).json({ error: 'Could not delete the file.' });
    }
  }
);

export default router;