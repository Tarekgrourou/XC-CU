/* Desktop notifications for limit thresholds and resets.
 *
 * Each limit (session, weekly, each model weekly limit) fires at most once per threshold per
 * window instance, at the near-limit threshold, 95% and 100% (limits-state notifyThresholds).
 * Reset notices: the window peaked at or above the near-limit threshold and reset < 15 min ago.
 * A window instance A window instance is identified by its reset time; Claude's reset
 * timestamps can wobble slightly between reads, so two reset times within
 * 30 minutes of each other count as the same window. */

import { KEYS } from '../shared/constants';
import { formatResetIn } from '../shared/format';
import { alertPctText, notifyThresholds } from '../shared/limits-state';
import { STRINGS } from '../shared/brand';
import { getSettings } from '../shared/storage';
import type { NotificationResult } from '../shared/diagnostics';
import type { LimitWindow, LimitsSnapshot } from '../shared/types';
import { recordNotification } from './diagnostics';

/** 'session' | 'weekly' | 'model:{key}' */
type WindowName = string;

interface Fired {
  resetsAt: number | null;
  firedAt: number;
  /** highest utilization seen in this window instance (for reset notices) */
  peak?: number;
}
type NotifiedState = Record<string, Fired>;

const SAME_WINDOW_MS = 30 * 60_000;
const windowLength = (name: WindowName) => (name === 'session' ? 5 * 3_600_000 : 7 * 86_400_000);
/** Label used in notification text; model limits carry their label in `labels`. */
const labels = new Map<WindowName, string>([
  ['session', 'session (5h)'],
  ['weekly', 'weekly'],
]);
const labelOf = (name: WindowName) => labels.get(name) ?? `${name.replace(/^model:/, '')} weekly`;

function sameWindow(prev: Fired | undefined, resetsAt: number | null, name: WindowName, now: number): boolean {
  if (!prev) return false;
  if (resetsAt !== null && prev.resetsAt !== null) return Math.abs(resetsAt - prev.resetsAt) < SAME_WINDOW_MS;
  return now - prev.firedAt < windowLength(name);
}

async function readNotified(): Promise<NotifiedState> {
  return ((await chrome.storage.local.get(KEYS.notified))[KEYS.notified] as NotifiedState) ?? {};
}

/**
 * Shows a notification and records whether Chrome accepted it. Chrome reports failures only
 * through runtime.lastError; a notification it accepted can still be hidden by the OS
 * (e.g. Windows notifications off for Chrome, or Do not disturb).
 */
async function show(id: string, title: string, message: string): Promise<NotificationResult> {
  const permission = await new Promise<'granted' | 'denied'>((resolve) =>
    chrome.notifications.getPermissionLevel((level) => resolve(level as 'granted' | 'denied')),
  ).catch(() => undefined);
  const result = await new Promise<NotificationResult>((resolve) => {
    try {
      chrome.notifications.create(
        `cu:${id}:${Date.now()}`,
        { type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'), title, message, priority: 1 },
        () => {
          const err = chrome.runtime.lastError?.message;
          resolve({ at: Date.now(), kind: id, ok: !err && permission !== 'denied', permission, error: err });
        },
      );
    } catch (e) {
      resolve({ at: Date.now(), kind: id, ok: false, permission, error: e instanceof Error ? e.message : String(e) });
    }
  });
  await recordNotification(result);
  return result;
}

/** Announces the reset of a finished window instance if it ran high. Returns true if state changed. */
function announceReset(
  name: WindowName,
  notified: NotifiedState,
  enabled: boolean,
  nearLimitPct: number,
  now: number,
): boolean {
  const peak = notified[`${name}:peak`];
  if (!peak || peak.resetsAt === null || peak.resetsAt > now) return false;
  if (sameWindow(notified[`${name}:reset`], peak.resetsAt, name, now)) return false;
  notified[`${name}:reset`] = { resetsAt: peak.resetsAt, firedAt: now };
  // Don't announce resets that happened long ago (e.g. the browser was closed).
  if (enabled && (peak.peak ?? 0) >= nearLimitPct && now - peak.resetsAt < 15 * 60_000) {
    void show(
      `${name}-reset`,
      `Your Claude ${labelOf(name)} limit has reset`,
      name === 'session' ? "You're back to a full session." : "You're back to a full week.",
    );
  }
  return true;
}

/** Called whenever fresh limits arrive. */
export async function checkThresholds(limits: LimitsSnapshot, now = Date.now()) {
  const settings = await getSettings();
  const notified = await readNotified();
  let changed = false;

  const thresholds = notifyThresholds(settings.nearLimitPct);
  const windows: Array<[WindowName, LimitWindow | null]> = [
    ['session', limits.session],
    ['weekly', limits.weekly],
    ...limits.modelWeekly.map((m): [WindowName, LimitWindow] => {
      labels.set(`model:${m.key}`, `${m.label} weekly`);
      return [`model:${m.key}`, m];
    }),
  ];

  for (const [name, win] of windows) {
    if (!win || (win.resetsAt !== null && win.resetsAt <= now)) continue;

    // A new window may arrive before the minute tick noticed the old one ended.
    if (announceReset(name, notified, settings.notifyReset, settings.nearLimitPct, now)) changed = true;

    // Track the window's peak so a later reset notice knows whether it matters.
    const peakKey = `${name}:peak`;
    const peak = notified[peakKey];
    if (!sameWindow(peak, win.resetsAt, name, now) || (peak.peak ?? 0) < win.utilization) {
      const base = sameWindow(peak, win.resetsAt, name, now) ? peak.peak ?? 0 : 0;
      notified[peakKey] = { resetsAt: win.resetsAt, firedAt: now, peak: Math.max(base, win.utilization) };
      changed = true;
    }

    // Fire only the highest threshold crossed, but mark all lower ones as done.
    const crossed = thresholds.filter(
      (t) => win.utilization >= t && !sameWindow(notified[`${name}:${t}`], win.resetsAt, name, now),
    );
    if (crossed.length === 0) continue;
    for (const t of crossed) notified[`${name}:${t}`] = { resetsAt: win.resetsAt, firedAt: now };
    changed = true;

    if (settings.notifyLimits) {
      const top = crossed[crossed.length - 1];
      const pct = Math.round(win.utilization);
      void show(
        `${name}-${top}`,
        pct >= 100 ? `Claude ${labelOf(name)} limit reached` : `${pct}% of your Claude ${labelOf(name)} limit used`,
        win.resetsAt ? `${formatResetIn(win.resetsAt, now)}.` : 'Check the usage panel for details.',
      );
    }
  }

  if (changed) await chrome.storage.local.set({ [KEYS.notified]: prune(notified, now) });
}

/** Called every minute: announce resets of windows that had run high. */
export async function checkResets(limits: LimitsSnapshot | null, now = Date.now()) {
  if (!limits) return;
  const settings = await getSettings();
  const notified = await readNotified();
  let changed = false;

  // Every window that has a peak on record, model weekly limits included.
  const names = Object.keys(notified)
    .filter((k) => k.endsWith(':peak'))
    .map((k) => k.slice(0, -':peak'.length));
  for (const name of names) {
    if (announceReset(name, notified, settings.notifyReset, settings.nearLimitPct, now)) changed = true;
  }

  if (changed) await chrome.storage.local.set({ [KEYS.notified]: prune(notified, now) });
}

function prune(state: NotifiedState, now: number): NotifiedState {
  return Object.fromEntries(Object.entries(state).filter(([, v]) => now - v.firedAt < 14 * 86_400_000));
}

/** SPEC Copy: the text names the real threshold. */
export function testNotificationText(nearLimitPct: number): string {
  return `You'll be notified at ${alertPctText(nearLimitPct)} of your limits, and when they reset.`;
}

export async function testNotification(): Promise<NotificationResult> {
  const settings = await getSettings();
  return show('test', STRINGS.testNotificationTitle, testNotificationText(settings.nearLimitPct));
}

/** Clicking a notification brings claude.ai to the front. */
export function registerNotificationClicks() {
  chrome.notifications.onClicked.addListener(async (id) => {
    if (!id.startsWith('cu:')) return;
    chrome.notifications.clear(id);
    const [tab] = await chrome.tabs.query({ url: 'https://claude.ai/*' });
    if (tab?.id !== undefined) {
      await chrome.tabs.update(tab.id, { active: true });
      if (tab.windowId !== undefined) await chrome.windows.update(tab.windowId, { focused: true });
    } else {
      await chrome.tabs.create({ url: 'https://claude.ai/new' });
    }
  });
}
