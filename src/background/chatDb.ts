/* IndexedDB for snapshots.
 *
 * Owned by the background worker on purpose: IndexedDB is per-origin, and a
 * content script's database would belong to claude.ai rather than the extension.
 * Other contexts reach it through runtime messages. No dependency — a small
 * promise wrapper is enough.
 *
 * The 'chats', 'meta' and 'calibration' stores belong to features removed in v2 step 1:
 * nothing reads or writes them any more, but they are still created (schema unchanged at v4)
 * and still emptied by "Clear tracked data" until the v2 step 2 migration deletes them. */

import type { Snapshot } from '../shared/types';

const DB_NAME = 'claude-usage';
const DB_VERSION = 4;
export type StoreName = 'chats' | 'snapshots' | 'meta' | 'calibration';

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('chats')) {
        const chats = db.createObjectStore('chats', { keyPath: 'id' });
        chats.createIndex('collection', 'collection');
        chats.createIndex('updatedAt', 'updatedAt');
        chats.createIndex('lastOpenedAt', 'lastOpenedAt');
      }
      if (!db.objectStoreNames.contains('snapshots')) db.createObjectStore('snapshots', { keyPath: 'chatId' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      // v3: reply-cost samples for the replies-left estimate, one record per model family
      if (!db.objectStoreNames.contains('calibration')) db.createObjectStore('calibration', { keyPath: 'family' });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      // Chrome can close the connection (storage pressure, profile shutdown): reopen on next use.
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

function done<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(name: StoreName, mode: IDBTransactionMode, fn: (store: IDBObjectStore) => Promise<T> | T): Promise<T> {
  const db = await open();
  const tx = db.transaction(name, mode);
  const finished = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  const result = await fn(tx.objectStore(name));
  await finished;
  return result;
}

export const getSnapshot = (chatId: string) =>
  withStore('snapshots', 'readonly', (s) => done(s.get(chatId) as IDBRequest<Snapshot | undefined>)).then((r) => r ?? null);

export const putSnapshot = (snapshot: Snapshot) => withStore('snapshots', 'readwrite', (s) => void s.put(snapshot));

/** "Clear tracked data": every store, including the removed features' (see the header). */
export async function clearAll(): Promise<void> {
  for (const name of ['chats', 'snapshots', 'meta', 'calibration'] as StoreName[]) await withStore(name, 'readwrite', (s) => void s.clear());
}
