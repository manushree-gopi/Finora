// client/src/utils/migrate.js
// Moves the OLD local data (mm_legacy_* copies + bill files in IndexedDB) to the server.
// - Reads only. Nothing in the browser is deleted or changed.
// - Sends one item at a time with saveItem (same id again = update, so no duplicates).
// - A backup file is downloaded first. If the backup fails, nothing is sent.
// Nothing here throws. Each function answers with a small summary object.

import { saveItem, uploadFile, hasServerLogin } from './api';
import { createBackup, downloadBackup } from './backupUtils';

const LIST_TYPES = [
  'expenses',
  'incomes',
  'savingsGoals',
  'borrowLend',
  'documents',
  'reminders',
];

const DB_NAME = 'mymoney-files';
const STORE_NAME = 'files';

const migratedKey = (email) => `mm_migrated_${email}`;

export function isMigrated(email) {
  try {
    return Boolean(email) && localStorage.getItem(migratedKey(email)) === '1';
  } catch {
    return false;
  }
}

const markMigrated = (email) => {
  try {
    if (email) localStorage.setItem(migratedKey(email), '1');
  } catch {
    /* ignore */
  }
};

// Reads the saved copy of the old data. null = nothing saved.
const readLegacy = (type) => {
  try {
    const raw = localStorage.getItem(`mm_legacy_${type}`);
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
};

const hasId = (item) =>
  item && typeof item === 'object' && item.id !== undefined && item.id !== null;

const report = (onProgress, text) => {
  try {
    if (typeof onProgress === 'function') onProgress(text);
  } catch {
    /* ignore errors from the progress callback */
  }
};

// ---------- 1) the data (expenses, incomes, ... documents details, budget) ----------
// Returns { ok, sent, failed, skipped, message }
export async function migrateLegacyData(email, onProgress) {
  const summary = { ok: false, sent: 0, failed: 0, skipped: 0, message: '' };

  try {
    if (!email || !hasServerLogin()) {
      summary.message = 'Please login with a server account first.';
      return summary;
    }

    // Safety: a backup file is downloaded first
    report(onProgress, 'Downloading a safety backup...');
    try {
      const backup = await createBackup();
      downloadBackup(backup);
    } catch {
      summary.message = 'The safety backup failed, so nothing was sent.';
      return summary;
    }

    let stop = false;

    for (const type of LIST_TYPES) {
      if (stop) break;

      const list = readLegacy(type);
      if (!Array.isArray(list)) continue;

      for (let i = 0; i < list.length; i += 1) {
        const item = list[i];

        if (!hasId(item)) {
          summary.skipped += 1;
          continue;
        }

        report(onProgress, `Sending ${type} ${i + 1} of ${list.length}...`);

        const result = await saveItem(type, item);

        if (result.ok) {
          summary.sent += 1;
        } else {
          summary.failed += 1;

          // server off or login ended: no use to keep trying
          if (result.networkError || result.skipped || result.status === 401) {
            stop = true;
            break;
          }
        }
      }
    }

    // the budget is one object
    if (!stop) {
      const budget = readLegacy('budget');
      const hasBudget =
        budget &&
        typeof budget === 'object' &&
        !Array.isArray(budget) &&
        (Number(budget.overall) > 0 ||
          (budget.categories &&
            typeof budget.categories === 'object' &&
            Object.keys(budget.categories).length > 0));

      if (hasBudget) {
        report(onProgress, 'Sending budget...');
        const result = await saveItem('budget', budget);
        if (result.ok) summary.sent += 1;
        else summary.failed += 1;
      }
    }

    summary.ok = summary.failed === 0 && summary.skipped === 0 && !stop;
    summary.message = summary.ok
      ? `Done. ${summary.sent} items sent to the server.`
      : `Not complete: ${summary.sent} sent, ${summary.failed} failed, ${summary.skipped} skipped. You can run it again safely.`;

    return summary;
  } catch {
    summary.message = 'Something went wrong. You can run it again safely.';
    return summary;
  }
}

// ---------- 2) the bill files (IndexedDB -> server) ----------
// Opens the files database WITHOUT creating it. null if it does not exist.
const openFilesDb = () =>
  new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME);

      request.onupgradeneeded = () => {
        try {
          request.transaction.abort(); // database did not exist: do not create it
        } catch {
          /* ignore */
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

const readAllFiles = (db) =>
  new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(STORE_NAME)) return resolve([]);

      const rows = [];
      const request = db
        .transaction(STORE_NAME, 'readonly')
        .objectStore(STORE_NAME)
        .openCursor();

      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor) {
          rows.push(cursor.value);
          cursor.continue();
        } else {
          resolve(rows);
        }
      };

      request.onerror = () => resolve(rows);
    } catch {
      resolve([]);
    }
  });

// Run this AFTER migrateLegacyData (a file needs its document details on the server first).
// Returns { ok, sent, failed, skipped, message }
export async function migrateLegacyFiles(email, onProgress) {
  const summary = { ok: false, sent: 0, failed: 0, skipped: 0, message: '' };

  try {
    if (!email || !hasServerLogin()) {
      summary.message = 'Please login with a server account first.';
      return summary;
    }

    const db = await openFilesDb();

    if (!db) {
      summary.ok = true;
      summary.message = 'No local bill files found.';
      return summary;
    }

    const rows = await readAllFiles(db);
    db.close();

    // only files whose document details are saved locally
    const documents = readLegacy('documents');
    const knownIds = new Set(
      Array.isArray(documents)
        ? documents.filter(hasId).map((d) => String(d.id))
        : []
    );

    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];

      if (!row || row.id === undefined || !(row.blob instanceof Blob)) {
        summary.skipped += 1;
        continue;
      }

      if (!knownIds.has(String(row.id))) {
        summary.skipped += 1;
        continue;
      }

      report(onProgress, `Uploading file ${i + 1} of ${rows.length}...`);

      const file = new File([row.blob], row.name || `file-${row.id}`, {
        type: row.type || row.blob.type || 'application/octet-stream',
      });

      const result = await uploadFile(String(row.id), file);

      if (result.ok) {
        summary.sent += 1;
      } else {
        summary.failed += 1;
        if (result.networkError || result.skipped || result.status === 401) break;
      }
    }

    summary.ok = summary.failed === 0 && summary.skipped === 0;
    summary.message = summary.ok
      ? `Done. ${summary.sent} files uploaded.`
      : `Not complete: ${summary.sent} uploaded, ${summary.failed} failed, ${summary.skipped} skipped. You can run it again safely.`;

    return summary;
  } catch {
    summary.message = 'Something went wrong. You can run it again safely.';
    return summary;
  }
}

// Call this only when BOTH steps finished without any failure
export function finishMigration(email) {
  markMigrated(email);
}