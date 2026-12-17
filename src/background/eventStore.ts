/* Tracked replies, and the v4 migration that moves them from `cu.events` (chrome.storage) into
 * the IndexedDB `events` store.
 *
 * Migration (runs at every service-worker start, inside the background's serial queue, before any
 * reply is recorded; returns at once when done):
 *   1. read `cu.events` and plan the copy (shared/migration.ts planEventCopy);
 *   2. database below v5: one upgrade transaction creates `events`, puts every record, counts, and
 *      only if the count matches deletes the chats / meta / calibration stores — else it aborts and
 *      nothing changes;
 *      database already v5 with `cu.events` still there: put every record again (same ids, no
 *      duplicates) and check every one is present;
 *   3. only after that check: remove `cu.events`, `cu.indexVersion`, `cu.indexBackfill`, `cu.calibration`;
 *   4. write settings v4;
 *   5. write the marker `cu.migration` (done).
 * Any failure: the marker says pending (attempts, last error), nothing is deleted, and the next
 * start tries again. While pending, replies keep going to `cu.events` (database still v4) and are
 * read from there. */

import { DAY, KEYS, LEGACY_V3_KEYS, MAX_EVENTS, PRUNE_BATCH, RETENTION_DAYS } from '../shared/constants';
import { familyOf } from '../shared/models';
import { copyVerdict, migrationAction, nextMarker, planEventCopy, type EventCopyPlan } from '../shared/migration';
import { normalizeSettings } from '../shared/storage';
import type { EventsInfo, EventsQuery, MigrationMarker, UsageEvent } from '../shared/types';
import * as db from './chatDb';
import { filterEvents, insertByTime, isDuplicate, mergeEvents, pruneArray } from './events';

let ready: Promise<unknown> = Promise.resolve();

/** Reads and writes of replies wait for the start-up migration. */
export function setMigrationGate(p: Promise<unknown>): void {
  ready = p.catch(() => undefined);
  db.waitFor(ready);
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function runMigration(opts: { now?: number; planCopy?: (source: unknown) => EventCopyPlan } = {}): Promise<MigrationMarker | null> {
  const now = opts.now ?? Date.now();
  const raw = await chrome.storage.local.get([KEYS.legacyEvents, KEYS.migration]);
  const marker: MigrationMarker | null = raw[KEYS.migration] ?? null;
  let next: MigrationMarker;
  try {
    const action = migrationAction({ dbVersion: await db.currentVersion(), legacyPresent: raw[KEYS.legacyEvents] !== undefined, marker });
    if (action === 'none') return marker;
    const plan = (opts.planCopy ?? planEventCopy)(raw[KEYS.legacyEvents]);
    if (action === 'upgrade') await db.upgradeWithCopy(plan.records, plan.expected);
    if (action === 'recopy') {
      const found = await db.recopyEvents(plan.records);
      if (copyVerdict(plan.expected, found) !== 'ok') throw new Error(`copy check failed: ${found} of ${plan.expected} replies in IndexedDB`);
    }
    // The copy is verified: only now is anything deleted.
    await chrome.storage.local.remove([KEYS.legacyEvents, ...LEGACY_V3_KEYS]);
    const stored = await chrome.storage.local.get(KEYS.settings);
    await chrome.storage.local.set({ [KEYS.settings]: normalizeSettings(stored[KEYS.settings]) });
    const skippedInvalid = action === 'finish' ? (marker?.skippedInvalid ?? 0) : plan.skippedInvalid;
    next = nextMarker(marker, { ok: true, skippedInvalid }, now);
  } catch (e) {
    next = nextMarker(marker, { ok: false, error: message(e) }, now);
  }
  await chrome.storage.local.set({ [KEYS.migration]: next });
  return next;
}

// ---- replies ---------------------------------------------------------------------

async function legacyEvents(): Promise<UsageEvent[] | null> {
  const raw = await chrome.storage.local.get(KEYS.legacyEvents);
  return raw[KEYS.legacyEvents] ?? null;
}

async function inDb(): Promise<boolean> {
  await ready;
  return db.hasEventsStore().catch(() => false);
}

/** Each reply once: two tabs on the same chat, or a re-check, report the same message id. */
export async function isRecorded(messageId: string): Promise<boolean> {
  const legacy = await legacyEvents();
  if (legacy && isDuplicate(legacy, messageId)) return true;
  return (await inDb()) ? db.hasMessageId(messageId) : false;
}

/** One record per reply, then the 400-day / 25,000-reply limits. */
export async function appendEvent(event: UsageEvent, now: number): Promise<void> {
  const cutoff = now - RETENTION_DAYS * DAY;
  if (await inDb()) {
    await db.putEvent(event);
    await db.pruneEvents({ cutoff, max: MAX_EVENTS, batch: PRUNE_BATCH });
  } else {
    const events = (await legacyEvents()) ?? [];
    insertByTime(events, event);
    await chrome.storage.local.set({ [KEYS.legacyEvents]: pruneArray(events, cutoff, MAX_EVENTS) });
  }
  await publishEventsInfo();
}

export async function queryEvents(query: EventsQuery): Promise<UsageEvent[]> {
  const legacy = filterEvents((await legacyEvents()) ?? [], query);
  return (await inDb()) ? mergeEvents(await db.queryEvents(query), legacy) : legacy;
}

/** When the newest recorded reply finished (reply-cost pairing: "a reply finished after the reading"). */
export async function latestEventTs(): Promise<number | null> {
  const legacy = (await legacyEvents()) ?? [];
  const fromLegacy = legacy.length ? legacy[legacy.length - 1].ts : null;
  const fromDb = (await inDb()) ? await db.latestEventTs() : null;
  if (fromLegacy === null) return fromDb;
  return fromDb === null ? fromLegacy : Math.max(fromDb, fromLegacy);
}

/** After "Clear tracked data" (cu.events is removed by clearUsageData). */
export async function clearEvents(): Promise<void> {
  await ready;
  await db.clearAll().catch(() => undefined);
  await publishEventsInfo();
}

let rev = 0;

/** Tells open views the replies changed (and gives the debug line its count). */
export async function publishEventsInfo(): Promise<void> {
  const where = (await inDb()) ? 'indexeddb' : 'storage';
  const legacy = (await legacyEvents()) ?? [];
  const count = where === 'indexeddb' ? await db.countEvents() : legacy.length;
  // Families with a reply in the last 30 days, for the "Switch to {model}" rule.
  const recent = await queryEvents({ since: Date.now() - 30 * DAY });
  const recentFamilies = [...new Set(recent.map((e) => familyOf(e.model)))];
  rev = Math.max(rev + 1, Date.now());
  const info: EventsInfo = { rev, count, where, recentFamilies };
  await chrome.storage.local.set({ [KEYS.eventsInfo]: info });
}
