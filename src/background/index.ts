/* Service worker: the single writer for tracked data (so several claude.ai tabs
 * can't interleave read-modify-write cycles), plus the toolbar badge. */

import { creditsState } from '../shared/usage-extras';
import { toolbarState } from '../shared/toolbar';
import { setToolbar } from './toolbar';
import { CLAUDE_TABS } from '../claude/urls';
import { KEYS, MAX_CONVERSATIONS, MAX_LIMIT_SAMPLES } from '../shared/constants';
import { limitsUnreadable } from '../shared/health';
import { mergeLimits } from '../shared/limits';
import { computeLimitsState } from '../shared/limits-state';
import { addReplyCost, completePairing, startPairing, type PendingReply, type ReplyCostSample } from '../shared/replyCost';
import type { BackgroundMessage, RefreshResult, TabMessage } from '../shared/messaging';
import { conversationContextTokens, tokensFromChars } from '../shared/estimate';
import { familyOf } from '../shared/models';
import { dropSurfaceTab, nextSurfaceHealth, type SurfaceHealth, type SurfaceId } from '../shared/surfaces';
import { clearUsageData, getSettings, normalizeHealth } from '../shared/storage';
import type {
  CompletionReport,
  ConversationMeta,
  LimitSample,
  LimitsFailure,
  LimitsSnapshot,
  SyncHealth,
  UsageEvent,
} from '../shared/types';
import { recordSeenReply } from './diagnostics';
import { getSnapshot, putSnapshot } from './chatDb';
import { appendEvent, clearEvents, isRecorded, latestEventTs, publishEventsInfo, queryEvents, runMigration, setMigrationGate } from './eventStore';
import { checkMondayRecap, checkResets, checkThresholds, registerNotificationClicks, setResetReminder, testNotification } from './notify';

// ---- serialized writes -------------------------------------------------------

let queue: Promise<unknown> = Promise.resolve();
function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

// ---- v4 migration (settings v4, IndexedDB v5 events store) --------------------------
// First in the queue at every start, so no reply is recorded before it has run.
const migration = serial(() => runMigration());
setMigrationGate(migration);
void serial(() => publishEventsInfo()).catch(() => undefined);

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

  // Each reply once: two tabs on the same chat, or a re-check, report the same message id.
  if (report.messageId && (await isRecorded(report.messageId))) return;
  await recordSeenReply({ ...seen, outcome: 'tracked' });
  const raw = await chrome.storage.local.get([KEYS.conversations, KEYS.limits]);
  // Reply cost: pair this reply with the session reading we had just before it (v1.2 rules).
  pendingReply = startPairing({
    pending: pendingReply,
    startedAt: report.startedAt,
    finishedAt: report.finishedAt,
    limits: raw[KEYS.limits] ?? null,
    previousReplyAt: await latestEventTs().catch(() => null),
  });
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

  const event: UsageEvent = {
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
  };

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

  await appendEvent(event, now);
  await chrome.storage.local.set({ [KEYS.conversations]: pruneConversations(conversations) });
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

function pruneConversations(convs: Record<string, ConversationMeta>) {
  const list = Object.values(convs);
  if (list.length <= MAX_CONVERSATIONS) return convs;
  list.sort((a, b) => b.lastSeen - a.lastSeen);
  return Object.fromEntries(list.slice(0, MAX_CONVERSATIONS).map((c) => [c.id, c]));
}

// ---- reply cost ----------------------------------------------------------------
// The pending pair lives in this worker's memory, as in v1.2: if the worker sleeps between the
// reply and the next limits read, that one sample is dropped (HANDOFF §11).
let pendingReply: PendingReply | null = null;

async function completeReplyCost(limits: LimitsSnapshot) {
  const { pending, sample } = completePairing(pendingReply, limits);
  pendingReply = pending;
  if (!sample) return;
  const raw = await chrome.storage.local.get(KEYS.replyCosts);
  const list: ReplyCostSample[] = raw[KEYS.replyCosts] ?? [];
  await chrome.storage.local.set({ [KEYS.replyCosts]: addReplyCost(list, sample) });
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
  await completeReplyCost(merged).catch(() => undefined);
  await updateBadge();
  await checkThresholds(merged);
}

// ---- badge -------------------------------------------------------------------

// Startup, alarms and storage notifications can overlap. Apply snapshots in request order.
let toolbarQueue: Promise<void> = Promise.resolve();
function updateBadge() {
  const refresh = async () => {
    const raw = await chrome.storage.local.get([KEYS.limits, KEYS.health]);
    const settings = await getSettings();
    if (!settings.showBadge) return setToolbar(null);
    const now = Date.now();
    const limits: LimitsSnapshot | null = raw[KEYS.limits] ?? null;
    const health = normalizeHealth(raw[KEYS.health]);
    let failure: string | null = null;
    if (limitsUnreadable(health)) {
      failure = health.limits.reason === 'signed-out' ? 'Signed out of claude.ai' : "Couldn't read your limits";
    }
    const state = computeLimitsState({ limits, now, nearLimitPct: settings.nearLimitPct });
    const spending = creditsState(limits?.usageExtras, state.hero, now);
    await setToolbar(toolbarState(state, now, Boolean(spending), failure));
  };
  toolbarQueue = toolbarQueue.catch(() => undefined).then(refresh);
  return toolbarQueue;
}

/** A stored reset passed with no reading after it: ask an open claude.ai tab for one (once per reset). */
let resetReadFor = 0;
async function readAfterReset(limits: LimitsSnapshot | null, now: number) {
  if (!limits) return;
  const passed = [limits.session, limits.weekly, ...limits.modelWeekly]
    .map((w) => w?.resetsAt ?? 0)
    .filter((t) => t > limits.fetchedAt && t <= now);
  const latest = Math.max(0, ...passed);
  if (!latest || latest === resetReadFor) return;
  resetReadFor = latest;
  await refreshFromTabs();
}

// ---- refresh relay -----------------------------------------------------------

async function claudeTabs() {
  return chrome.tabs.query({ url: CLAUDE_TABS });
}

// ---- surface health (for the popup) ----------------------------------------------

async function readSurfaceHealth(): Promise<SurfaceHealth> {
  const raw = await chrome.storage.local.get(KEYS.surfaceHealth);
  return raw[KEYS.surfaceHealth] ?? {};
}

async function writeSurfaceHealth(prev: SurfaceHealth, next: SurfaceHealth) {
  if (next !== prev && JSON.stringify(next) !== JSON.stringify(prev)) await chrome.storage.local.set({ [KEYS.surfaceHealth]: next });
}

async function reportSurfaces(tabId: number, failing: SurfaceId[]) {
  const prev = await readSurfaceHealth();
  await writeSurfaceHealth(prev, nextSurfaceHealth(prev, tabId, failing, Date.now()));
}

async function dropSurfaces(tabId: number) {
  const prev = await readSurfaceHealth();
  await writeSurfaceHealth(prev, dropSurfaceTab(prev, tabId));
}

// A closed tab is dropped here. A tab that left claude.ai can't be seen without the "tabs"
// permission, so the popup counts only tabs still open on claude.ai (failingSurfaces).
chrome.tabs.onRemoved.addListener((tabId) => void serial(() => dropSurfaces(tabId)));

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

chrome.runtime.onMessage.addListener((msg: BackgroundMessage, sender, sendResponse) => {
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
    case 'cu/claim-welcome':
      serial(async () => {
        const pending = (await chrome.storage.local.get(KEYS.welcomePending))[KEYS.welcomePending] === true;
        if (pending) await chrome.storage.local.remove(KEYS.welcomePending);
        return pending;
      }).then(sendResponse, () => sendResponse(false));
      return true;
    case 'cu/reset-reminder':
      serial(() => setResetReminder(msg, sender.tab?.id))
        .then(ok => sendResponse({ ok }), () => sendResponse({ ok: false }));
      return true;
    case 'cu/test-notification':
      testNotification().then(sendResponse, (e) => sendResponse({ at: Date.now(), kind: 'test', ok: false, error: String(e) }));
      return true;
    case 'cu/snapshot/save':
      serial(() => putSnapshot(msg.snapshot)).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
      return true;
    case 'cu/snapshot/get':
      getSnapshot(msg.chatId).then(sendResponse, () => sendResponse(null));
      return true;
    case 'cu/surfaces/report':
      if (sender.tab?.id === undefined) return false;
      serial(() => reportSurfaces(sender.tab!.id!, Array.isArray(msg.failing) ? msg.failing : [])).then(
        () => sendResponse({ ok: true }),
        () => sendResponse({ ok: false }),
      );
      return true;
    case 'cu/events/query':
      queryEvents(msg.query ?? {}).then(sendResponse, () => sendResponse([]));
      return true;
    case 'cu/clear':
      serial(async () => {
        await clearUsageData();
        await clearEvents();
        await updateBadge();
      }).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
      return true;
  }
  return false;
});

// Settings are written by the v4 migration (after its copy check), not here.
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === 'install') await chrome.storage.local.set({ [KEYS.welcomePending]: true });
  chrome.alarms.create('cu-badge', { periodInMinutes: 1 });
  await updateBadge();
  await serial(() => checkMondayRecap());
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create('cu-badge', { periodInMinutes: 1 });
  // Tab ids don't survive a browser restart: open tabs report again when they load.
  void chrome.storage.local.remove(KEYS.surfaceHealth);
  void updateBadge();
  void serial(() => checkMondayRecap()).catch(() => undefined);
});

// Countdowns roll windows over to 0% even when no tab is open.
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== 'cu-badge') return;
  void updateBadge();
  void serial(async () => {
    const raw = await chrome.storage.local.get(KEYS.limits);
    await checkResets(raw[KEYS.limits] ?? null);
    await readAfterReset(raw[KEYS.limits] ?? null, Date.now());
    await checkMondayRecap();
  });
});

registerNotificationClicks();

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (KEYS.settings in changes || KEYS.health in changes)) void updateBadge();
});
