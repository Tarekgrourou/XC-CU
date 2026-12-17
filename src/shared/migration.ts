/* Pure decisions of the v4 migration (settings v4, IndexedDB v5 with the `events` store).
 * The IndexedDB and chrome.storage side lives in background/eventStore.ts and background/chatDb.ts;
 * everything that decides something is here so it can be unit-tested. */

import type { EventsInfo, MigrationMarker, UsageEvent } from './types';

/** IndexedDB version that has the `events` store and no chats / meta / calibration stores. */
export const EVENTS_DB_VERSION = 5;

// ---- settings ------------------------------------------------------------------

/**
 * `composerLine` in settings v4 (default on). Keeps the stored value if the user ever changed it:
 * - stored v4: as stored;
 * - stored before v3, or no boolean stored: on (the key didn't exist, or nothing was chosen);
 * - stored v3 and on: on (v3's default was off, so the user turned it on);
 * - stored v3 and off: off only if the line's style or items differ from the defaults — those
 *   controls only work while the line is on, so the user had it on and turned it off. Otherwise on.
 * `style` and `items` are the raw stored v3 values (`composerLineStyle`, `composerLineItems`), merged
 * over v3's defaults here; the keys themselves are dropped from settings.
 */
export function migrateComposerLine(o: { version: number; stored: unknown; style: unknown; items: unknown }): boolean {
  if (typeof o.stored !== 'boolean') return true;
  if (o.version >= 4 || o.stored) return o.stored;
  if (o.version < 3) return true;
  const d = V3_LINE_DEFAULTS;
  const items = { ...d.items, ...(o.items !== null && typeof o.items === 'object' ? (o.items as object) : {}) } as Record<string, unknown>;
  const style = o.style === 'bar' ? 'bar' : 'text';
  const touched = style !== d.style || Object.entries(d.items).some(([k, v]) => items[k] !== v);
  return !touched;
}

/** v3's composer-line options (removed in v2 step 5.5): only read to tell whether a v3 user touched the line. */
const V3_LINE_DEFAULTS = { style: 'text', items: { session: true, context: true, repliesLeft: false, weekly: false } } as const;

// ---- events copy ---------------------------------------------------------------

export interface EventCopyPlan {
  /** valid records, one per id, in time order */
  records: UsageEvent[];
  /** how many records the copy must end up with */
  expected: number;
  /** records without a numeric `ts`: not copied, counted in the marker */
  skippedInvalid: number;
}

/** What to copy from `cu.events` (anything, as stored) into the `events` store. */
export function planEventCopy(source: unknown): EventCopyPlan {
  const byId = new Map<string, UsageEvent>();
  let skippedInvalid = 0;
  if (Array.isArray(source)) {
    source.forEach((raw, i) => {
      const e = raw as Partial<UsageEvent> | null;
      if (!e || typeof e !== 'object' || typeof e.ts !== 'number' || !Number.isFinite(e.ts)) {
        skippedInvalid++;
        return;
      }
      // Every v1.x record has an id; a missing one gets a stable one so a re-run maps to the same record.
      const id = typeof e.id === 'string' && e.id ? e.id : `legacy-${e.ts.toString(36)}-${i}`;
      if (!byId.has(id)) byId.set(id, { ...(e as UsageEvent), id });
    });
  }
  const records = [...byId.values()].sort((a, b) => a.ts - b.ts);
  return { records, expected: records.length, skippedInvalid };
}

/** The copy is good only if every planned record is in the store; anything else deletes nothing. */
export function copyVerdict(expected: number, copied: number): 'ok' | 'mismatch' {
  return copied === expected ? 'ok' : 'mismatch';
}

export type MigrationAction =
  /** DB below v5 (or missing): upgrade, copying `cu.events` inside the upgrade transaction */
  | 'upgrade'
  /** DB already v5 but `cu.events` still there (closed after the upgrade, or a pending re-copy) */
  | 'recopy'
  /** DB v5, nothing to copy, but the chrome.storage clean-up / settings / marker didn't finish */
  | 'finish'
  | 'none';

/** What the migration does on this start. Safe to call on every start: done → 'none'. */
export function migrationAction(o: { dbVersion: number; legacyPresent: boolean; marker: MigrationMarker | null }): MigrationAction {
  if (o.dbVersion < EVENTS_DB_VERSION) return 'upgrade';
  if (o.legacyPresent) return 'recopy';
  if (o.marker?.state !== 'done') return 'finish';
  return 'none';
}

export function nextMarker(
  prev: MigrationMarker | null,
  outcome: { ok: true; skippedInvalid: number } | { ok: false; error: string },
  now: number,
): MigrationMarker {
  const attempts = (prev?.attempts ?? 0) + 1;
  return outcome.ok
    ? { version: 4, state: 'done', attempts, lastError: null, skippedInvalid: outcome.skippedInvalid, at: now }
    : { version: 4, state: 'pending', attempts, lastError: outcome.error.slice(0, 300), skippedInvalid: prev?.skippedInvalid ?? 0, at: now };
}

// ---- pruning -------------------------------------------------------------------

/**
 * How many of the oldest replies to delete, in batches. Replies are kept for `retentionDays`
 * and at most `max`; both cut from the oldest end, so one count covers both.
 */
export function pruneBatches(o: { count: number; expired: number; max: number; batch: number }): number[] {
  const total = Math.min(o.count, Math.max(o.expired, o.count - o.max, 0));
  const out: number[] = [];
  for (let left = total; left > 0; left -= o.batch) out.push(Math.min(o.batch, left));
  return out;
}

// ---- debug ---------------------------------------------------------------------

/** Settings → Show debug info: the migration and where the tracked replies are. */
export function storageDebugLines(marker: MigrationMarker | null, info: EventsInfo | null): string[] {
  const migration = marker
    ? [
        `Migration: ${marker.state}`,
        `attempts ${marker.attempts}`,
        ...(marker.lastError ? [`last error ${marker.lastError}`] : []),
        ...(marker.skippedInvalid ? [`${marker.skippedInvalid} invalid skipped`] : []),
      ].join(' · ')
    : 'Migration: not run yet';
  const events = !info
    ? 'Events: unknown'
    : info.where === 'indexeddb'
      ? `Events: ${info.count} in IndexedDB`
      : `Events: ${info.count} in chrome.storage (migration pending)`;
  return [migration, events];
}
