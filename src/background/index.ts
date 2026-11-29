/* Service worker: the single writer for tracked data (so several claude.ai tabs
 * can't interleave read-modify-write cycles), plus the toolbar badge. */

import {
  BADGE_COLORS,
  DAY,
  KEYS,
  MAX_CONVERSATIONS,
  MAX_EVENTS,
  MAX_LIMIT_SAMPLES,
  RETENTION_DAYS,
} from '../shared/constants';
import { isOn } from '../features/registry';
import { usageLevel } from '../shared/display';
import { effectiveWindow, mergeLimits } from '../shared/limits';
import type { BackgroundMessage, RefreshResult, TabMessage } from '../shared/messaging';
import { conversationContextTokens, tokensFromChars } from '../shared/estimate';
import { familyOf } from '../shared/models';
import { clearUsageData, getSettings, normalizeHealth, normalizeSettings } from '../shared/storage';
import type {
  CompletionReport,
  ConversationMeta,
  LimitSample,
  LimitsFailure,
  LimitsSnapshot,
  SyncHealth,
  UsageEvent,
} from '../shared/types';
import { completeWithLimits, recordReply, resetCalibration } from './calibration';
import { recordSeenReply } from './diagnostics';
import { insertByTime, isDuplicate } from './events';
import { clearAll, getChat, getSnapshot, putSnapshot } from './chatDb';
import {
  analyzeChat,
  applyOrganizeChanges,
  editChat,
  markOpened,
  organizeUndoState,
  queryChats,
  sanitizeChanges,
  syncList,
  undoLastOrganize,
} from './chatIndex';
import { checkResets, checkThresholds, registerNotificationClicks, testNotification } from './notify';

// ---- serialized writes -------------------------------------------------------

let queue: Promise<unknown> = Promise.resolve();
function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

// ---- health ------------------------------------------------------------------

/** Heartbeat writes are throttled so a healthy tab doesn't write storage every minute. */
const HEARTBEAT_MS = 5 * 60_000;

async function patchHealth(update: (h: SyncHealth, now: number) => boolean) {
  const raw = await chrome.storage.local.get(KEYS.health);
  const health = normalizeHealth(raw[KEYS.health]);
  if (update(health, Date.now())) await chrome.storage.local.set({ [KEYS.health]: health });
}

const limitsOk = () =>
  patchHealth((h, now) => {
    if (h.limits.failures === 0 && h.limits.okAt !== null && now - h.limits.okAt < HEARTBEAT_MS) return false;
    h.limits = { okAt: now, failAt: h.limits.failAt, failures: 0, reason: null };
    return true;
  });

const limitsFailed = (reason: LimitsFailure, status?: number) =>
  patchHealth((h, now) => {
    h.limits = { ...h.limits, failAt: now, failures: h.limits.failures + 1, reason, status };
    return true;
  });

const streamResult = (ok: boolean) =>
  patchHealth((h, now) => {
    if (!ok) {
      h.stream = { ...h.stream, failAt: now, failures: h.stream.failures + 1 };
      return true;
    }
    if (h.stream.failures === 0 && h.stream.okAt !== null && now - h.stream.okAt < HEARTBEAT_MS) return false;
    h.stream = { okAt: now, failAt: h.stream.failAt, failures: 0 };
    return true;
  });

// ---- tracking ----------------------------------------------------------------

async function track(report: CompletionReport) {
  // A report with a message id comes from the conversation itself (content/turns.ts): the reply
  // exists, even if it was stopped before its first token. Older stream-only reports are checked
  // for content: an empty one means the user stopped instantly, or the stream format changed.
  const parsed = Boolean(report.messageId) || report.responseChars + report.thinkingChars + report.toolChars > 0;
  await streamResult(parsed);
  const seen = { at: report.finishedAt, model: report.model };
  if (!parsed) return recordSeenReply({ ...seen, outcome: 'not-readable' });

  const settings = await getSettings();
  if (!settings.trackingEnabled) return recordSeenReply({ ...seen, outcome: 'paused' });

  const raw = await chrome.storage.local.get([KEYS.events, KEYS.conversations, KEYS.limits]);
  const events: UsageEvent[] = raw[KEYS.events] ?? [];
  // Each reply once: two tabs on the same chat, or a re-check, report the same message id.
  if (report.messageId && isDuplicate(events, report.messageId)) return;
  await recordSeenReply({ ...seen, outcome: 'tracked' });
  const previousReplyAt = events.length ? events[events.length - 1].ts : null;
  const conversations: Record<string, ConversationMeta> = raw[KEYS.conversations] ?? {};
  const family = familyOf(report.model);
  const now = report.finishedAt;
  const prev = conversations[report.conversationId];
  const conv: ConversationMeta = prev ?? {
    id: report.conversationId,
    firstSeen: report.startedAt,
    lastSeen: now,
    messages: 0,
    contextTokens: 0,
    lastResponseTokens: 0,
    family,
  };
  const context = conversationContextTokens(conv) ?? 0;
  const lastResponse = conv.lastResponseTokens ?? tokensFromChars(conv.lastResponseChars ?? 0);

  // Each turn re-sends the whole visible transcript, so input ≈ history + new prompt.
  // A retry replaces the previous answer rather than extending the transcript.
  // All figures are script-aware estimates made in the page (shared/estimate.ts).
  // Transcript-backed reports carry the measured context directly (it already includes the prompt).
  const history =
    report.contextTokens !== undefined
      ? Math.max(0, report.contextTokens - report.promptTokens)
      : report.kind === 'retry'
        ? Math.max(0, context - lastResponse)
        : context;
  const inputTokens = report.contextTokens ?? history + report.promptTokens + report.attachmentTokens + report.toolTokens;
  const outputTokens = report.responseTokens + report.thinkingTokens;

  if (isOn(settings, 'replyForecast')) {
    recordReply({
      startedAt: report.startedAt,
      finishedAt: now,
      family,
      contextTokens: inputTokens,
      outputTokens,
      limits: raw[KEYS.limits] ?? null,
      previousReplyAt,
    });
  }

  insertByTime(events, {
    id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    ts: now,
    conversationId: report.conversationId,
    model: report.model || 'unknown',
    family,
    inputTokens,
    outputTokens,
    durationMs: Math.max(0, report.finishedAt - report.startedAt),
    kind: report.kind,
    ...(report.messageId ? { messageId: report.messageId } : {}),
  });

  conversations[report.conversationId] = {
    ...withoutLegacy(conv),
    lastSeen: now,
    messages: conv.messages + 1,
    contextTokens: inputTokens + report.responseTokens,
    lastResponseTokens: report.responseTokens,
    family,
    model: report.model || conv.model,
    unmeasuredFiles: (conv.unmeasuredFiles ?? 0) + report.unmeasuredFiles,
  };

  await chrome.storage.local.set({
    [KEYS.events]: pruneEvents(events, now),
    [KEYS.conversations]: pruneConversations(conversations),
  });
}

/**
 * The content script measured the chat's real transcript (on open and after each reply).
 * That is the ground truth — it also corrects drift from edits and retries, which the
 * observed-turns estimate can't see.
 */
/** Drops the v1.0/1.1 character fields once a record has token figures. */
function withoutLegacy(c: ConversationMeta): ConversationMeta {
  const { contextChars, lastResponseChars, ...rest } = c;
  return {
    ...rest,
    contextTokens: conversationContextTokens(c) ?? 0,
    lastResponseTokens: rest.lastResponseTokens ?? tokensFromChars(lastResponseChars ?? 0),
  };
}

async function seedConversation(id: string, m: { contextTokens: number; model: string | null; unmeasuredFiles: number }) {
  const raw = await chrome.storage.local.get(KEYS.conversations);
  const conversations: Record<string, ConversationMeta> = raw[KEYS.conversations] ?? {};
  const existing = conversations[id];
  const model = existing?.model || m.model || undefined;
  if (
    existing?.seeded &&
    existing.contextTokens === m.contextTokens &&
    existing.unmeasuredFiles === m.unmeasuredFiles &&
    existing.model === model
  ) {
    return;
  }
  const now = Date.now();
  const base: ConversationMeta = existing
    ? withoutLegacy(existing)
    : { id, firstSeen: now, lastSeen: now, messages: 0, contextTokens: 0, lastResponseTokens: 0, family: familyOf(model) };
  conversations[id] = { ...base, contextTokens: m.contextTokens, unmeasuredFiles: m.unmeasuredFiles, model, seeded: true };
  await chrome.storage.local.set({ [KEYS.conversations]: pruneConversations(conversations) });
}

function pruneEvents(events: UsageEvent[], now: number): UsageEvent[] {
  const cutoff = now - RETENTION_DAYS * DAY;
  const kept = (events[0]?.ts ?? now) < cutoff ?events.filter((e) => e.ts >= cutoff) : events;
  return kept.length > MAX_EVENTS ? kept.slice(kept.length - MAX_EVENTS) : kept;
}

function pruneConversations(convs: Record<string, ConversationMeta>) {
  const list = Object.values(convs);
  if (list.length <= MAX_CONVERSATIONS) return convs;
  list.sort((a, b) => b.lastSeen - a.lastSeen);
  return Object.fromEntries(list.slice(0, MAX_CONVERSATIONS).map((c) => [c.id, c]));
}

// ---- limits ------------------------------------------------------------------

async function saveLimits(snapshot: LimitsSnapshot) {
  const raw = await chrome.storage.local.get([KEYS.limits, KEYS.limitHistory]);
  const merged = mergeLimits(raw[KEYS.limits] ?? null, snapshot);
  const history: LimitSample[] = raw[KEYS.limitHistory] ?? [];

  const sample: LimitSample = {
    ts: merged.fetchedAt,
    session: merged.session ? Math.round(merged.session.utilization * 10) / 10 : null,
    weekly: merged.weekly ? Math.round(merged.weekly.utilization * 10) / 10 : null,
  };
  const last = history[history.length - 1];
  const changed = !last || last.session !== sample.session || last.weekly !== sample.weekly;
  if (changed || sample.ts - last.ts > 15 * 60_000) history.push(sample);

  await chrome.storage.local.set({
    [KEYS.limits]: merged,
    [KEYS.limitHistory]: history.length > MAX_LIMIT_SAMPLES ? history.slice(-MAX_LIMIT_SAMPLES) : history,
  });
  if (snapshot.source === 'api') await limitsOk();
  if (isOn(await getSettings(), 'replyForecast')) await completeWithLimits(merged).catch(() => undefined);
  await updateBadge();
  await checkThresholds(merged);
}

// ---- badge -------------------------------------------------------------------

async function updateBadge() {
  const raw = await chrome.storage.local.get([KEYS.limits]);
  const settings = await getSettings();
  const limits: LimitsSnapshot | null = raw[KEYS.limits] ?? null;
  const session = effectiveWindow(limits?.session ?? null, Date.now());
  if (!settings.showBadge || !session) {
    await chrome.action.setBadgeText({ text: '' });
    return;
  }
  const pct = Math.round(session.utilization);
  // Same colour meanings as the UI tokens: neutral progress, mustard warning, red critical.
  const level = usageLevel(pct, settings.nearLimitPct);
  const color = level === 'danger' ? BADGE_COLORS.danger : level === 'warn' ? BADGE_COLORS.caution : BADGE_COLORS.neutral;
  await chrome.action.setBadgeBackgroundColor({ color });
  await chrome.action.setBadgeTextColor?.({ color: '#FFFFFF' });
  await chrome.action.setBadgeText({ text: `${pct}%` });
}

// ---- refresh relay -----------------------------------------------------------

async function claudeTabs() {
  return chrome.tabs.query({ url: 'https://claude.ai/*' });
}

async function refreshFromTabs(): Promise<RefreshResult> {
  const tabs = await claudeTabs();
  // Prefer the active tab; any one tab can read the account-wide limits.
  tabs.sort((a, b) => Number(b.active) - Number(a.active));
  for (const tab of tabs) {
    if (tab.id === undefined) continue;
    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'cu/refresh' } satisfies TabMessage);
      return { ok: true, tabs: tabs.length };
    } catch {
      /* tab loaded before the extension — try the next one */
    }
  }
  return { ok: false, tabs: tabs.length };
}

// ---- wiring ------------------------------------------------------------------

chrome.runtime.onMessage.addListener((msg: BackgroundMessage, _sender, sendResponse) => {
  switch (msg?.type) {
    case 'cu/track':
      serial(() => track(msg.report)).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
      return true;
    case 'cu/limits':
      serial(() => saveLimits(msg.snapshot)).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
      return true;
    case 'cu/refresh':
      refreshFromTabs().then(sendResponse, () => sendResponse({ ok: false, tabs: 0 }));
      return true;
    case 'cu/limits-failed':
      serial(() => limitsFailed(msg.reason, msg.status)).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
      return true;
    case 'cu/seed-conversation':
      serial(() =>
        seedConversation(msg.conversationId, {
          contextTokens: Math.max(0, Math.round(msg.contextTokens)),
          model: typeof msg.model === 'string' ? msg.model.slice(0, 100) : null,
          unmeasuredFiles: Math.max(0, Math.round(msg.unmeasuredFiles)),
        }),
      ).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
      return true;
    case 'cu/open-options':
      void chrome.runtime.openOptionsPage();
      sendResponse({ ok: true });
      return false;
    case 'cu/test-notification':
      testNotification().then(sendResponse, (e) => sendResponse({ at: Date.now(), kind: 'test', ok: false, error: String(e) }));
      return true;
    case 'cu/index/sync-list':
      serial(() => syncList(msg.items)).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
      return true;
    case 'cu/index/analyze':
      serial(() => analyzeChat(msg.chat)).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
      return true;
    case 'cu/index/opened':
      serial(() => markOpened(msg.id)).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
      return true;
    case 'cu/index/edit':
      serial(() => editChat(msg.edit)).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
      return true;
    case 'cu/index/organize-apply':
      serial(() => applyOrganizeChanges(sanitizeChanges(msg.changes))).then(sendResponse, () => sendResponse(null));
      return true;
    case 'cu/index/organize-undo':
      serial(undoLastOrganize).then(sendResponse, () => sendResponse(null));
      return true;
    case 'cu/index/organize-undo-state':
      organizeUndoState().then(sendResponse, () => sendResponse(null));
      return true;
    case 'cu/index/query':
      queryChats().then(sendResponse, () => sendResponse([]));
      return true;
    case 'cu/index/get':
      getChat(msg.id).then(sendResponse, () => sendResponse(null));
      return true;
    case 'cu/snapshot/save':
      serial(() => putSnapshot(msg.snapshot)).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
      return true;
    case 'cu/snapshot/get':
      getSnapshot(msg.chatId).then(sendResponse, () => sendResponse(null));
      return true;
    case 'cu/calibration/reset':
      serial(resetCalibration).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
      return true;
    case 'cu/clear':
      serial(async () => {
        await clearUsageData();
        await clearAll().catch(() => undefined);
        await chrome.storage.local.set({ [KEYS.indexVersion]: Date.now() });
        await updateBadge();
      }).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
      return true;
  }
  return false;
});

chrome.runtime.onInstalled.addListener(async () => {
  const raw = await chrome.storage.local.get(KEYS.settings);
  await chrome.storage.local.set({ [KEYS.settings]: normalizeSettings(raw[KEYS.settings]) });
  chrome.alarms.create('cu-badge', { periodInMinutes: 1 });
  await updateBadge();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create('cu-badge', { periodInMinutes: 1 });
  void updateBadge();
});

// Countdowns roll windows over to 0% even when no tab is open.
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== 'cu-badge') return;
  void updateBadge();
  void serial(async () => {
    const raw = await chrome.storage.local.get(KEYS.limits);
    await checkResets(raw[KEYS.limits] ?? null);
  });
});

registerNotificationClicks();

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && KEYS.settings in changes) void updateBadge();
});
