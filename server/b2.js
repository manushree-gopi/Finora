// server/b2.js
// Talks to Backblaze B2 (file storage). Only this file knows about B2.
// The keys come from .env (never written in code).
// Key (file name) in the bucket: userId/documentId

import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';

let client = null;

// Reads the B2 settings from .env. Returns null if something is missing.
function readSettings() {
  const keyId = process.env.B2_KEY_ID;
  const appKey = process.env.B2_APP_KEY;
  const bucket = process.env.B2_BUCKET;
  const endpoint = process.env.B2_ENDPOINT;
  const region = process.env.B2_REGION;

  if (!keyId || !appKey || !bucket || !endpoint || !region) {
    return null;
  }

  return { keyId, appKey, bucket, endpoint, region };
}

// True when all B2 settings are in .env
function isB2Ready() {
  return readSettings() !== null;
}

// Makes the S3 client once and reuses it.
// The two "WHEN_REQUIRED" lines are needed for B2 (the test worked only with them).
function getClient() {
  if (client) return client;

  const settings = readSettings();

  if (!settings) {
    throw new Error('B2 settings are missing in .env');
  }

  client = new S3Client({
    region: settings.region,
    endpoint: settings.endpoint,
    credentials: {
      accessKeyId: settings.keyId,
      secretAccessKey: settings.appKey,
    },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });

  return client;
}

// The name of the file inside the bucket. Each user has his own "folder".
function makeKey(userId, documentId) {
  const user = String(userId || '').trim();
  const doc = String(documentId || '').trim();

  if (!user || !doc) {
    throw new Error('userId and documentId are needed');
  }

  return `${user}/${doc}`;
}

// Saves a file (a Buffer) in B2
async function putFile(userId, documentId, buffer, contentType) {
  const settings = readSettings();

  if (!settings) throw new Error('B2 settings are missing in .env');

  await getClient().send(
    new PutObjectCommand({
      Bucket: settings.bucket,
      Key: makeKey(userId, documentId),
      Body: buffer,
      ContentType: contentType || 'application/octet-stream',
    })
  );
}

// Reads a file from B2. Returns { stream, contentType, size },
// or null when the file does not exist.
async function getFile(userId, documentId) {
  const settings = readSettings();

  if (!settings) throw new Error('B2 settings are missing in .env');

  try {
    const result = await getClient().send(
      new GetObjectCommand({
        Bucket: settings.bucket,
        Key: makeKey(userId, documentId),
      })
    );

    return {
      stream: result.Body,
      contentType: result.ContentType || 'application/octet-stream',
      size: result.ContentLength || 0,
    };
  } catch (error) {
    if (error && (error.name === 'NoSuchKey' || error.name === 'NotFound')) {
      return null;
    }

    throw error;
  }
}

// Deletes one file from B2 (no error if it is not there)
async function deleteFile(userId, documentId) {
  const settings = readSettings();

  if (!settings) throw new Error('B2 settings are missing in .env');

  await getClient().send(
    new DeleteObjectCommand({
      Bucket: settings.bucket,
      Key: makeKey(userId, documentId),
    })
  );
}

export { isB2Ready, putFile, getFile, deleteFile };