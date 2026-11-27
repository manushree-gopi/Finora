// client/src/utils/fileStore.js
// Stores uploaded files (PDF / images).
// - The file is ALWAYS saved in the browser's IndexedDB first (safe copy, works offline).
// - If there is a server login, it is also uploaded to the server (B2) in the background.
// - Reading: IndexedDB first, and if the file is not there, the server.
// Function names and return shapes are the same as before:
//   saveFile(id, file), getFile(id) -> { id, blob, name, type, size } | undefined, deleteFile(id)

import { uploadFile, downloadFile, deleteStoredFile, hasServerLogin } from './api';

const DB_NAME = 'mymoney-files';
const STORE_NAME = 'files';
const PENDING_KEY = 'mm_pending_files'; // ids of files not uploaded to the server yet
const UPLOAD_DELAYS_MS = [0, 2000, 5000, 15000];

// ---------- IndexedDB (same as before) ----------
const openDatabase = () =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);

    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE_NAME, { keyPath: 'id' });
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

// Runs one action inside a transaction and returns its result
const runTransaction = async (mode, action) => {
  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, mode);
    const request = action(transaction.objectStore(STORE_NAME));

    transaction.oncomplete = () => {
      db.close();
      resolve(request ? request.result : undefined);
    };

    transaction.onerror = () => {
      db.close();
      reject(transaction.error);
    };

    transaction.onabort = () => {
      db.close();
      reject(transaction.error);
    };
  });
};

const localSave = (id, file) =>
  runTransaction('readwrite', (store) =>
    store.put({
      id,
      blob: file,
      name: file.name,
      type: file.type,
      size: file.size,
    })
  );

const localGet = (id) => runTransaction('readonly', (store) => store.get(id));

const localDelete = (id) =>
  runTransaction('readwrite', (store) => store.delete(id));

// ---------- list of files waiting for the server ----------
const readPending = () => {
  try {
    const list = JSON.parse(localStorage.getItem(PENDING_KEY) || '[]');
    return Array.isArray(list) ? list.map(String) : [];
  } catch {
    return [];
  }
};

const writePending = (list) => {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify(list));
  } catch {
    /* ignore */
  }
};

const addPending = (id) => {
  const key = String(id);
  const list = readPending();
  if (!list.includes(key)) writePending([...list, key]);
};

const removePending = (id) => {
  const key = String(id);
  writePending(readPending().filter((item) => item !== key));
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Uploads in the background. Retries a few times (the document details
// need a moment to reach the server first). Never throws.
const uploadInBackground = async (id, file) => {
  try {
    for (const delay of UPLOAD_DELAYS_MS) {
      if (delay > 0) await wait(delay);

      if (!hasServerLogin()) return false; // local account: IndexedDB only

      const result = await uploadFile(String(id), file);

      if (result.ok) {
        removePending(id);
        return true;
      }

      if (result.skipped) return false;
    }
  } catch {
    /* ignore: the file is still safe in IndexedDB */
  }

  return false;
};

// ---------- public functions ----------

// Save a file under an id. Safe copy in IndexedDB first, then server (background).
export const saveFile = async (id, file) => {
  let result;

  try {
    result = await localSave(id, file);
  } catch (error) {
    // IndexedDB failed (full / blocked): try the server once, else report the problem
    if (hasServerLogin()) {
      const uploaded = await uploadFile(String(id), file);
      if (uploaded.ok) return undefined;
    }
    throw error;
  }

  if (hasServerLogin()) {
    addPending(id);
    uploadInBackground(id, file).catch(() => {});
  }

  return result;
};

// Get a saved file: { id, blob, name, type, size } or undefined
export const getFile = async (id) => {
  try {
    const local = await localGet(id);
    if (local) return local;
  } catch {
    /* IndexedDB problem: try the server */
  }

  try {
    if (hasServerLogin()) {
      const result = await downloadFile(String(id));

      if (result.ok && result.blob) {
        return {
          id,
          blob: result.blob,
          name: '',
          type: result.blob.type || '',
          size: result.blob.size,
        };
      }
    }
  } catch {
    /* ignore */
  }

  return undefined;
};

// Delete a saved file (this device and the server). Never throws.
export const deleteFile = async (id) => {
  try {
    await localDelete(id);
  } catch {
    /* ignore */
  }

  removePending(id);

  try {
    if (hasServerLogin()) await deleteStoredFile(String(id));
  } catch {
    /* ignore */
  }
};

// Uploads the files that are still waiting (call this when the app starts or the server is back).
// Returns { sent, failed }
export const syncPendingFiles = async () => {
  const summary = { sent: 0, failed: 0 };

  try {
    if (!hasServerLogin()) return summary;

    for (const id of readPending()) {
      let local = null;

      try {
        local = await localGet(id);
      } catch {
        local = null;
      }

      if (!local || !local.blob) {
        removePending(id); // nothing to upload any more
        continue;
      }

      const file = new File([local.blob], local.name || `file-${id}`, {
        type: local.type || local.blob.type || 'application/octet-stream',
      });

      const result = await uploadFile(id, file);

      if (result.ok) {
        removePending(id);
        summary.sent += 1;
      } else {
        summary.failed += 1;
        if (result.networkError || result.skipped) break;
      }
    }
  } catch {
    /* ignore */
  }

  return summary;
};