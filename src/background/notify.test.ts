import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, KEYS } from '../shared/constants';
import type { LimitsSnapshot } from '../shared/types';
import { checkResets, checkThresholds, registerNotificationClicks, setResetReminder } from './notify';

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
const tabMessage = vi.fn(async () => undefined);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  stored = { [KEYS.limits]: limits, [KEYS.settings]: { ...DEFAULT_SETTINGS, notifyLimits: false, notifyReset: false } };
  shown = [];
  vi.clearAllMocks();
  vi.stubGlobal('chrome', {
    storage: { local: {
      get: async (key: string) => ({ [key]: structuredClone(stored[key]) }),
      set: async (patch: Record<string, unknown>) => Object.assign(stored, structuredClone(patch)),
    } },
    runtime: { getURL: (url: string) => url },
    notifications: {
      getPermissionLevel: (cb: (permission: string) => void) => cb('granted'),
      create: (id: string, options: { title: string }, cb: () => void) => { shown.push({ id, title: options.title }); cb(); },
      clear: vi.fn(),
      onClicked: { addListener: (fn: typeof click) => { click = fn; } },
    },
    tabs: { query: () => [{ id: 7, active: true }, { id: 11, windowId: 8 }], update, sendMessage: tabMessage },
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
