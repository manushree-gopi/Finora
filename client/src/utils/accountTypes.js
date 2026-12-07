// src/utils/accountTypes.js
// Account types, view config, safe localStorage and auth.
// Auth talks to the Node server (MongoDB). If USE_API is false, or the server is
// down, the old local auth is used as a fallback so the app never crashes.
// RULE: account type only controls what is SHOWN. Data is never filtered/deleted by type.

export const DEFAULT_TYPE = 'student';

export const ACCOUNT_TYPES = [
  { key: 'student', title: 'Student', icon: '🎓', description: 'Pocket money & daily expenses' },
  { key: 'working', title: 'Working Individual', icon: '💼', description: 'Salary, savings & expenses' },
  { key: 'tracker', title: 'Expense Tracker Only', icon: '📊', description: 'Track and analyse spending' },
];

// Sidebar names MUST match the page names used in App.jsx.
const ALL_PAGES = ['Dashboard', 'Income', 'Expenses', 'Budget', 'Savings Goals', 'Borrow & Lend', 'Analytics', 'Documents', 'Reminders', 'Backup'];

// `alerts` = budget / loan / reminder alerts and notifications (view only).
// Tracker has no Budget / Reminders pages, so alerts are always OFF for it.
export const VIEW_CONFIG = {
  student: {
    sidebar: ALL_PAGES,
    cards: ['income', 'expenses', 'balance', 'savings', 'loans', 'budgetAlerts', 'chart', 'recent'],
    incomeSources: ['Pocket Money', 'Allowance', 'Scholarship', 'Part-time income', 'Other income'],
    defaultCategory: 'Education',
    alerts: true,
  },
  working: {
    sidebar: ALL_PAGES,
    cards: ['income', 'expenses', 'balance', 'savings', 'savingsRate', 'loans', 'budgetAlerts', 'reminders', 'chart', 'recent'],
    incomeSources: ['Salary', 'Freelancing', 'Business income', 'Bonus', 'Other income'],
    defaultCategory: 'Bills',
    alerts: true,
  },
  tracker: {
    sidebar: ['Dashboard', 'Expenses', 'Analytics', 'Documents', 'Backup'], // no Reminders
    cards: ['expenses', 'balance', 'topCategory', 'chart', 'recent'],
    incomeSources: [],
    defaultCategory: 'Food',
    alerts: false,
  },
};

// Accepts new keys AND old saved titles ('Student', 'Working Individual'...) so nothing crashes
export function normalizeType(value) {
  const v = String(value || '').trim().toLowerCase();
  if (v === 'student') return 'student';
  if (v === 'working' || v === 'working individual') return 'working';
  if (v === 'tracker' || v === 'expense tracker only' || v === 'expense tracker') return 'tracker';
  return DEFAULT_TYPE;
}

// Old components compare userType with these titles, so we keep passing them
export function getTypeTitle(type) {
  const t = ACCOUNT_TYPES.find((a) => a.key === normalizeType(type));
  return t ? t.title : 'Student';
}

export function getViewConfig(type) {
  return VIEW_CONFIG[normalizeType(type)];
}

// true when this account type should see alerts / notifications
export function alertsEnabled(type) {
  const view = getViewConfig(type);
  return Boolean(view && view.alerts);
}

// ---------- safe localStorage (never throws) ----------
export function safeGet(key, fallback = null) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function safeSet(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

// ---------- auth settings ----------
// Switch: true = use the server (MongoDB). false = old local-only auth.
const USE_API = true;

// Empty = same address as the app (Vite proxy sends /api to the server).
const API_BASE = (import.meta.env && import.meta.env.VITE_API_URL) || '';
const API_TIMEOUT_MS = 10000;

const USERS_KEY = 'mm_users';
const SESSION_KEY = 'mm_session';
const TOKEN_KEY = 'mm_token'; // login token from the server
const API_USER_KEY = 'mm_api_user'; // copy of the logged-in user (so the page can read it at once)

const SERVER_DOWN_MESSAGE = 'Cannot reach the server. Please make sure the server is running and try again.';

const cleanEmail = (email) => String(email || '').trim().toLowerCase();

// ---------- API helpers (never throw) ----------
// Returns { ok, status, data, networkError }
async function apiRequest(path, { method = 'GET', body, token } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS);

  try {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;

    const response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });

    const data = await response.json().catch(() => null);
    return { ok: response.ok, status: response.status, data, networkError: false };
  } catch {
    return { ok: false, status: 0, data: null, networkError: true };
  } finally {
    clearTimeout(timer);
  }
}

// Server user -> the shape the app already uses
function toAppUser(serverUser) {
  const u = serverUser || {};
  return {
    name: String(u.name || ''),
    email: cleanEmail(u.email),
    userType: normalizeType(u.accountType),
  };
}

export function getAuthToken() {
  const token = safeGet(TOKEN_KEY, null);
  return typeof token === 'string' && token ? token : null;
}

function getApiUser() {
  const u = safeGet(API_USER_KEY, null);
  return u && typeof u === 'object' && u.email ? u : null;
}

function clearApiSession() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(API_USER_KEY);
  } catch {
    /* ignore */
  }
}

// Saves token + user after a good signup/login answer from the server
function saveApiSession(data) {
  const user = toAppUser(data.user);
  const savedToken = safeSet(TOKEN_KEY, data.token);
  const savedUser = safeSet(API_USER_KEY, user);

  if (!savedToken || !savedUser) {
    clearApiSession();
    return { ok: false, error: 'Could not save your login. Check browser storage.' };
  }

  return { ok: true, user };
}

// ---------- old local auth (fallback) ----------
async function hashPassword(password, email) {
  try {
    const data = new TextEncoder().encode(`${email}:${password}`);
    const buf = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return `plain:${password}`; // fallback if crypto.subtle is unavailable (non-secure context)
  }
}

function getUsers() {
  const users = safeGet(USERS_KEY, {});
  return users && typeof users === 'object' && !Array.isArray(users) ? users : {};
}

async function localSignup({ name, email, password, accountType }) {
  const e = cleanEmail(email);
  const users = getUsers();
  if (users[e]) return { ok: false, error: 'This email is already registered. Please login.' };

  users[e] = {
    name: String(name || '').trim(),
    email: e,
    passwordHash: await hashPassword(password, e),
    accountType: normalizeType(accountType),
    createdAt: Date.now(),
  };
  if (!safeSet(USERS_KEY, users)) return { ok: false, error: 'Could not save account. Check browser storage.' };
  safeSet(SESSION_KEY, e);
  return { ok: true, user: { name: users[e].name, email: e, userType: users[e].accountType } };
}

async function localLogin({ email, password }) {
  const e = cleanEmail(email);
  const u = getUsers()[e];
  if (!u) return { ok: false, error: 'No account found for this email. Please sign up.' };
  if (u.passwordHash !== (await hashPassword(password, e))) return { ok: false, error: 'Incorrect password.' };
  safeSet(SESSION_KEY, e);
  // type comes from SAVED profile, never from the login form
  return { ok: true, user: { name: u.name, email: e, userType: normalizeType(u.accountType) } };
}

// ---------- public auth functions (same names and return shapes as before) ----------
export async function signupUser({ name, email, password, accountType }) {
  try {
    if (!USE_API) return await localSignup({ name, email, password, accountType });

    const e = cleanEmail(email);
    const result = await apiRequest('/api/auth/signup', {
      method: 'POST',
      body: {
        name: String(name || '').trim(),
        email: e,
        password: String(password || ''),
        accountType: normalizeType(accountType),
      },
    });

    if (result.networkError) return { ok: false, error: SERVER_DOWN_MESSAGE };

    if (result.ok && result.data && result.data.token && result.data.user) {
      localStorage.removeItem(SESSION_KEY); // the server login is used from now on
      return saveApiSession(result.data);
    }

    return {
      ok: false,
      error: (result.data && result.data.error) || 'Could not create the account. Try again.',
    };
  } catch (error) {
    console.error('Signup failed:', error);
    return { ok: false, error: 'Something went wrong. Please try again.' };
  }
}

export async function loginUser({ email, password }) {
  try {
    if (!USE_API) return await localLogin({ email, password });

    const e = cleanEmail(email);
    const result = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: { email: e, password: String(password || '') },
    });

    if (result.ok && result.data && result.data.token && result.data.user) {
      localStorage.removeItem(SESSION_KEY);
      return saveApiSession(result.data);
    }

    // Server down or broken (not a wrong-password answer): use the old local login
    if (result.networkError || result.status >= 500) {
      const local = await localLogin({ email, password });
      if (local.ok) {
        clearApiSession();
        return local;
      }
      return { ok: false, error: SERVER_DOWN_MESSAGE };
    }

    return {
      ok: false,
      error: (result.data && result.data.error) || 'Could not log in. Try again.',
    };
  } catch (error) {
    console.error('Login failed:', error);
    return { ok: false, error: 'Something went wrong. Please try again.' };
  }
}

// Used by the "Switch" button in the sidebar. Only changes the type, data untouched.
// Stays synchronous (returns true/false) like before; the server is told in the background.
export function switchAccountType(email, newType) {
  try {
    const e = cleanEmail(email);
    const type = normalizeType(newType);

    const apiUser = getApiUser();
    const token = getAuthToken();

    if (USE_API && apiUser && token && apiUser.email === e) {
      const saved = safeSet(API_USER_KEY, { ...apiUser, userType: type });

      // Tell the server (if it fails, the screen still shows the new type)
      apiRequest('/api/auth/account-type', {
        method: 'PATCH',
        body: { accountType: type },
        token,
      }).catch(() => {});

      return saved;
    }

    const users = getUsers();
    if (!users[e]) return false;
    users[e].accountType = type;
    return safeSet(USERS_KEY, users);
  } catch {
    return false;
  }
}

export function getSessionUser() {
  try {
    if (USE_API && getAuthToken()) {
      const apiUser = getApiUser();
      if (apiUser) {
        return { name: apiUser.name, email: apiUser.email, userType: normalizeType(apiUser.userType) };
      }
    }

    // Old local session (people who logged in before the server was added)
    const e = safeGet(SESSION_KEY, null);
    const u = e ? getUsers()[e] : null;
    return u ? { name: u.name, email: u.email, userType: normalizeType(u.accountType) } : null;
  } catch {
    return null;
  }
}

export function logoutUser() {
  try {
    // only the login is removed, user data (expenses etc.) stays
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(API_USER_KEY);
  } catch {
    /* ignore */
  }
}

// ---------- change password (needs a server login) ----------
// Returns { ok: true } or { ok: false, error }. Never throws.
// Local-only accounts (no server login) are not supported.
export async function changePassword({ currentPassword, newPassword }) {
  try {
    const token = getAuthToken();

    if (!USE_API || !token) {
      return {
        ok: false,
        error:
          'Password change needs a server login. This account is saved only on this device.',
      };
    }

    const current = typeof currentPassword === 'string' ? currentPassword : '';
    const next = typeof newPassword === 'string' ? newPassword : '';

    if (!current || !next) {
      return { ok: false, error: 'Please enter your current and new password.' };
    }

    const result = await apiRequest('/api/auth/password', {
      method: 'PATCH',
      body: { currentPassword: current, newPassword: next },
      token,
    });

    if (result.networkError) return { ok: false, error: SERVER_DOWN_MESSAGE };

    if (result.ok && result.data && result.data.ok) {
      return { ok: true };
    }

    if (result.status === 401) {
      return {
        ok: false,
        error: 'Your login has expired. Please log out and log in again.',
      };
    }

    return {
      ok: false,
      error: (result.data && result.data.error) || 'Could not change the password. Try again.',
    };
  } catch (error) {
    console.error('Change password failed:', error);
    return { ok: false, error: 'Something went wrong. Please try again.' };
  }
}

// ---------- forgot / reset password (no login needed) ----------
// Both return { ok: true } or { ok: false, error }. Never throw.
export async function requestPasswordReset(email) {
  try {
    if (!USE_API) {
      return { ok: false, error: 'Password reset needs the server. Please try again later.' };
    }

    const e = cleanEmail(email);

    if (!e) return { ok: false, error: 'Please enter your email.' };

    const result = await apiRequest('/api/auth/forgot-password', {
      method: 'POST',
      body: { email: e },
    });

    if (result.networkError) return { ok: false, error: SERVER_DOWN_MESSAGE };

    if (result.ok && result.data && result.data.ok) {
      return {
        ok: true,
        message:
          result.data.message || 'If this email has an account, a reset link has been sent.',
      };
    }

    return {
      ok: false,
      error: (result.data && result.data.error) || 'Could not send the reset email. Try again.',
    };
  } catch (error) {
    console.error('Forgot password failed:', error);
    return { ok: false, error: 'Something went wrong. Please try again.' };
  }
}

export async function resetPasswordWithToken({ token, newPassword }) {
  try {
    if (!USE_API) {
      return { ok: false, error: 'Password reset needs the server. Please try again later.' };
    }

    const t = typeof token === 'string' ? token.trim() : '';
    const next = typeof newPassword === 'string' ? newPassword : '';

    if (!t || !next) return { ok: false, error: 'Please enter a new password.' };

    const result = await apiRequest('/api/auth/reset-password', {
      method: 'POST',
      body: { token: t, newPassword: next },
    });

    if (result.networkError) return { ok: false, error: SERVER_DOWN_MESSAGE };

    if (result.ok && result.data && result.data.ok) return { ok: true };

    return {
      ok: false,
      error: (result.data && result.data.error) || 'Could not reset the password. Try again.',
    };
  } catch (error) {
    console.error('Reset password failed:', error);
    return { ok: false, error: 'Something went wrong. Please try again.' };
  }
}