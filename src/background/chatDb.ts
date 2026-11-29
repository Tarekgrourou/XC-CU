/* IndexedDB for chat metadata and snapshots.
 *
 * Owned by the background worker on purpose: IndexedDB is per-origin, and a
 * content script's database would belong to claude.ai rather than the extension.
 * Other contexts reach it through runtime messages. No dependency — a small
 * promise wrapper is enough for three stores. */

import type { CalibrationSample } from '../shared/calibration';
import type { ChatRecord, Snapshot } from '../shared/types';
import { migrateChatRecord, migrateIndexV4 } from './migrations';

const DB_NAME = 'claude-usage';
const DB_VERSION = 4;
export type StoreName = 'chats' | 'snapshots' | 'meta' | 'calibration';

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = req.result;
      if (!db.objectStoreNames.contains('chats')) {
        const chats = db.createObjectStore('chats', { keyPath: 'id' });
        chats.createIndex('collection', 'collection');
        chats.createIndex('updatedAt', 'updatedAt');
        chats.createIndex('lastOpenedAt', 'lastOpenedAt');
      } else if (e.oldVersion < 4) {
        // v1 → v2: auto "projects" become Collections; v4: placeholder-title and title-only output
        // cleaned. User edits are kept (see migrations.ts).
        const chats = req.transaction!.objectStore('chats');
        const fromV1 = e.oldVersion < 2;
        if (fromV1) {
          if (chats.indexNames.contains('project')) chats.deleteIndex('project');
          if (!chats.indexNames.contains('collection')) chats.createIndex('collection', 'collection');
        }
        chats.openCursor().onsuccess = (ev) => {
          const cursor = (ev.target as IDBRequest<IDBCursorWithValue | null>).result;
          if (!cursor) return;
          cursor.update(migrateIndexV4(fromV1 ? migrateChatRecord(cursor.value) : cursor.value));
          cursor.continue();
        };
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

export const getAllChats = () => withStore('chats', 'readonly', (s) => done(s.getAll() as IDBRequest<ChatRecord[]>));

export const getChat = (id: string) =>
  withStore('chats', 'readonly', (s) => done(s.get(id) as IDBRequest<ChatRecord | undefined>)).then((r) => r ?? null);

export function putChats(records: ChatRecord[]): Promise<void> {
  if (!records.length) return Promise.resolve();
  return withStore('chats', 'readwrite', (s) => {
    for (const r of records) s.put(r);
  });
}

export const getSnapshot = (chatId: string) =>
  withStore('snapshots', 'readonly', (s) => done(s.get(chatId) as IDBRequest<Snapshot | undefined>)).then((r) => r ?? null);

export const putSnapshot = (snapshot: Snapshot) => withStore('snapshots', 'readwrite', (s) => void s.put(snapshot));

export const getMeta = <T>(key: string) =>
  withStore('meta', 'readonly', (s) => done(s.get(key) as IDBRequest<{ key: string; value: T } | undefined>)).then((r) => r?.value ?? null);

export const putMeta = <T>(key: string, value: T) => withStore('meta', 'readwrite', (s) => void s.put({ key, value }));

export async function clearAll(): Promise<void> {
  for (const name of ['chats', 'snapshots', 'meta', 'calibration'] as StoreName[]) await withStore(name, 'readwrite', (s) => void s.clear());
}

// ---- calibration (replies-left estimate) ----

export const getCalibrationSamples = (family: string) =>
  withStore('calibration', 'readonly', (s) => done(s.get(family) as IDBRequest<{ family: string; samples: CalibrationSample[] } | undefined>)).then(
    (r) => r?.samples ?? [],
  );

export const putCalibrationSamples = (family: string, samples: CalibrationSample[]) =>
  withStore('calibration', 'readwrite', (s) => void s.put({ family, samples }));

export const clearCalibration = () => withStore('calibration', 'readwrite', (s) => void s.clear());
