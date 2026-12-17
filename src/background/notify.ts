/* Desktop notifications for limit thresholds and resets.
 *
 * Each limit (session, weekly, each model weekly limit) fires at most once per threshold per
 * window instance, at the near-limit threshold, 95% and 100% (limits-state notifyThresholds).
 * Reset notices: the window peaked at or above the near-limit threshold and reset < 15 min ago.
 * A window instance A window instance is identified by its reset time; Claude's reset
 * timestamps can wobble slightly between reads, so two reset times within
 * 30 minutes of each other count as the same window. */

import { KEYS } from '../shared/constants';
import { CLAUDE_NEW_CHAT, CLAUDE_TABS } from '../claude/urls';
import { matchesReset, type ResetReminders } from '../shared/lockout';
import type { TabMessage } from '../shared/messaging';
import { freeResetExpiryDue } from '../shared/usage-extras';
import { formatDay, formatResetIn } from '../shared/format';
import { alertPctText, computeLimitsState, formatClock, notifyThresholds } from '../shared/limits-state';
import { STRINGS } from '../shared/brand';
import { mondayRecap, recapWindow } from '../shared/monday-recap';
import { getSettings } from '../shared/storage';
import type { NotificationResult } from '../shared/diagnostics';
import type { LimitWindow, LimitsSnapshot } from '../shared/types';
import { queryEvents } from './eventStore';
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

const windowLength = (name: WindowName) => (name === 'session' ? 5 * 3_600_000 : 7 * 86_400_000);
/** Label used in notification text; model limits carry their label in `labels`. */
const labels = new Map<WindowName, string>([
  ['session', 'session (5h)'],
  ['weekly', 'weekly'],
]);
const labelOf = (name: WindowName) => labels.get(name) ?? `${name.replace(/^model:/, '')} weekly`;

function sameWindow(prev: Fired | undefined, resetsAt: number | null, name: WindowName, now: number): boolean {
  if (!prev) return false;
  if (resetsAt !== null && prev.resetsAt !== null) return matchesReset(resetsAt, prev.resetsAt);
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

async function readReminders() {
  const raw = await chrome.storage.local.get(KEYS.resetReminders);
  return (raw[KEYS.resetReminders] ?? {}) as ResetReminders;
}

export async function setResetReminder(request: { key: string; resetsAt: number; enabled: boolean }, tabId?: number) {
  const reminders = await readReminders();
  const prior = reminders[request.key];
  if (!request.enabled) {
    if (prior && matchesReset(prior.resetsAt, request.resetsAt)) delete reminders[request.key];
  } else {
    const raw = await chrome.storage.local.get(KEYS.limits);
    const settings = await getSettings();
    const now = Date.now();
    const state = computeLimitsState({ limits: raw[KEYS.limits] ?? null, now, nearLimitPct: settings.nearLimitPct });
    const limit = state.limits.find(l => l.key === request.key && l.level === 'reached');
    if (!limit || limit.resetsAt === null || !matchesReset(limit.resetsAt, request.resetsAt)) return false;
    reminders[limit.key] = { key: limit.key, name: limit.name, resetsAt: limit.resetsAt, tabId };
  }
  await chrome.storage.local.set({ [KEYS.resetReminders]: reminders });
  return true;
}

/** A requested reminder and the automatic reset notice share the same per-window marker. */
async function announceResets(notified: NotifiedState, enabled: boolean, nearLimitPct: number, now: number, limits: LimitsSnapshot | null) {
  const reminders = await readReminders();
  let remindersChanged = false;
  let changed = false;
  const names = new Set([
    ...Object.keys(notified).filter(key => key.endsWith(':peak')).map(key => key.slice(0, -':peak'.length)),
    ...Object.keys(reminders),
  ]);
  const windows = computeLimitsState({ limits, now, nearLimitPct }).limits;
  for (const name of names) {
    const request = reminders[name];
    const live = windows.find(limit => limit.key === name && limit.level === 'reached');
    if (request && live?.resetsAt != null && matchesReset(request.resetsAt, live.resetsAt) && live.resetsAt !== request.resetsAt) {
      request.resetsAt = live.resetsAt;
      remindersChanged = true;
    }

    const manual = request && request.resetsAt <= now ? request : null;
    const peak = notified[`${name}:peak`];
    const automatic = peak?.resetsAt != null && peak.resetsAt <= now ? peak : null;
    const resetAt = manual?.resetsAt ?? automatic?.resetsAt;
    if (resetAt == null || (request && !manual && matchesReset(request.resetsAt, resetAt))) continue;

    if (!sameWindow(notified[`${name}:reset`], resetAt, name, now)) {
      notified[`${name}:reset`] = { resetsAt: resetAt, firedAt: now };
      changed = true;
      if (manual || (enabled && (automatic?.peak ?? 0) >= nearLimitPct && now - resetAt < 15 * 60_000)) {
        const label = manual?.name ?? (name === 'session' ? 'Session' : name === 'weekly' ? 'Weekly limit' : labelOf(name));
        const target = manual?.tabId !== undefined ? `:tab-${manual.tabId}` : '';
        void show(`${name}-reset${target}`, `${label} is back`,
          `Your ${name === 'session' ? '5-hour limit' : 'weekly limit'} reset at ${formatClock(resetAt, now)}.`);
      }
    }
    if (manual) {
      delete reminders[name];
      remindersChanged = true;
    }
  }
  if (remindersChanged) await chrome.storage.local.set({ [KEYS.resetReminders]: reminders });
  return changed;
}

async function announceFreeResetExpiry(limits: LimitsSnapshot | null, now: number, notified: NotifiedState) {
  const at = freeResetExpiryDue(limits?.usageExtras, now, notified['free-reset-expiry']?.resetsAt ?? null);
  if (at === null) return;
  notified['free-reset-expiry'] = { resetsAt: at, firedAt: now };
  await chrome.storage.local.set({ [KEYS.notified]: prune(notified, now) });
  void show('free-reset-expiry', 'Your free reset expires tomorrow',
    `Use it in Settings → Usage before ${formatDay(at)}, ${formatClock(at, at)}.`);
}

/** Called whenever fresh limits arrive. */
export async function checkThresholds(limits: LimitsSnapshot, now = Date.now()) {
  const settings = await getSettings();
  const notified = await readNotified();
  let changed = await announceResets(notified, settings.notifyReset, settings.nearLimitPct, now, limits);
  const resolved = computeLimitsState({ limits, now, nearLimitPct: settings.nearLimitPct });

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
      const limit = resolved.limits.find(item => item.key === name);
      const label = limit?.name ?? labelOf(name);
      const title = limit?.level === 'reached' ? `${label} out`
        : limit?.level === 'crit' ? `${label} almost out`
        : limit?.text.runOut && settings.features.paceIndicator ? `${label} is running fast` : `${label} at ${pct}%`;
      const timing = limit?.text.runOut && limit.level === 'warn' && settings.features.paceIndicator
        ? `At this pace you ${limit.text.runOut.replace(/^Runs/, 'run')}.`
        : win.resetsAt ? `${formatResetIn(win.resetsAt, now)}.` : 'Check the usage panel for details.';
      void show(`${name}-${top}`, title, `${pct}% used. ${timing}`);
    }
  }

  if (changed) await chrome.storage.local.set({ [KEYS.notified]: prune(notified, now) });
  if (settings.notifyFreeResetExpiry) await announceFreeResetExpiry(limits, now, notified);
}

/** Called every minute: announce resets of windows that had run high. */
export async function checkResets(limits: LimitsSnapshot | null, now = Date.now()) {
  const settings = await getSettings();
  const notified = await readNotified();
  if (await announceResets(notified, settings.notifyReset, settings.nearLimitPct, now, limits)) {
    await chrome.storage.local.set({ [KEYS.notified]: prune(notified, now) });
  }
  if (settings.notifyFreeResetExpiry) await announceFreeResetExpiry(limits, now, notified);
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

export async function checkMondayRecap(now = Date.now()) {
  const week = recapWindow(now);
  if (!week?.due) return;
  const settings = await getSettings();
  if (!settings.notifyMondayRecap) return;
  const raw = await chrome.storage.local.get([KEYS.recapNotified, KEYS.limitHistory, KEYS.recapDismissed]);
  if (raw[KEYS.recapNotified] === week.key || raw[KEYS.recapDismissed] === week.key) return;
  const events = await queryEvents({ since: week.start });
  const recap = mondayRecap(events, raw[KEYS.limitHistory] ?? [], week);
  if (!recap) return;
  await chrome.storage.local.set({ [KEYS.recapNotified]: week.key });
  await show('monday-recap', 'Your week with Claude', recap.notification);
}

/** Clicking a notification brings the relevant claude.ai tab and its panel to the front. */
export function registerNotificationClicks() {
  const showPanel = (tabId: number) => {
    const message: TabMessage = { type: 'cu/show-panel' };
    return chrome.tabs.sendMessage(tabId, message).catch(() => undefined);
  };
  chrome.notifications.onClicked.addListener(async id => {
    if (!id.startsWith('cu:')) return;
    void chrome.notifications.clear(id);
    if (id.startsWith('cu:monday-recap:')) {
      await chrome.tabs.create({ url: chrome.runtime.getURL('popup/index.html') + '#history' });
      return;
    }
    const target = /:tab-(\d+):\d+$/.exec(id)?.[1];
    const tabs = await chrome.tabs.query({ url: CLAUDE_TABS });
    const tab = tabs.find(t => String(t.id) === target) ?? tabs.find(t => t.active) ?? tabs[0];
    if (tab?.id !== undefined) {
      await chrome.tabs.update(tab.id, { active: true });
      if (tab.windowId !== undefined) await chrome.windows.update(tab.windowId, { focused: true });
      await showPanel(tab.id);
    } else {
      const created = await chrome.tabs.create({ url: CLAUDE_NEW_CHAT });
      const open = (tabId: number, change: chrome.tabs.TabChangeInfo) => {
        if (tabId !== created.id || change.status !== 'complete') return;
        chrome.tabs.onUpdated.removeListener(open);
        void showPanel(tabId);
      };
      chrome.tabs.onUpdated.addListener(open);
    }
  });
}
