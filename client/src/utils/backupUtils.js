const DB_NAME = 'mymoney-files';
const STORE = 'files';

export const BACKUP_KEYS = [
  'expenses',
  'incomes',
  'budget',
  'savingsGoals',
  'borrowLend',
  'documents',
  'reminders',
  'borrowLendTrash',
  'borrowLendRepTrash',
];

// Opens the files database. Without a version it never creates anything:
// if the database does not exist yet, null is returned.
const openDb = (version) =>
  new Promise((resolve, reject) => {
    const req = version
      ? indexedDB.open(DB_NAME, version)
      : indexedDB.open(DB_NAME);

    req.onupgradeneeded = () => {
      if (version) {
        if (!req.result.objectStoreNames.contains(STORE)) {
          req.result.createObjectStore(STORE);
        }
      } else {
        req.transaction.abort();
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      if (!version && req.error && req.error.name === 'AbortError') {
        resolve(null);
      } else {
        reject(req.error);
      }
    };
  });

const blobToDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

const dataUrlToBlob = async (url) => (await fetch(url)).blob();

const encodeBlob = async (blob) => ({
  __blob: true,
  name: blob.name || '',
  type: blob.type || '',
  lastModified: blob.lastModified || Date.now(),
  data: await blobToDataUrl(blob),
});

const decodeBlob = async (item) => {
  const blob = await dataUrlToBlob(item.data);

  return item.name
    ? new File([blob], item.name, {
        type: item.type,
        lastModified: item.lastModified,
      })
    : blob;
};

// A stored value is a Blob/File, or an object that holds a Blob/File
const encodeValue = async (value) => {
  if (value instanceof Blob) return encodeBlob(value);

  if (value && typeof value === 'object') {
    const out = {};

    for (const [field, item] of Object.entries(value)) {
      out[field] = item instanceof Blob ? await encodeBlob(item) : item;
    }

    return { __object: true, fields: out };
  }

  return { __plain: true, value };
};

const decodeValue = async (item) => {
  if (item && item.__blob) return decodeBlob(item);

  if (item && item.__object) {
    const out = {};

    for (const [field, part] of Object.entries(item.fields)) {
      out[field] = part && part.__blob ? await decodeBlob(part) : part;
    }

    return out;
  }

  return item ? item.value : null;
};

const readAll = (store) =>
  new Promise((resolve, reject) => {
    const rows = [];
    const req = store.openCursor();

    req.onsuccess = () => {
      const cursor = req.result;

      if (cursor) {
        rows.push({ key: cursor.key, value: cursor.value });
        cursor.continue();
      } else {
        resolve(rows);
      }
    };

    req.onerror = () => reject(req.error);
  });

// ---------- Create a backup ----------
export async function createBackup() {
  const data = {};

  BACKUP_KEYS.forEach((key) => {
    const value = localStorage.getItem(key);

    if (value !== null) data[key] = value;
  });

  const files = [];
  const db = await openDb();

  if (db && db.objectStoreNames.contains(STORE)) {
    const rows = await readAll(db.transaction(STORE, 'readonly').objectStore(STORE));

    for (const row of rows) {
      files.push({ key: row.key, value: await encodeValue(row.value) });
    }
  }

  if (db) db.close();

  return {
    app: 'MyMoney',
    format: 1,
    createdAt: new Date().toISOString(),
    data,
    files,
  };
}

export function downloadBackup(backup) {
  const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;
  link.download = `mymoney-backup-${backup.createdAt.slice(0, 10)}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();

  setTimeout(() => URL.revokeObjectURL(url), 1000);
  localStorage.setItem('lastBackupAt', backup.createdAt);
}

// ---------- Read and check a backup file ----------
export async function readBackupFile(file) {
  let backup;

  try {
    backup = JSON.parse(await file.text());
  } catch (error) {
    throw new Error('This is not a valid backup file.');
  }

  if (!backup || backup.app !== 'MyMoney' || !backup.data) {
    throw new Error('This file is not a MyMoney backup.');
  }

  return backup;
}

export function describeBackup(backup) {
  const count = (key) => {
    try {
      const list = JSON.parse(backup.data[key] || '[]');
      return Array.isArray(list) ? list.length : 0;
    } catch (error) {
      return 0;
    }
  };

  return {
    createdAt: backup.createdAt,
    expenses: count('expenses'),
    incomes: count('incomes'),
    goals: count('savingsGoals'),
    loans: count('borrowLend'),
    documents: count('documents'),
    reminders: count('reminders'),
    files: (backup.files || []).length,
  };
}

// ---------- Restore ----------
export async function restoreBackup(backup) {
  // Decode the files first (a database transaction cannot wait for this)
  const decoded = [];

  for (const row of backup.files || []) {
    decoded.push({ key: row.key, value: await decodeValue(row.value) });
  }

  // Data keys
  BACKUP_KEYS.forEach((key) => {
    if (typeof backup.data[key] === 'string') {
      localStorage.setItem(key, backup.data[key]);
    }
  });

  if (decoded.length === 0) return;

  let db = await openDb();

  if (!db) {
    db = await openDb(1);
  } else if (!db.objectStoreNames.contains(STORE)) {
    const next = db.version + 1;

    db.close();
    db = await openDb(next);
  }

  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);

    decoded.forEach((row) => {
      if (store.keyPath) store.put(row.value);
      else store.put(row.value, row.key);
    });

    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });

  db.close();
}