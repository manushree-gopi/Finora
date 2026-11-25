// client/src/utils/fileHelpers.js
// Small helpers shared by every place that uploads a bill or document.

export const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 MB

export const ALLOWED_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

// Built-in document categories
export const DOCUMENT_CATEGORIES = [
  'Bills',
  'Receipts',
  'Rent',
  'Education',
  'Medical',
  'Insurance',
  'Department Documents',
  'Loan Agreements',
  'Other documents',
];

// 2048 -> "2.0 KB"
export const formatSize = (bytes) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

// A unique id for a document
export const newId = () =>
  `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

// Some phones give an empty type, so also check the file name
export const getFileType = (file) => {
  if (ALLOWED_TYPES.includes(file.type)) return file.type;

  const name = (file.name || '').toLowerCase();

  if (name.endsWith('.pdf')) return 'application/pdf';
  if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'image/jpeg';
  if (name.endsWith('.png')) return 'image/png';

  return null;
};

// Returns an error message, or an empty text when the file is fine
export const checkFile = (file) => {
  if (!getFileType(file)) {
    return 'Only PDF, JPG and PNG files can be uploaded.';
  }

  if (file.size > MAX_FILE_SIZE) {
    return `This file is ${formatSize(file.size)}. The maximum size is 50 MB.`;
  }

  return '';
};

// ---------------------------------------------------------------------------
// Duplicate bills and "Bill 1, Bill 2, Bill 3" versions
// ---------------------------------------------------------------------------

const toHex = (buffer) =>
  Array.from(new Uint8Array(buffer))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');

// A small fast hash, used only when the browser has no crypto.subtle
// (this happens on pages opened without https, for example on a phone)
const quickHash = (bytes) => {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;

  for (let i = 0; i < bytes.length; i++) {
    h1 = Math.imul(h1 ^ bytes[i], 2654435761);
    h2 = Math.imul(h2 ^ bytes[i], 1597334677);
  }

  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);

  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
};

// A "fingerprint" of the file contents. The same file always gives the same
// fingerprint, even if it was renamed.
export const getFileFingerprint = async (file) => {
  const buffer = await file.arrayBuffer();

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    return `sha256:${toHex(await crypto.subtle.digest('SHA-256', buffer))}`;
  }

  return `quick:${quickHash(new Uint8Array(buffer))}:${buffer.byteLength}`;
};

// The exact same file that is already saved
export const findExactDuplicate = (hash, documents) =>
  documents.find((item) => item.hash && item.hash === hash) || null;

// A different file that has the same bill number, or the same amount and date.
// Returns { doc, reason } or null.
export const findSimilarBill = (details, documents) => {
  if (!details) return null;

  if (details.billNumber) {
    const doc = documents.find(
      (item) =>
        item.billNumber &&
        item.billNumber.toUpperCase() === details.billNumber.toUpperCase()
    );

    if (doc) return { doc, reason: 'bill number' };
  }

  if (details.amount && details.date) {
    const doc = documents.find(
      (item) =>
        item.billAmount === details.amount && item.billDate === details.date
    );

    if (doc) return { doc, reason: 'amount and date' };
  }

  return null;
};

// "Home Rent - Bill 2" -> "Home Rent"
export const baseTitleOf = (title) =>
  String(title || '').replace(/\s*-\s*Bill\s*\d+\s*$/i, '').trim();

// All bills that are versions of the same bill (oldest first)
export const getVersionGroup = (documents, item) => {
  const rootId = item.versionOf || item.id;

  return documents
    .filter((entry) => entry.id === rootId || entry.versionOf === rootId)
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
};

// What to do when a similar bill already exists:
// the new one is saved as the next version (Bill 2, Bill 3 ...)
export const planBillVersion = (similar, documents) => {
  const group = getVersionGroup(documents, similar.doc);
  const rootId = similar.doc.versionOf || similar.doc.id;
  const root = documents.find((entry) => entry.id === rootId) || similar.doc;
  const number = group.length + 1;

  return {
    versionOf: rootId,
    number,
    title: `${baseTitleOf(root.title)} - Bill ${number}`,
    reason: similar.reason,
  };
};