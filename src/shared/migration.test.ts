import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, SETTINGS_VERSION } from './constants';
import { copyVerdict, migrationAction, nextMarker, planEventCopy, pruneBatches, storageDebugLines } from './migration';
import { normalizeSettings, updateSettings } from './storage';
import type { MigrationMarker, UsageEvent } from './types';

/** Settings exactly as v1.2 (v3) stored them: all 26 keys, after any change in Settings. */
const v3 = {
  settingsVersion: 3,
  theme: 'dark',
  pillMode: 'near',
  nearLimitPct: 70,
  showSidebarItem: false,
  trackingEnabled: true,
  showBadge: false,
  notifyLimits: false,
  notifyReset: true,
  showChatHint: true,
  features: {
    contextMeter: false,
    compression: false,
    chatIndex: true,
    autoTagging: false,
    tokenDetector: true,
    paceIndicator: true,
    focusMode: false,
    replyForecast: false,
  },
  focusAutoHideMs: 5000,
  focusAlwaysShow: false,
  showCategories: true,
  showOrganize: true,
  composerLine: false,
  composerLineStyle: 'text',
  composerLineItems: { session: true, context: true, repliesLeft: false, weekly: false },
  showDebug: true,
};

const CURRENT_KEYS = [
  'settingsVersion',
  'showBadge',
  'showSidebarItem',
  'composerLine',
  'nearLimitPct',
  'theme',
  'features',
  'notifyLimits',
  'notifyReset',
  'trackingEnabled',
  'showDebug',
  'showDailyAllowance',
  'notifyFreeResetExpiry',
  'notifyMondayRecap',
  'continueTailMessages',
  'showPanelTips',
  'hiddenTips',
].sort();

describe('settings migration', () => {
  it('v3 → v4: keeps every kept choice, drops every removed key', () => {
    const s = normalizeSettings(v3);
    expect(Object.keys(s).sort()).toEqual(CURRENT_KEYS);
    expect(s).toMatchObject({
      settingsVersion: SETTINGS_VERSION,
      theme: 'dark',
      nearLimitPct: 70,
      showSidebarItem: false,
      trackingEnabled: true,
      showBadge: false,
      notifyLimits: false,
      notifyReset: true,
      showDebug: true,
    });
    expect(s.features).toEqual({ contextMeter: false, paceIndicator: true, replyCost: false });
    expect(SETTINGS_VERSION).toBe(5);
  });

  it('v3 → v4: pillMode, composerLineStyle and composerLineItems are dropped (the pill is automatic, the line fixed)', () => {
    const s = normalizeSettings({ ...v3, pillMode: 'always', composerLine: true, composerLineStyle: 'bar', composerLineItems: { ...v3.composerLineItems, weekly: true } });
    for (const k of ['pillMode', 'composerLineStyle', 'composerLineItems']) expect(k in s).toBe(false);
    expect(Object.keys(s).sort()).toEqual(CURRENT_KEYS);
  });

  it('a v4 store still holding the old composer-line keys: dropped, the line as stored', () => {
    const s = normalizeSettings({ ...DEFAULT_SETTINGS, composerLine: false, composerLineStyle: 'bar', composerLineItems: { weekly: true } });
    expect(Object.keys(s).sort()).toEqual(CURRENT_KEYS);
    expect(s.composerLine).toBe(false);
  });

  it('v3 → v4: features.replyCost takes features.replyForecast', () => {
    expect(normalizeSettings({ ...v3, features: { ...v3.features, replyForecast: true } }).features.replyCost).toBe(true);
    expect(normalizeSettings({ ...v3, features: { ...v3.features, replyForecast: false } }).features.replyCost).toBe(false);
    // no flag stored → v4 default (on)
    expect(normalizeSettings({ ...v3, features: {} }).features.replyCost).toBe(true);
  });

  describe('composerLine', () => {
    it('v3 on (the user turned it on): stays on', () => {
      expect(normalizeSettings({ ...v3, composerLine: true }).composerLine).toBe(true);
    });
    it('v3 off with untouched options (the v3 default): on', () => {
      expect(normalizeSettings(v3).composerLine).toBe(true);
    });
    it('v3 off with a changed style: stays off (the user had it on, then turned it off)', () => {
      expect(normalizeSettings({ ...v3, composerLineStyle: 'bar' }).composerLine).toBe(false);
    });
    it('v3 off with a changed item: stays off', () => {
      expect(normalizeSettings({ ...v3, composerLineItems: { ...v3.composerLineItems, context: false } }).composerLine).toBe(false);
      expect(normalizeSettings({ ...v3, composerLineItems: { ...v3.composerLineItems, repliesLeft: true } }).composerLine).toBe(false);
    });
    it('compares against the defaults after merging: missing item keys are not a change', () => {
      expect(normalizeSettings({ ...v3, composerLineItems: { session: true } }).composerLine).toBe(true);
      expect(normalizeSettings({ ...v3, composerLineItems: undefined, composerLineStyle: undefined }).composerLine).toBe(true);
    });
    it('v1 and v2 (no composer line yet): on', () => {
      expect(normalizeSettings({ showWidget: true, theme: 'light' }).composerLine).toBe(true);
      expect(normalizeSettings({ settingsVersion: 2, showPill: false }).composerLine).toBe(true);
    });
    it('v4: as stored, off included', () => {
      const off = normalizeSettings({ ...DEFAULT_SETTINGS, composerLine: false });
      expect(off.composerLine).toBe(false);
      expect(normalizeSettings(off).composerLine).toBe(false);
    });
  });

  it('v1 → v4 and v2 → v4: removed keys dropped, kept ones carried', () => {
    const v1 = normalizeSettings({ theme: 'dark', showWidget: true, showBadge: false, focusAutoHideMs: 3000, features: { focusMode: false, compression: false } });
    expect(Object.keys(v1).sort()).toEqual(CURRENT_KEYS);
    expect(v1).toMatchObject({ theme: 'dark', showBadge: false });
    expect(v1.features).toEqual({ contextMeter: true, paceIndicator: true, replyCost: true });
    const v2 = normalizeSettings({ settingsVersion: 2, showPill: true, showChatHint: false, notifyLimits: false });
    expect(Object.keys(v2).sort()).toEqual(CURRENT_KEYS);
    expect(v2).toMatchObject({ notifyLimits: false });
  });

  it('adds Round 3 defaults without replacing stored choices', () => {
    const prior = { settingsVersion: 4, composerLine: false, nearLimitPct: 85, notifyReset: false,
      features: { contextMeter: false, paceIndicator: false, replyCost: true } };
    expect(normalizeSettings(prior)).toMatchObject({
      ...prior, settingsVersion: 5, showDailyAllowance: true, notifyFreeResetExpiry: true,
      notifyMondayRecap: true, continueTailMessages: 2, showPanelTips: true, hiddenTips: [],
    });
  });

  it('keeps explicitly disabled Round 3 settings and zero full messages', () => {
    const input = { showDailyAllowance: false, notifyFreeResetExpiry: false, notifyMondayRecap: false,
      continueTailMessages: 0, showPanelTips: false, hiddenTips: ['edit-message'] };
    expect(normalizeSettings(input)).toMatchObject(input);
    expect(normalizeSettings({ continueTailMessages: 3, hiddenTips: ['edit-message', 'edit-message', null, 'unknown'] }))
      .toMatchObject({ continueTailMessages: 2, hiddenTips: ['edit-message'] });
  });

  it('preserves both edits when two settings writes overlap', async () => {
    let saved = normalizeSettings({ settingsVersion: 4, showBadge: false });
    vi.stubGlobal('chrome', { storage: { local: {
      get: async () => ({ 'cu.settings': saved }),
      set: async (patch: { 'cu.settings': typeof saved }) => { saved = patch['cu.settings']; },
    } } });
    try {
      await Promise.all([
        updateSettings({ showDailyAllowance: false }),
        updateSettings(current => ({ features: { ...current.features, paceIndicator: false } })),
      ]);
      expect(saved).toMatchObject({ showDailyAllowance: false, showBadge: false, features: { paceIndicator: false } });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('is idempotent from every version', () => {
    for (const old of [undefined, { showWidget: false }, { settingsVersion: 2, showPill: true }, v3, { ...v3, composerLineStyle: 'bar' }]) {
      const once = normalizeSettings(old);
      expect(normalizeSettings(once)).toEqual(once);
    }
  });
});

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
  ...extra,
});

describe('events copy decisions', () => {
  it('plans one record per id, in time order, and counts records without a numeric ts', () => {
    const plan = planEventCopy([ev('b', 20), ev('a', 10), ev('a', 10), { id: 'x' }, { id: 'y', ts: 'soon' }, null, { ts: 30 }]);
    expect(plan.records.map((e) => e.id)).toEqual(['a', 'b', 'legacy-u-6']);
    expect(plan.expected).toBe(3);
    expect(plan.skippedInvalid).toBe(3);
    // the same source always plans the same ids (a re-run maps to the same records)
    expect(planEventCopy([{ ts: 30 }]).records[0].id).toBe(planEventCopy([{ ts: 30 }]).records[0].id);
  });

  it('plans nothing from a missing or broken cu.events', () => {
    expect(planEventCopy(undefined)).toEqual({ records: [], expected: 0, skippedInvalid: 0 });
    expect(planEventCopy({ not: 'an array' }).expected).toBe(0);
  });

  it('accepts the copy only when every record is there', () => {
    expect(copyVerdict(3, 3)).toBe('ok');
    expect(copyVerdict(3, 2)).toBe('mismatch');
    expect(copyVerdict(0, 0)).toBe('ok');
  });

  it('chooses upgrade, re-copy, finish or nothing on each start', () => {
    const done: MigrationMarker = { version: 4, state: 'done', attempts: 1, lastError: null, skippedInvalid: 0, at: 1 };
    const pending: MigrationMarker = { ...done, state: 'pending', lastError: 'copy check failed' };
    expect(migrationAction({ dbVersion: 4, legacyPresent: true, marker: null })).toBe('upgrade');
    expect(migrationAction({ dbVersion: 1, legacyPresent: false, marker: null })).toBe('upgrade'); // fresh install
    expect(migrationAction({ dbVersion: 4, legacyPresent: true, marker: pending })).toBe('upgrade'); // retry
    expect(migrationAction({ dbVersion: 5, legacyPresent: true, marker: null })).toBe('recopy'); // closed after the upgrade
    expect(migrationAction({ dbVersion: 5, legacyPresent: true, marker: pending })).toBe('recopy');
    expect(migrationAction({ dbVersion: 5, legacyPresent: false, marker: null })).toBe('finish');
    expect(migrationAction({ dbVersion: 5, legacyPresent: false, marker: done })).toBe('none');
  });

  it('marks success, then a failure as pending with attempts and the error; a retry can succeed', () => {
    const failed = nextMarker(null, { ok: false, error: 'copy check failed: 2 of 3' }, 100);
    expect(failed).toMatchObject({ state: 'pending', attempts: 1, lastError: 'copy check failed: 2 of 3', at: 100 });
    const failedAgain = nextMarker(failed, { ok: false, error: 'again' }, 200);
    expect(failedAgain).toMatchObject({ state: 'pending', attempts: 2, lastError: 'again' });
    const ok = nextMarker(failedAgain, { ok: true, skippedInvalid: 1 }, 300);
    expect(ok).toEqual({ version: 4, state: 'done', attempts: 3, lastError: null, skippedInvalid: 1, at: 300 });
  });

  it('prunes the oldest replies in batches: whichever of age and count cuts more', () => {
    expect(pruneBatches({ count: 100, expired: 0, max: 200, batch: 500 })).toEqual([]);
    expect(pruneBatches({ count: 1_200, expired: 1_200, max: 25_000, batch: 500 })).toEqual([500, 500, 200]);
    expect(pruneBatches({ count: 26_001, expired: 10, max: 25_000, batch: 500 })).toEqual([500, 500, 1]);
    expect(pruneBatches({ count: 25_000, expired: 0, max: 25_000, batch: 500 })).toEqual([]);
  });

  it('debug lines name the state, attempts, last error and where the replies are', () => {
    const pending: MigrationMarker = { version: 4, state: 'pending', attempts: 2, lastError: 'copy check failed', skippedInvalid: 0, at: 1 };
    expect(storageDebugLines(pending, { rev: 1, count: 12, where: 'storage' })).toEqual([
      'Migration: pending · attempts 2 · last error copy check failed',
      'Events: 12 in chrome.storage (migration pending)',
    ]);
    expect(storageDebugLines({ ...pending, state: 'done', attempts: 1, lastError: null }, { rev: 2, count: 1_234, where: 'indexeddb' })).toEqual([
      'Migration: done · attempts 1',
      'Events: 1234 in IndexedDB',
    ]);
  });
});
