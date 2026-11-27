// client/src/utils/api.js
// Talks to the server for the user's DATA (expenses, incomes, budget...) and FILES.
// No function here ever throws. Each one answers with an object like:
//   { ok, status, data, networkError, skipped }
//   skipped = true  -> no server login (old local account), so use localStorage only
//   networkError    -> server is off / not reachable, so use localStorage only
// The login itself stays in accountTypes.js (unchanged).

import { getAuthToken } from './accountTypes';

// Empty = same address as the app (Vite proxy sends /api to the server).
const API_BASE = (import.meta.env && import.meta.env.VITE_API_URL) || '';
const DATA_TIMEOUT_MS = 15000;
const FILE_TIMEOUT_MS = 5 * 60 * 1000; // big files need more time

const SKIPPED = { ok: false, status: 0, data: null, networkError: false, skipped: true };
const NETWORK_ERROR = { ok: false, status: 0, data: null, networkError: true, skipped: false };

// Data types the server knows (same names as the localStorage keys)
export const DATA_TYPES = [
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

// True when this browser has a server login token
export function hasServerLogin() {
  return Boolean(getAuthToken());
}

// ---------- one JSON request ----------
async function request(path, { method = 'GET', body } = {}) {
  const token = getAuthToken();
  if (!token) return SKIPPED;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DATA_TIMEOUT_MS);

  try {
    const headers = { Authorization: `Bearer ${token}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    const response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });

    const data = await response.json().catch(() => null);

    return {
      ok: response.ok,
      status: response.status,
      data,
      networkError: false,
      skipped: false,
    };
  } catch {
    return NETWORK_ERROR;
  } finally {
    clearTimeout(timer);
  }
}

const isKnownType = (type) => DATA_TYPES.includes(type);

// ---------- data ----------
// Reads one type. On success, result.data is the list (or the budget object / null).
export async function fetchData(type) {
  try {
    if (!isKnownType(type)) return { ...NETWORK_ERROR, networkError: false };

    const result = await request(`/api/data/${encodeURIComponent(type)}`);

    if (result.ok && result.data && 'data' in result.data) {
      return { ...result, data: result.data.data };
    }

    return result;
  } catch {
    return NETWORK_ERROR;
  }
}

// Saves ONE item (new or changed). Sending the same id again only updates it.
// For 'budget' send the budget object (no id needed).
export async function saveItem(type, item) {
  try {
    if (!isKnownType(type)) return { ...NETWORK_ERROR, networkError: false };

    return await request(`/api/data/${encodeURIComponent(type)}`, {
      method: 'POST',
      body: item,
    });
  } catch {
    return NETWORK_ERROR;
  }
}

// Deletes exactly ONE item by its id (the budget cannot be deleted).
export async function deleteItem(type, id) {
  try {
    if (!isKnownType(type) || type === 'budget') {
      return { ...NETWORK_ERROR, networkError: false };
    }

    return await request(
      `/api/data/${encodeURIComponent(type)}/${encodeURIComponent(String(id))}`,
      { method: 'DELETE' }
    );
  } catch {
    return NETWORK_ERROR;
  }
}

// ---------- files (stored in B2 through the server) ----------
// Uploads a file. onProgress(percent) is optional (0 to 100).
export function uploadFile(documentId, file, onProgress) {
  return new Promise((resolve) => {
    try {
      const token = getAuthToken();

      if (!token) return resolve(SKIPPED);
      if (!file) return resolve({ ...NETWORK_ERROR, networkError: false });

      const form = new FormData();
      form.append('file', file);

      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_BASE}/api/files/${encodeURIComponent(String(documentId))}`);
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.timeout = FILE_TIMEOUT_MS;

      xhr.upload.onprogress = (event) => {
        if (typeof onProgress !== 'function' || !event.lengthComputable) return;
        try {
          onProgress(Math.round((event.loaded / event.total) * 100));
        } catch {
          /* ignore errors from the progress callback */
        }
      };

      xhr.onload = () => {
        let data = null;
        try {
          data = JSON.parse(xhr.responseText);
        } catch {
          /* not JSON */
        }

        resolve({
          ok: xhr.status >= 200 && xhr.status < 300,
          status: xhr.status,
          data,
          networkError: false,
          skipped: false,
        });
      };

      xhr.onerror = () => resolve(NETWORK_ERROR);
      xhr.ontimeout = () => resolve(NETWORK_ERROR);

      xhr.send(form);
    } catch {
      resolve(NETWORK_ERROR);
    }
  });
}

// Downloads a file. On success, result.blob is the file.
export async function downloadFile(documentId) {
  const token = getAuthToken();
  if (!token) return { ...SKIPPED, blob: null };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FILE_TIMEOUT_MS);

  try {
    const response = await fetch(
      `${API_BASE}/api/files/${encodeURIComponent(String(documentId))}`,
      { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal }
    );

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        blob: null,
        networkError: false,
        skipped: false,
      };
    }

    const blob = await response.blob();
    return { ok: true, status: response.status, blob, networkError: false, skipped: false };
  } catch {
    return { ...NETWORK_ERROR, blob: null };
  } finally {
    clearTimeout(timer);
  }
}

// Deletes the stored file content of one document (the details are separate)
export async function deleteStoredFile(documentId) {
  try {
    return await request(`/api/files/${encodeURIComponent(String(documentId))}`, {
      method: 'DELETE',
    });
  } catch {
    return NETWORK_ERROR;
  }
}