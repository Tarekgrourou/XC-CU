/* IndexedDB: snapshots and tracked replies (`events`).
 *
 * Owned by the background worker on purpose: IndexedDB is per-origin, and a
 * content script's database would belong to claude.ai rather than the extension.
 * Other contexts reach it through runtime messages. No dependency — a small
 * promise wrapper is enough.
 *
 * v5 (v2 step 2): `events` (keyPath id; indexes ts, messageId, conversationId) is added and the
 * removed features' `chats`, `meta` and `calibration` stores are deleted. The upgrade from v4 is
 * done only by `upgradeWithCopy` (background/eventStore.ts), which copies `cu.events` inside the
 * upgrade transaction and aborts it — deleting nothing — if the count doesn't match. Normal use
 * opens the database at whatever version it has, after that start-up migration has run. */

import { copyVerdict, EVENTS_DB_VERSION, pruneBatches } from '../shared/migration';
import type { EventsQuery, Snapshot, UsageEvent } from '../shared/types';

export const DB_NAME = 'claude-usage';
export const DB_VERSION = EVENTS_DB_VERSION;
const REMOVED_STORES = ['chats', 'meta', 'calibration'];

let dbPromise: Promise<IDBDatabase> | null = null;
let gate: Promise<unknown> = Promise.resolve();

/** Normal use waits for this (the start-up migration), so it never opens the database mid-upgrade. */
export function waitFor(p: Promise<unknown>): void {
  gate = p.catch(() => undefined);
}

function openRaw(version?: number): IDBOpenDBRequest {
  return version === undefined ? indexedDB.open(DB_NAME) : indexedDB.open(DB_NAME, version);
}

function settle(req: IDBOpenDBRequest): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

/** The shared connection, at the database's current version. */
function open(): Promise<IDBDatabase> {
  dbPromise ??= gate
    .then(() => settle(openRaw()))
    .then(
      (db) => {
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        // Chrome can close the connection (storage pressure, profile shutdown): reopen on next use.
        db.onclose = () => {
          dbPromise = null;
        };
        return db;
      },
      (e) => {
        dbPromise = null;
        throw e;
      },
    );
  return dbPromise;
}

/** Closes the shared connection (before an upgrade, and between tests). */
export async function closeDb(): Promise<void> {
  const p = dbPromise;
  dbPromise = null;
  // Not awaited: a connection still waiting for the migration gate must not block the migration.
  p?.then(
    (db) => db.close(),
    () => undefined,
  );
}

/** The database's version now (creates an empty v1 database if there is none). */
export async function currentVersion(): Promise<number> {
  const db = await settle(openRaw());
  const v = db.version;
  db.close();
  return v;
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'));
  });
}

function createEventsStore(db: IDBDatabase): IDBObjectStore {
  const events = db.createObjectStore('events', { keyPath: 'id' });
  events.createIndex('ts', 'ts');
  events.createIndex('messageId', 'messageId');
  events.createIndex('conversationId', 'conversationId');
  return events;
}

/**
 * The v4 → v5 upgrade, in one versionchange transaction: create `events` (and `snapshots` on a
 * fresh install), put every record, count, and only if the count is `expected` delete the
 * removed stores. A wrong count aborts the transaction: the database stays at its old version
 * with every store, and this rejects. A browser closing mid-way rolls back the same way.
 */
export async function upgradeWithCopy(records: UsageEvent[], expected: number): Promise<void> {
  await closeDb();
  let failure: Error | null = null;
  const req = openRaw(DB_VERSION);
  req.onupgradeneeded = () => {
    const db = req.result;
    const tx = req.transaction!;
    try {
      if (!db.objectStoreNames.contains('snapshots')) db.createObjectStore('snapshots', { keyPath: 'chatId' });
      const events = db.objectStoreNames.contains('events') ? tx.objectStore('events') : createEventsStore(db);
      for (const r of records) events.put(r);
      const count = events.count();
      count.onsuccess = () => {
        if (copyVerdict(expected, count.result) !== 'ok') {
          failure = new Error(`copy check failed: ${count.result} of ${expected} replies in IndexedDB`);
          tx.abort();
          return;
        }
        for (const name of REMOVED_STORES) if (db.objectStoreNames.contains(name)) db.deleteObjectStore(name);
      };
    } catch (e) {
      failure = e instanceof Error ? e : new Error(String(e));
      tx.abort();
    }
  };
  try {
    (await settle(req)).close();
  } catch (e) {
    throw failure ?? e;
  }
}

/** Database already v5 with `cu.events` still there: put every record again (same ids, so no
 * duplicates) and return how many of them are now in the store. */
export async function recopyEvents(records: UsageEvent[]): Promise<number> {
  // Its own connection: this runs inside the start-up migration that `open()` waits for.
  await closeDb();
  const db = await settle(openRaw());
  try {
    const put = db.transaction('events', 'readwrite');
    for (const r of records) put.objectStore('events').put(r);
    await txDone(put);
    const check = db.transaction('events', 'readonly');
    const store = check.objectStore('events');
    let found = 0;
    for (const r of records) {
      const q = store.getKey(r.id);
      q.onsuccess = () => {
        if (q.result !== undefined) found++;
      };
    }
    await txDone(check);
    return found;
  } finally {
    db.close();
  }
}

// ---- events --------------------------------------------------------------------

export async function hasEventsStore(): Promise<boolean> {
  return (await open()).objectStoreNames.contains('events');
}

export async function putEvent(e: UsageEvent): Promise<void> {
  const tx = (await open()).transaction('events', 'readwrite');
  tx.objectStore('events').put(e);
  await txDone(tx);
}

export async function hasMessageId(messageId: string): Promise<boolean> {
  const tx = (await open()).transaction('events', 'readonly');
  const q = tx.objectStore('events').index('messageId').count(messageId);
  await txDone(tx);
  return q.result > 0;
}

/** When the newest recorded reply finished, or null with none. */
export async function latestEventTs(): Promise<number | null> {
  const tx = (await open()).transaction('events', 'readonly');
  const q = tx.objectStore('events').index('ts').openCursor(null, 'prev');
  let ts: number | null = null;
  q.onsuccess = () => {
    ts = (q.result?.value as UsageEvent | undefined)?.ts ?? null;
  };
  await txDone(tx);
  return ts;
}

export async function countEvents(): Promise<number> {
  const tx = (await open()).transaction('events', 'readonly');
  const q = tx.objectStore('events').count();
  await txDone(tx);
  return q.result;
}

/** Replies since `since` plus every reply of `conversationId`; all of them without either. In time order. */
export async function queryEvents(query: EventsQuery): Promise<UsageEvent[]> {
  const tx = (await open()).transaction('events', 'readonly');
  const store = tx.objectStore('events');
  const reqs: IDBRequest<UsageEvent[]>[] = [];
  if (query.since === undefined && !query.conversationId) reqs.push(store.index('ts').getAll());
  if (query.since !== undefined) reqs.push(store.index('ts').getAll(IDBKeyRange.lowerBound(query.since)));
  if (query.conversationId) reqs.push(store.index('conversationId').getAll(query.conversationId));
  await txDone(tx);
  if (reqs.length === 1) return reqs[0].result;
  const byId = new Map<string, UsageEvent>();
  for (const r of reqs) for (const e of r.result) byId.set(e.id, e);
  return [...byId.values()].sort((a, b) => a.ts - b.ts);
}

/** Keeps replies newer than `cutoff` and at most `max`, deleting the oldest in batches of `batch`
 * (one transaction each, so a large clean-up never holds one long transaction). Returns how many. */
export async function pruneEvents(o: { cutoff: number; max: number; batch: number }): Promise<number> {
  const db = await open();
  const read = db.transaction('events', 'readonly');
  const count = read.objectStore('events').count();
  const expired = read.objectStore('events').index('ts').count(IDBKeyRange.upperBound(o.cutoff, true));
  await txDone(read);
  const batches = pruneBatches({ count: count.result, expired: expired.result, max: o.max, batch: o.batch });
  let deleted = 0;
  for (const n of batches) {
    const tx = db.transaction('events', 'readwrite');
    const cursor = tx.objectStore('events').index('ts').openCursor();
    let left = n;
    cursor.onsuccess = () => {
      const c = cursor.result;
      if (!c || left <= 0) return;
      c.delete();
      left--;
      deleted++;
      c.continue();
    };
    await txDone(tx);
  }
  return deleted;
}

// ---- snapshots -----------------------------------------------------------------

export async function getSnapshot(chatId: string): Promise<Snapshot | null> {
  const tx = (await open()).transaction('snapshots', 'readonly');
  const q = tx.objectStore('snapshots').get(chatId) as IDBRequest<Snapshot | undefined>;
  await txDone(tx);
  return q.result ?? null;
}

export async function putSnapshot(snapshot: Snapshot): Promise<void> {
  const tx = (await open()).transaction('snapshots', 'readwrite');
  tx.objectStore('snapshots').put(snapshot);
  await txDone(tx);
}

/** "Clear tracked data": snapshots and tracked replies. */
export async function clearAll(): Promise<void> {
  const db = await open();
  const names = ['snapshots', 'events'].filter((n) => db.objectStoreNames.contains(n));
  if (!names.length) return;
  const tx = db.transaction(names, 'readwrite');
  for (const n of names) tx.objectStore(n).clear();
  await txDone(tx);
}
