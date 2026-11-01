/* Desktop notifications for limit thresholds and resets.
 *
 * Each window (session, weekly) fires at most once per threshold per window
 * instance. A window instance is identified by its reset time; Claude's reset
 * timestamps can wobble slightly between reads, so two reset times within
 * 30 minutes of each other count as the same window. */

import { KEYS, NOTIFY_RESET_FROM, NOTIFY_THRESHOLDS } from '../shared/constants';
import { formatResetIn } from '../shared/format';
import { STRINGS } from '../shared/brand';
import { getSettings } from '../shared/storage';
import type { NotificationResult } from '../shared/diagnostics';
import type { LimitWindow, LimitsSnapshot } from '../shared/types';
import { recordNotification } from './diagnostics';

type WindowName = 'session' | 'weekly';

interface Fired {
  resetsAt: number | null;
  firedAt: number;
  /** highest utilization seen in this window instance (for reset notices) */
  peak?: number;
}
type NotifiedState = Record<string, Fired>;

const SAME_WINDOW_MS = 30 * 60_000;
const WINDOW_LENGTH: Record<WindowName, number> = { session: 5 * 3_600_000, weekly: 7 * 86_400_000 };
const LABEL: Record<WindowName, string> = { session: 'session (5h)', weekly: 'weekly' };

function sameWindow(prev: Fired | undefined, resetsAt: number | null, name: WindowName, now: number): boolean {
  if (!prev) return false;
  if (resetsAt !== null && prev.resetsAt !== null) return Math.abs(resetsAt - prev.resetsAt) < SAME_WINDOW_MS;
  return now - prev.firedAt < WINDOW_LENGTH[name];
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
  now: number,
): boolean {
  const peak = notified[`${name}:peak`];
  if (!peak || peak.resetsAt === null || peak.resetsAt > now) return false;
  if (sameWindow(notified[`${name}:reset`], peak.resetsAt, name, now)) return false;
  notified[`${name}:reset`] = { resetsAt: peak.resetsAt, firedAt: now };
  // Don't announce resets that happened long ago (e.g. the browser was closed).
  if (enabled && (peak.peak ?? 0) >= NOTIFY_RESET_FROM && now - peak.resetsAt < 15 * 60_000) {
    void show(
      `${name}-reset`,
      `Your Claude ${LABEL[name]} limit has reset`,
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

  const windows: Array<[WindowName, LimitWindow | null]> = [
    ['session', limits.session],
    ['weekly', limits.weekly],
  ];

  for (const [name, win] of windows) {
    if (!win || (win.resetsAt !== null && win.resetsAt <= now)) continue;

    // A new window may arrive before the minute tick noticed the old one ended.
    if (announceReset(name, notified, settings.notifyReset, now)) changed = true;

    // Track the window's peak so a later reset notice knows whether it matters.
    const peakKey = `${name}:peak`;
    const peak = notified[peakKey];
    if (!sameWindow(peak, win.resetsAt, name, now) || (peak.peak ?? 0) < win.utilization) {
      const base = sameWindow(peak, win.resetsAt, name, now) ? peak.peak ?? 0 : 0;
      notified[peakKey] = { resetsAt: win.resetsAt, firedAt: now, peak: Math.max(base, win.utilization) };
      changed = true;
    }

    // Fire only the highest threshold crossed, but mark all lower ones as done.
    const crossed = NOTIFY_THRESHOLDS.filter(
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
        pct >= 100 ? `Claude ${LABEL[name]} limit reached` : `${pct}% of your Claude ${LABEL[name]} limit used`,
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

  for (const name of ['session', 'weekly'] as const) {
    if (announceReset(name, notified, settings.notifyReset, now)) changed = true;
  }

  if (changed) await chrome.storage.local.set({ [KEYS.notified]: prune(notified, now) });
}

function prune(state: NotifiedState, now: number): NotifiedState {
  return Object.fromEntries(Object.entries(state).filter(([, v]) => now - v.firedAt < 14 * 86_400_000));
}

export function testNotification(): Promise<NotificationResult> {
  return show('test', STRINGS.testNotificationTitle, "You'll be notified at 80% and 95% of your limits, and when they reset.");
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
