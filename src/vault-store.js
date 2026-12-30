import {
  collection, doc, getDocFromServer, onSnapshot, runTransaction, serverTimestamp,
} from "firebase/firestore";
import { normalizeSnippet, TRASH_RETENTION_MS } from "./schema.js";

const MIGRATION_PAGE = 8;

export function createVaultStore(db, uid) {
  const snippets = collection(db, "vaults", uid, "snippets");
  const legacy = doc(db, "vaults", uid);
  const progress = doc(db, "vaults", uid, "migration", "legacy-v1");

  function data(entry, revision) {
    return { ...normalizeSnippet(entry), revision, updatedAt: serverTimestamp() };
  }

  async function readLegacy() {
    const source = await getDocFromServer(legacy);
    if (!source.exists()) return [];
    const entries = source.data().texts;
    if (!Array.isArray(entries)) throw new Error("The legacy vault does not contain a list of snippets.");
    return entries;
  }

  async function migrateLegacy(isCurrent = () => true) {
    const saved = (await getDocFromServer(progress)).data();
    if (saved && saved.next === saved.total) return;
    const source = await readLegacy();
    const fallback = Date.now();
    const entries = source.map((entry, index) => {
      try {
        return normalizeSnippet(entry, fallback);
      } catch (error) {
        throw new Error("Legacy entry " + (index + 1) + ": " + error.message);
      }
    });

    let next = saved?.next ?? 0;
    do {
      if (!isCurrent()) return;
      const beforePage = next;
      try {
        next = await runTransaction(db, async (transaction) => {
          const current = (await transaction.get(progress)).data();
          const start = current?.next ?? 0;
          if (current && current.total !== entries.length) {
            throw new Error("The legacy vault changed during migration. Contact support before retrying.");
          }
          if (current && start === current.total) return start;

          const end = Math.min(start + MIGRATION_PAGE, entries.length);
          const refs = entries.slice(start, end).map((_, offset) => doc(snippets, "legacy-" + (start + offset)));
          const snapshots = await Promise.all(refs.map((ref) => transaction.get(ref)));
          if (!isCurrent()) return start;
          snapshots.forEach((snapshot, offset) => {
            if (!snapshot.exists()) transaction.set(snapshot.ref, data(entries[start + offset], 1));
          });
          transaction.set(progress, { next: end, total: entries.length, updatedAt: serverTimestamp() });
          return end;
        });
      } catch (error) {
        // A competing page may be committed before the rules evaluate this write.
        if (error.code !== "permission-denied" || !isCurrent()) throw error;
        const latest = (await getDocFromServer(progress)).data();
        if (!latest || latest.total !== entries.length ||
          (latest.next <= beforePage && latest.next !== latest.total)) throw error;
        next = latest.next;
      }
    } while (next < entries.length);
  }

  function subscribe(onChange, onError) {
    return onSnapshot(snippets, { includeMetadataChanges: true }, (snapshot) => {
      if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) {
        onChange(null);
        return;
      }
      const items = snapshot.docs.map((entry) => ({ ...entry.data(), id: entry.id }));
      onChange(items);
    }, onError);
  }

  async function create(entry) {
    const ref = doc(snippets);
    const value = data(entry, 1);
    await runTransaction(db, async (transaction) => {
      await transaction.get(ref);
      transaction.set(ref, value);
    });
  }

  function change(entry, changes) {
    const value = data({ ...entry, ...changes }, entry.revision + 1);
    return changeExisting(entry, (transaction, ref) => transaction.set(ref, value));
  }

  function remove(entry) {
    return changeExisting(entry, (transaction, ref) => transaction.delete(ref));
  }

  function changeExisting(entry, write) {
    const ref = doc(snippets, entry.id);
    return runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists() || snapshot.data().revision !== entry.revision) {
        throw new Error("This snippet changed on another device. Reopen it and review your changes before saving.");
      }
      write(transaction, ref);
    });
  }

  function importEntries(entries) {
    const writes = entries.map((entry) => [doc(snippets), data(entry, 1)]);
    return runTransaction(db, async (transaction) => {
      await transaction.get(progress);
      for (const [ref, value] of writes) transaction.set(ref, value);
    });
  }

  function removeExpired(items, isCurrent) {
    const cutoff = Date.now() - TRASH_RETENTION_MS;
    return (async () => {
      for (const entry of items) {
        if (!isCurrent()) return;
        if (entry.deleted && entry.deletedAt <= cutoff) {
          // A restore or edit on another device wins over unattended cleanup.
          await remove(entry).catch(() => {});
        }
      }
    })();
  }

  return { migrateLegacy, readLegacy, subscribe, create, change, remove, importEntries, removeExpired };
}
