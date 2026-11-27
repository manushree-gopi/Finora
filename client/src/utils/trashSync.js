// client/src/utils/trashSync.js
// Keeps the Borrow & Lend "Recently Deleted" lists in sync with the server.
// - Local account / server off -> nothing happens, localStorage is used as before.
// - Server on -> on load: server entries are MERGED into the local list (nothing is deleted),
//   local-only entries are sent to the server. After that, every change is saved.
// Nothing here ever throws. It never deletes more than a few entries in one pass.

import { useEffect, useRef, useState } from 'react';
import { fetchData, saveItem, deleteItem, hasServerLogin } from './api';

const TRASH_DAYS = 30;
const MAX_DELETES_PER_PASS = 5; // safety: never delete more than this in one pass

// field = 'record' (borrowLendTrash) or 'repayment' (borrowLendRepTrash)
const idOf = (entry, field) => {
  try {
    const item = entry && entry[field];
    return item && item.id !== undefined && item.id !== null
      ? String(item.id)
      : null;
  } catch {
    return null;
  }
};

// A trash entry never changes after it is created, so id + deletedAt is enough
const signatureOf = (entry, field) =>
  `${idOf(entry, field)}:${Number(entry && entry.deletedAt) || 0}`;

// type  = 'borrowLendTrash' or 'borrowLendRepTrash'
// field = 'record' or 'repayment'
export function useTrashSync(type, field, trash, setTrash) {
  const [ready, setReady] = useState(false);

  const trashRef = useRef(trash);
  const baselineRef = useRef(null); // Map: id -> signature, as last known on the server
  const queueRef = useRef(Promise.resolve());

  trashRef.current = trash;

  // 1) Load from the server once, then merge
  useEffect(() => {
    let cancelled = false;

    baselineRef.current = null;
    setReady(false);

    if (!hasServerLogin()) return undefined;

    (async () => {
      try {
        const answer = await fetchData(type);

        if (cancelled) return;
        if (!answer.ok || !Array.isArray(answer.data)) return; // server off: local only

        const oldest = Date.now() - TRASH_DAYS * 86400000;

        const server = answer.data.filter(
          (entry) =>
            idOf(entry, field) !== null && Number(entry.deletedAt) > oldest
        );

        const baseline = new Map();
        server.forEach((entry) =>
          baseline.set(idOf(entry, field), signatureOf(entry, field))
        );

        // add the entries that are only on the server (nothing is removed)
        setTrash((prev) => {
          const list = Array.isArray(prev) ? prev : [];
          const have = new Set(
            list.map((entry) => idOf(entry, field)).filter((key) => key !== null)
          );
          const extra = server.filter((entry) => !have.has(idOf(entry, field)));

          return extra.length > 0 ? [...list, ...extra] : list;
        });

        baselineRef.current = baseline;
        setReady(true);
      } catch {
        /* ignore: local trash keeps working */
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, field]);

  // One pass: save new entries, delete removed entries
  const syncOnce = async () => {
    const baseline = baselineRef.current;
    if (!(baseline instanceof Map)) return;

    const list = Array.isArray(trashRef.current) ? trashRef.current : [];
    const seen = new Set();
    const toSave = [];

    for (const entry of list) {
      const id = idOf(entry, field);
      if (id === null) continue;

      seen.add(id);
      const signature = signatureOf(entry, field);

      if (baseline.get(id) !== signature) toSave.push({ id, signature, entry });
    }

    let toDelete = Array.from(baseline.keys()).filter((id) => !seen.has(id));

    if (toDelete.length > MAX_DELETES_PER_PASS) {
      console.warn(
        `trashSync: ${toDelete.length} deletes in "${type}" blocked for safety. Server data kept.`
      );
      toDelete = [];
    }

    for (const item of toSave) {
      if (!hasServerLogin()) return;
      const result = await saveItem(type, item.entry);
      if (result.ok) baseline.set(item.id, item.signature);
    }

    for (const id of toDelete) {
      if (!hasServerLogin()) return;
      const result = await deleteItem(type, id);
      if (result.ok || result.status === 404) baseline.delete(id);
    }
  };

  // 2) Save every change (passes run one after another, never two at once)
  useEffect(() => {
    if (!ready) return;

    queueRef.current = queueRef.current
      .then(() => syncOnce())
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, trash]);
}