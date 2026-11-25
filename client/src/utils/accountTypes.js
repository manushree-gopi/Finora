// src/utils/accountTypes.js
// Account types, view config, safe localStorage and (temporary) local auth.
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

// ---------- temporary local auth (replace with backend/DB later) ----------
const USERS_KEY = 'mm_users';
const SESSION_KEY = 'mm_session';

const cleanEmail = (email) => String(email || '').trim().toLowerCase();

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

export async function signupUser({ name, email, password, accountType }) {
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

export async function loginUser({ email, password }) {
  const e = cleanEmail(email);
  const u = getUsers()[e];
  if (!u) return { ok: false, error: 'No account found for this email. Please sign up.' };
  if (u.passwordHash !== (await hashPassword(password, e))) return { ok: false, error: 'Incorrect password.' };
  safeSet(SESSION_KEY, e);
  // type comes from SAVED profile, never from the login form
  return { ok: true, user: { name: u.name, email: e, userType: normalizeType(u.accountType) } };
}

// Used by the "Switch" button in the sidebar. Only changes the type, data untouched.
export function switchAccountType(email, newType) {
  const e = cleanEmail(email);
  const users = getUsers();
  if (!users[e]) return false;
  users[e].accountType = normalizeType(newType);
  return safeSet(USERS_KEY, users);
}

export function getSessionUser() {
  const e = safeGet(SESSION_KEY, null);
  const u = e ? getUsers()[e] : null;
  return u ? { name: u.name, email: u.email, userType: normalizeType(u.accountType) } : null;
}

export function logoutUser() {
  try {
    localStorage.removeItem(SESSION_KEY); // only session removed, user data stays
  } catch {
    /* ignore */
  }
}