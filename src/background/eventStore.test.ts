import { SETTINGS_VERSION } from '../shared/constants';
/* The v4 migration against a real IndexedDB implementation (fake-indexeddb, dev-only). */

import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UsageEvent } from '../shared/types';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 2, 12);

// ---- chrome.storage.local in memory -------------------------------------------

let store: Record<string, unknown>;
function mockChrome() {
  store = {};
  const copy = <T>(v: T): T => (v === undefined ? v : structuredClone(v));
  (globalThis as unknown as { chrome: unknown }).chrome = {
    storage: {
      local: {
        get: async (keys?: string | string[] | null) => {
          const list = keys == null ? Object.keys(store) : Array.isArray(keys) ? keys : [keys];
          const out: Record<string, unknown> = {};
          for (const k of list) if (k in store) out[k] = copy(store[k]);
          return out;
        },
        set: async (items: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(items)) store[k] = copy(v);
        },
        remove: async (keys: string | string[]) => {
          for (const k of Array.isArray(keys) ? keys : [keys]) delete store[k];
        },
      },
    },
    runtime: {},
  };
}

// ---- fixtures -----------------------------------------------------------------------

const ev = (id: string, ts: number, extra: Partial<UsageEvent> = {}): UsageEvent => ({
  id,
  ts,
  conversationId: 'c1',
  model: 'claude-sonnet-4-5',
  family: 'sonnet',
  inputTokens: 100,
  outputTokens: 50,
  durationMs: 1000,
  kind: 'message',
  messageId: `m-${id}`,
  ...extra,
});

const V3_SETTINGS = {
  settingsVersion: 3,
  theme: 'dark',
  showChatHint: true,
  focusAutoHideMs: 5000,
  composerLine: false,
  composerLineStyle: 'text',
  composerLineItems: { session: true, context: true, repliesLeft: false, weekly: false },
  features: { contextMeter: true, compression: true, chatIndex: true, replyForecast: false },
};

/** The database exactly as v1.2 / step 1 left it: v4 with chats, snapshots, meta, calibration. */
function makeV4Db(): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('claude-usage', 4);
    req.onupgradeneeded = () => {
      const db = req.result;
      const chats = db.createObjectStore('chats', { keyPath: 'id' });
      chats.createIndex('collection', 'collection');
      chats.createIndex('updatedAt', 'updatedAt');
      chats.createIndex('lastOpenedAt', 'lastOpenedAt');
      chats.put({ id: 'chat-1', title: 'Old chat', collection: 'x', updatedAt: 1, lastOpenedAt: 1 });
      db.createObjectStore('snapshots', { keyPath: 'chatId' }).put({ chatId: 'c1', title: 'S', markdown: '# S', source: 'local', createdAt: 1 });
      db.createObjectStore('meta', { keyPath: 'key' }).put({ key: 'corpus', value: 1 });
      db.createObjectStore('calibration', { keyPath: 'family' }).put({ family: 'sonnet', samples: [] });
    };
    req.onsuccess = () => {
      req.result.close();
      resolve();
    };
    req.onerror = () => reject(req.error);
  });
}

/** Version, stores and record counts, read with a separate connection. */
function inspect(): Promise<{ version: number; stores: string[]; counts: Record<string, number> }> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('claude-usage');
    req.onsuccess = () => {
      const db = req.result;
      const stores = [...db.objectStoreNames].sort();
      const counts: Record<string, number> = {};
      if (!stores.length) {
        db.close();
        return resolve({ version: db.version, stores, counts });
      }
      const tx = db.transaction(stores, 'readonly');
      for (const s of stores) {
        const c = tx.objectStore(s).count();
        c.onsuccess = () => (counts[s] = c.result);
      }
      tx.oncomplete = () => {
        db.close();
        resolve({ version: db.version, stores, counts });
      };
    };
    req.onerror = () => reject(req.error);
  });
}

async function load() {
  vi.resetModules();
  const eventStore = await import('./eventStore');
  const chatDb = await import('./chatDb');
  const migration = await import('../shared/migration');
  return { eventStore, chatDb, migration };
}

beforeEach(() => {
  (globalThis as unknown as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
  mockChrome();
  vi.restoreAllMocks();
});

const legacy = [ev('a', NOW - 3 * DAY), ev('b', NOW - 2 * DAY), ev('c', NOW - DAY, { conversationId: 'c2' })];

describe('v4 migration on IndexedDB', () => {
  it('success: copies every reply, deletes the removed stores, cleans chrome.storage, writes settings v4', async () => {
    await makeV4Db();
    Object.assign(store, { 'cu.events': legacy, 'cu.indexVersion': 7, 'cu.indexBackfill': { done: true }, 'cu.calibration': {}, 'cu.settings': V3_SETTINGS });
    const { eventStore } = await load();

    const marker = await eventStore.runMigration({ now: NOW });
    expect(marker).toMatchObject({ state: 'done', attempts: 1, lastError: null, skippedInvalid: 0 });

    const db = await inspect();
    expect(db.version).toBe(5);
    expect(db.stores).toEqual(['events', 'snapshots']);
    expect(db.counts).toEqual({ events: 3, snapshots: 1 });
    for (const k of ['cu.events', 'cu.indexVersion', 'cu.indexBackfill', 'cu.calibration']) expect(k in store).toBe(false);
    expect(store['cu.settings']).toMatchObject({ settingsVersion: SETTINGS_VERSION, theme: 'dark', composerLine: true, features: { contextMeter: true, paceIndicator: true, replyCost: false } });
    expect('showChatHint' in (store['cu.settings'] as object)).toBe(false);
    expect(store['cu.migration']).toEqual(marker);

    // Reads and the de-dup now come from IndexedDB; a second start does nothing.
    eventStore.setMigrationGate(Promise.resolve());
    expect((await eventStore.queryEvents({})).map((e) => e.id)).toEqual(['a', 'b', 'c']);
    expect((await eventStore.queryEvents({ since: NOW - 2.5 * DAY })).map((e) => e.id)).toEqual(['b', 'c']);
    expect((await eventStore.queryEvents({ since: NOW - DAY / 2, conversationId: 'c1' })).map((e) => e.id)).toEqual(['a', 'b']);
    expect(await eventStore.isRecorded('m-b')).toBe(true);
    expect(await eventStore.isRecorded('m-z')).toBe(false);
    expect(await eventStore.runMigration({ now: NOW + 1 })).toEqual(marker);
  });

  it('count mismatch: rolls back (DB stays v4, all stores intact, cu.events untouched), marks pending, retries on the next start', async () => {
    await makeV4Db();
    Object.assign(store, { 'cu.events': legacy, 'cu.calibration': { x: 1 }, 'cu.settings': V3_SETTINGS });
    const before = structuredClone(store);
    let { eventStore, migration } = await load();

    // A copy that comes up one short of what was planned.
    const short = (source: unknown) => {
      const plan = migration.planEventCopy(source);
      return { ...plan, expected: plan.expected + 1 };
    };
    const marker = await eventStore.runMigration({ now: NOW, planCopy: short });
    expect(marker).toMatchObject({ state: 'pending', attempts: 1 });
    expect(marker?.lastError).toMatch(/copy check failed: 3 of 4/);

    const db = await inspect();
    expect(db.version).toBe(4);
    expect(db.stores).toEqual(['calibration', 'chats', 'meta', 'snapshots']);
    expect(db.counts).toEqual({ calibration: 1, chats: 1, meta: 1, snapshots: 1 });
    const { 'cu.migration': _m, ...rest } = store;
    expect(rest).toEqual(before); // cu.events, cu.calibration and v3 settings untouched

    // While pending, replies keep going to cu.events.
    eventStore.setMigrationGate(Promise.resolve());
    await eventStore.appendEvent(ev('d', NOW), NOW);
    expect((store['cu.events'] as UsageEvent[]).map((e) => e.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(store['cu.eventsInfo']).toMatchObject({ count: 4, where: 'storage' });

    // Next start: the retry copies everything, including the reply recorded meanwhile.
    ({ eventStore } = await load());
    const retried = await eventStore.runMigration({ now: NOW + 1 });
    expect(retried).toMatchObject({ state: 'done', attempts: 2, lastError: null });
    expect((await inspect()).counts).toEqual({ events: 4, snapshots: 1 });
    expect('cu.events' in store).toBe(false);
  });

  it('re-run after a crash: DB already v5 with cu.events still there → re-copy, verify, no duplicates, then clean up', async () => {
    await makeV4Db();
    Object.assign(store, { 'cu.events': legacy, 'cu.indexBackfill': {}, 'cu.settings': V3_SETTINGS });
    let { chatDb, migration, eventStore } = await load();

    // The browser closed right after the upgrade committed: nothing in chrome.storage changed.
    const plan = migration.planEventCopy(store['cu.events']);
    await chatDb.upgradeWithCopy(plan.records, plan.expected);
    expect((await inspect()).version).toBe(5);
    expect('cu.events' in store && 'cu.indexBackfill' in store && !('cu.migration' in store)).toBe(true);

    ({ eventStore } = await load());
    const marker = await eventStore.runMigration({ now: NOW });
    expect(marker).toMatchObject({ state: 'done', attempts: 1 });
    const db = await inspect();
    expect(db.counts).toEqual({ events: 3, snapshots: 1 }); // no duplicates
    expect('cu.events' in store || 'cu.indexBackfill' in store).toBe(false);
    expect(store['cu.settings']).toMatchObject({ settingsVersion: SETTINGS_VERSION });
  });

  it('prunes in batches: oldest first, 500 per transaction, for age and for count', async () => {
    const old = Array.from({ length: 1_200 }, (_, i) => ev(`old-${i}`, NOW - 500 * DAY + i));
    const recent = Array.from({ length: 30 }, (_, i) => ev(`new-${i}`, NOW - 10 * DAY + i));
    store['cu.events'] = [...old, ...recent];
    const { eventStore, chatDb } = await load();
    expect(await eventStore.runMigration({ now: NOW })).toMatchObject({ state: 'done' });
    eventStore.setMigrationGate(Promise.resolve());

    const tx = vi.spyOn(IDBDatabase.prototype, 'transaction');
    await eventStore.appendEvent(ev('fresh', NOW), NOW);
    const writes = tx.mock.calls.filter(([, mode]) => mode === 'readwrite').length;
    expect(writes).toBe(1 + 3); // the append, then 500 + 500 + 200
    expect((await inspect()).counts.events).toBe(31);
    expect(store['cu.eventsInfo']).toMatchObject({ count: 31, where: 'indexeddb' });

    // Count limit: the oldest go first.
    expect(await chatDb.pruneEvents({ cutoff: 0, max: 20, batch: 5 })).toBe(11);
    const left = await eventStore.queryEvents({});
    expect(left).toHaveLength(20);
    expect(left[0].id).toBe('new-11');
    expect(left.at(-1)?.id).toBe('fresh');
  });

  it('skips a record without a numeric ts and counts it in the marker', async () => {
    await makeV4Db();
    store['cu.events'] = [ev('a', NOW - DAY), { ...ev('bad', 0), ts: 'yesterday' }, ev('b', NOW)];
    const { eventStore, migration } = await load();
    const marker = await eventStore.runMigration({ now: NOW });
    expect(marker).toMatchObject({ state: 'done', skippedInvalid: 1 });
    expect((await inspect()).counts.events).toBe(2);
    expect('cu.events' in store).toBe(false);
    eventStore.setMigrationGate(Promise.resolve());
    await eventStore.publishEventsInfo();
    expect(migration.storageDebugLines(marker, store['cu.eventsInfo'] as never)).toEqual([
      'Migration: done · attempts 1 · 1 invalid skipped',
      'Events: 2 in IndexedDB',
    ]);
  });

  it('fresh install: creates v5 with events and snapshots, nothing to copy', async () => {
    const { eventStore } = await load();
    expect(await eventStore.runMigration({ now: NOW })).toMatchObject({ state: 'done', skippedInvalid: 0 });
    expect(await inspect()).toEqual({ version: 5, stores: ['events', 'snapshots'], counts: { events: 0, snapshots: 0 } });
    expect(store['cu.settings']).toMatchObject({ settingsVersion: SETTINGS_VERSION, composerLine: true });
  });
});
