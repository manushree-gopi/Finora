// client/src/utils/serverSync.js
// Keeps the 7 data lists in sync with the server (MongoDB) after a server login.
// - Local account / server off  -> nothing here runs, the app uses localStorage as before.
// - Server on                   -> data is loaded from the server, then every change is saved.
// Nothing here ever throws. It never deletes more than a few items in one pass.

import { useEffect, useRef, useState } from 'react';
import { fetchData, saveItem, deleteItem, hasServerLogin } from './api';

const LIST_TYPES = [
  'expenses',
  'incomes',
  'savingsGoals',
  'borrowLend',
  'documents',
  'reminders',
];
const ALL_TYPES = [...LIST_TYPES, 'budget'];

const OWNER_KEY = 'mm_cache_owner'; // whose server data is cached in localStorage
const MAX_DELETES_PER_PASS = 5; // safety: never delete more than this in one pass
const RETRY_MS = 30000;

const pendingKey = (email) => `mm_pending_sync_${email}`;
const legacyKey = (type) => `mm_legacy_${type}`;

// ---------- small safe helpers ----------
const readRaw = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const writeRaw = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
};

const removeRaw = (key) => {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
};

const toJson = (value) => {
  try {
    return JSON.stringify(value);
  } catch {
    return '';
  }
};

const idKey = (item) =>
  item && item.id !== undefined && item.id !== null ? String(item.id) : null;

// id -> JSON text of the item, as last known on the server
const listMap = (list) => {
  const map = new Map();
  for (const item of list) {
    const key = idKey(item);
    if (key !== null) map.set(key, toJson(item));
  }
  return map;
};

const normalizeBudget = (value) => {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return {
      ...value,
      overall: Number(value.overall) || 0,
      categories:
        value.categories && typeof value.categories === 'object'
          ? value.categories
          : {},
    };
  }
  return { overall: 0, categories: {} };
};

const isEmptyBudget = (budget) =>
  !budget ||
  (!Number(budget.overall) &&
    (!budget.categories || Object.keys(budget.categories).length === 0));

// First time ever: keep a copy of the old local data so nothing is lost (used by D6)
const snapshotLegacy = () => {
  for (const type of ALL_TYPES) {
    const raw = readRaw(type);
    if (raw !== null && readRaw(legacyKey(type)) === null) {
      writeRaw(legacyKey(type), raw);
    }
  }
};

// ---------- the hook ----------
// data = { expenses: { value, set }, incomes: { value, set }, ..., budget: { value, set } }
// Returns { status, unsynced }
//   status: 'local' | 'loading' | 'online' | 'offline'
export function useServerSync(userEmail, data) {
  const [status, setStatus] = useState('local');
  const [unsynced, setUnsynced] = useState(false);

  const dataRef = useRef(data);
  const emailRef = useRef(userEmail);
  const baselineRef = useRef({});
  const queueRef = useRef({});
  const failedRef = useRef(new Set());
  const passedRef = useRef(new Set());
  const inFlightRef = useRef(0);
  const offlineBaseRef = useRef({});
  const sessionRef = useRef(0);

  dataRef.current = data;
  emailRef.current = userEmail;

  const currentValue = (type) => {
    try {
      const entry = dataRef.current && dataRef.current[type];
      return entry ? entry.value : undefined;
    } catch {
      return undefined;
    }
  };

  const setValue = (type, value) => {
    try {
      const entry = dataRef.current && dataRef.current[type];
      if (entry && typeof entry.set === 'function') entry.set(value);
    } catch {
      /* ignore */
    }
  };

  const flagPending = () => {
    if (emailRef.current) writeRaw(pendingKey(emailRef.current), '1');
  };

  // Called after each type finishes a pass
  const finishType = (type, failed) => {
    if (failed) failedRef.current.add(type);
    else failedRef.current.delete(type);

    passedRef.current.add(type);

    if (failedRef.current.size > 0) {
      flagPending();
      setUnsynced(true);
    } else if (
      inFlightRef.current === 0 &&
      passedRef.current.size >= ALL_TYPES.length
    ) {
      if (emailRef.current) removeRaw(pendingKey(emailRef.current));
      setUnsynced(false);
    }
  };

  // One list: save new/changed items, delete removed items. Returns true if something failed.
  const syncList = async (type, session) => {
    const baseline = baselineRef.current[type];
    if (!(baseline instanceof Map)) return false;

    const current = currentValue(type);
    const list = Array.isArray(current) ? current : [];

    const toSave = [];
    const seen = new Set();

    for (const item of list) {
      const key = idKey(item);
      if (key === null) continue;
      seen.add(key);
      const json = toJson(item);
      if (baseline.get(key) !== json) toSave.push({ key, item, json });
    }

    let toDelete = Array.from(baseline.keys()).filter((key) => !seen.has(key));

    if (toDelete.length > MAX_DELETES_PER_PASS) {
      console.warn(
        `serverSync: ${toDelete.length} deletes in "${type}" blocked for safety. Server data kept.`
      );
      toDelete = [];
    }

    if (toSave.length === 0 && toDelete.length === 0) return false;

    flagPending();
    let failed = false;

    for (const entry of toSave) {
      if (session !== sessionRef.current) return true; // user changed, stop
      const result = await saveItem(type, entry.item);
      if (result.ok) baseline.set(entry.key, entry.json);
      else failed = true;
    }

    for (const key of toDelete) {
      if (session !== sessionRef.current) return true;
      const result = await deleteItem(type, key);
      if (result.ok || result.status === 404) baseline.delete(key);
      else failed = true;
    }

    return failed;
  };

  // The budget is one object
  const syncBudget = async (session) => {
    const baseline = baselineRef.current.budget;
    if (typeof baseline !== 'string') return false;

    const current = currentValue('budget');
    if (!current || typeof current !== 'object') return false;

    const json = toJson(current);
    if (json === baseline) return false;

    flagPending();
    if (session !== sessionRef.current) return true;

    const result = await saveItem('budget', current);
    if (result.ok) {
      baselineRef.current.budget = json;
      return false;
    }
    return true;
  };

  const runSync = async (type, session) => {
    inFlightRef.current += 1;
    let failed = false;

    try {
      failed =
        type === 'budget'
          ? await syncBudget(session)
          : await syncList(type, session);
    } catch {
      failed = true;
    }

    inFlightRef.current -= 1;

    if (session === sessionRef.current) finishType(type, failed);
  };

  // Runs the passes of one type one after another (never two at once)
  const enqueue = (type) => {
    const session = sessionRef.current;
    const previous = queueRef.current[type] || Promise.resolve();

    queueRef.current[type] = previous
      .then(() => runSync(type, session))
      .catch(() => {});
  };

  const goOffline = () => {
    const base = {};
    ALL_TYPES.forEach((type) => {
      base[type] = toJson(currentValue(type));
    });
    offlineBaseRef.current = base;
    setStatus('offline');
  };

  // Puts the server data on the screen (or merges, if there are unsynced local changes)
  const applyServerData = (results, email) => {
    const owner = readRaw(OWNER_KEY);
    const pending = owner === email && readRaw(pendingKey(email)) === '1';

    if (owner === null) snapshotLegacy();

    const baseline = {};

    for (const type of LIST_TYPES) {
      const serverList = Array.isArray(results[type]) ? results[type] : [];
      baseline[type] = listMap(serverList);

      if (pending) {
        // local changes win, server-only items are added (nothing gets deleted)
        const localValue = currentValue(type);
        const local = Array.isArray(localValue) ? localValue : [];
        const localIds = new Set(
          local.map(idKey).filter((key) => key !== null)
        );
        const extra = serverList.filter((item) => {
          const key = idKey(item);
          return key !== null && !localIds.has(key);
        });
        setValue(type, [...local, ...extra]);
      } else {
        setValue(type, serverList);
      }
    }

    // budget
    const serverBudget =
      results.budget && typeof results.budget === 'object'
        ? normalizeBudget(results.budget)
        : null;
    const localBudget = currentValue('budget');

    let budgetValue;
    let budgetBaseline;

    if (pending && !isEmptyBudget(localBudget)) {
      budgetValue = normalizeBudget(localBudget);
      budgetBaseline = toJson(serverBudget || normalizeBudget(null));
    } else {
      budgetValue = serverBudget || normalizeBudget(null);
      budgetBaseline = toJson(budgetValue);
    }

    baseline.budget = budgetBaseline;
    setValue('budget', budgetValue);

    baselineRef.current = baseline;
    writeRaw(OWNER_KEY, email);
    setStatus('online');
  };

  // 1) Load from the server when a user logs in
  useEffect(() => {
    sessionRef.current += 1;
    baselineRef.current = {};
    queueRef.current = {};
    failedRef.current = new Set();
    passedRef.current = new Set();
    inFlightRef.current = 0;
    offlineBaseRef.current = {};
    setUnsynced(false);

    let cancelled = false;

    if (!userEmail || !hasServerLogin()) {
      setStatus('local');
      return undefined;
    }

    setStatus('loading');

    (async () => {
      try {
        const answers = await Promise.all(ALL_TYPES.map((type) => fetchData(type)));
        if (cancelled) return;

        if (answers.some((answer) => answer.skipped)) {
          setStatus('local');
          return;
        }

        if (answers.some((answer) => !answer.ok)) {
          goOffline();
          return;
        }

        const results = {};
        ALL_TYPES.forEach((type, index) => {
          results[type] = answers[index].data;
        });

        applyServerData(results, userEmail);
      } catch {
        if (!cancelled) goOffline();
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userEmail]);

  // 2) Save every change
  useEffect(() => {
    if (status === 'offline') {
      // server is off: remember that local changes exist, so the next load does not overwrite them
      const base = offlineBaseRef.current;
      const changed = ALL_TYPES.some(
        (type) =>
          base[type] !== undefined && toJson(currentValue(type)) !== base[type]
      );

      if (changed && emailRef.current) {
        flagPending();
        setUnsynced(true);
      }
      return;
    }

    if (status !== 'online') return;

    ALL_TYPES.forEach(enqueue);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    status,
    data.expenses.value,
    data.incomes.value,
    data.budget.value,
    data.savingsGoals.value,
    data.borrowLend.value,
    data.documents.value,
    data.reminders.value,
  ]);

  // 3) If something failed to save, try again every 30 seconds
  useEffect(() => {
    if (!unsynced || status !== 'online') return undefined;

    const timer = setInterval(() => {
      ALL_TYPES.forEach(enqueue);
    }, RETRY_MS);

    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unsynced, status]);

  return { status, unsynced };
}