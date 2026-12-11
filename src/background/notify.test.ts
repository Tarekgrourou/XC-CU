import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, KEYS } from '../shared/constants';
import type { LimitsSnapshot } from '../shared/types';
import { checkMondayRecap, checkResets, checkThresholds, registerNotificationClicks, setResetReminder } from './notify';

vi.mock('./eventStore', () => ({ queryEvents: vi.fn(async () => []) }));

const now = new Date(2026, 11, 11, 16, 28).getTime();
const back = now + 60 * 60_000;
const limits: LimitsSnapshot = {
  session: { utilization: 100, resetsAt: back }, weekly: null, modelWeekly: [], fetchedAt: now, source: 'api',
};
const request = { key: 'session', resetsAt: back, enabled: true };
let stored: Record<string, unknown>;
let shown: Array<{ id: string; title: string }>;
let click: (id: string) => Promise<void>;
const focus = vi.fn();
const update = vi.fn();
const openTab = vi.fn(async () => ({}));
const tabMessage = vi.fn(async () => undefined);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  stored = { [KEYS.limits]: limits, [KEYS.settings]: { ...DEFAULT_SETTINGS, notifyLimits: false, notifyReset: false } };
  shown = [];
  vi.clearAllMocks();
  vi.stubGlobal('chrome', {
    storage: { local: {
      get: async (key: string | string[]) => Object.fromEntries((Array.isArray(key) ? key : [key]).map(k => [k, structuredClone(stored[k])])),
      set: async (patch: Record<string, unknown>) => Object.assign(stored, structuredClone(patch)),
    } },
    runtime: { getURL: (url: string) => url },
    notifications: {
      getPermissionLevel: (cb: (permission: string) => void) => cb('granted'),
      create: (id: string, options: { title: string }, cb: () => void) => { shown.push({ id, title: options.title }); cb(); },
      clear: vi.fn(),
      onClicked: { addListener: (fn: typeof click) => { click = fn; } },
    },
    tabs: { create: openTab, query: () => [{ id: 7, active: true }, { id: 11, windowId: 8 }], update, sendMessage: tabMessage },
    windows: { update: focus },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('sends a requested reset once, independently of automatic alerts, and opens the panel in the originating tab', async () => {
  expect(await setResetReminder(request, 11)).toBe(true);
  await checkResets(limits, back - 1);
  expect(shown).toHaveLength(0);
  vi.setSystemTime(back);
  await checkResets(limits, back);
  await checkResets(limits, back + 1000);
  expect(shown).toHaveLength(1);
  expect(shown[0].title).toBe('Session is back');
  expect(stored[KEYS.resetReminders]).toEqual({});
  registerNotificationClicks();
  await click(shown[0].id);
  expect(update).toHaveBeenCalledWith(11, { active: true });
  expect(focus).toHaveBeenCalledWith(8, { focused: true });
  expect(tabMessage).toHaveBeenCalledWith(11, { type: 'cu/show-panel' });
});

it('updates a requested time when the same active reset shifts and deduplicates the automatic notice', async () => {
  stored[KEYS.settings] = { ...DEFAULT_SETTINGS, notifyLimits: false };
  expect(await setResetReminder(request)).toBe(true);
  const later = back + 60_000;
  const shifted = { ...limits, session: { utilization: 100, resetsAt: later } };
  await checkThresholds(shifted, now);
  await checkResets(shifted, back);
  expect(shown).toHaveLength(0);
  await checkResets(shifted, later);
  await checkResets(shifted, later + 1);
  expect(shown.map(item => item.title)).toEqual(['Session is back']);
});

it('rejects unknown reset times and honors cancellation', async () => {
  expect(await setResetReminder({ ...request, resetsAt: back + 5 * 3_600_000 })).toBe(false);
  await setResetReminder(request);
  await setResetReminder({ ...request, enabled: false });
  await checkResets(limits, back);
  expect(shown).toHaveLength(0);
});

it('fires expiry once on the day before and respects the preference', async () => {
  const withOffer = { ...limits, usageExtras: { freeReset: { count: 1, expiresAt: now + 12 * 3_600_000 }, credits: null } };
  stored[KEYS.settings] = { ...DEFAULT_SETTINGS, notifyReset: false, notifyFreeResetExpiry: false };
  await checkResets(withOffer, now);
  expect(shown).toHaveLength(0);
  stored[KEYS.settings] = { ...DEFAULT_SETTINGS, notifyReset: false, notifyLimits: false };
  await checkResets(withOffer, now);
  await checkThresholds(withOffer, now + 1000);
  expect(shown.map(item => item.title)).toEqual(['Your free reset expires tomorrow']);
});

it('publishes the recap once on the first eligible check and opens History on click', async () => {
  const monday = new Date(2026, 11, 14, 9).getTime();
  stored[KEYS.limitHistory] = [{ ts: now, session: null, weekly: 100 }];
  await checkMondayRecap(monday - 1);
  expect(shown).toHaveLength(0);
  await checkMondayRecap(monday);
  await checkMondayRecap(monday + 60_000);
  expect(shown.map(item => item.title)).toEqual(['Your week with Claude']);
  registerNotificationClicks();
  await click(shown[0].id);
  expect(openTab).toHaveBeenCalledWith({ url: 'popup/index.html#history' });
});

it('skips disabled, dismissed and empty weeks and supports a Tuesday catch-up', async () => {
  const tuesday = new Date(2026, 11, 15, 11).getTime();
  stored[KEYS.limitHistory] = [{ ts: now, session: null, weekly: 80 }];
  stored[KEYS.settings] = { ...DEFAULT_SETTINGS, notifyMondayRecap: false };
  await checkMondayRecap(tuesday);
  stored[KEYS.settings] = DEFAULT_SETTINGS;
  stored[KEYS.recapDismissed] = '2026-12-14';
  await checkMondayRecap(tuesday);
  delete stored[KEYS.recapDismissed];
  delete stored[KEYS.limitHistory];
  await checkMondayRecap(tuesday);
  expect(shown).toHaveLength(0);
  stored[KEYS.limitHistory] = [{ ts: now, session: null, weekly: 80 }];
  await checkMondayRecap(tuesday);
  expect(shown).toHaveLength(1);
});
