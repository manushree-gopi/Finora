// client/src/utils/fileStore.js
// Stores uploaded files (PDF / images) in the browser's IndexedDB.
// IndexedDB can hold large files. localStorage cannot (about 5 MB limit),
// so documents are never saved there. Only their small details are.

const DB_NAME = 'mymoney-files';
const STORE_NAME = 'files';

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

// Save a file under an id
export const saveFile = (id, file) =>
  runTransaction('readwrite', (store) =>
    store.put({
      id,
      blob: file,
      name: file.name,
      type: file.type,
      size: file.size,
    })
  );

// Get a saved file: { id, blob, name, type, size } or undefined
export const getFile = (id) =>
  runTransaction('readonly', (store) => store.get(id));

// Delete a saved file
export const deleteFile = (id) =>
  runTransaction('readwrite', (store) => store.delete(id));