/* Isolated-world content script for claude.ai:
 *  - relays the page interceptor's reports to the background worker
 *  - keeps limits fresh (usageSync)
 *  - starts the surface registry (mountSurfaces): panel + pill, sidebar row, composer line,
 *    each in its own shadow root so Claude's CSS and ours never meet
 *  - feeds the chat index and refreshes the open chat's transcript after each reply */

import { settleInterruptedBackfill } from '../features/chat-index/backfill';
import { indexOpenChat, startIndexSync } from '../features/chat-index/sync';
import { startOrganizeCapture } from '../features/chat-index/organizeCapture';
import { startSnapshotCapture } from '../features/compression/capture';
import { isOn } from '../features/registry';
import { KEYS, PAGE_CHANNEL } from '../shared/constants';
import { settingsFromChange } from '../shared/display';
import { parseMessageLimit } from '../shared/limits';
import { extensionAlive, sendToBackground, type TabMessage } from '../shared/messaging';
import { getSettings, normalizeSettings } from '../shared/storage';
import type { CompletionReport, FeatureId, Settings } from '../shared/types';
import { bus } from './bus';
import { flushComposerQueue } from './claudeDom';
import { checkRouteNow, measureConversation, syncSizeOnTranscript, watchConversation } from './conversation';
import { noteModel, scheduleTurnCheck } from './turns';
import { refreshLimits, refreshSoon, setOrgId, startPolling } from './usageSync';
import { startSurfaces } from './mountSurfaces';

/** Latest settings, kept current from storage (read synchronously by timers and relays). */
let settings: Settings = normalizeSettings(undefined);

// ---- page interceptor → background ---------------------------------------------

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);

function toReport(p: Record<string, unknown>): CompletionReport | null {
  if (typeof p.conversationId !== 'string' || typeof p.orgId !== 'string') return null;
  return {
    orgId: p.orgId,
    conversationId: p.conversationId,
    kind: p.kind === 'retry' ? 'retry' : 'message',
    model: typeof p.model === 'string' ? p.model.slice(0, 100) : '',
    promptChars: num(p.promptChars),
    attachmentChars: num(p.attachmentChars),
    responseChars: num(p.responseChars),
    thinkingChars: num(p.thinkingChars),
    toolChars: num(p.toolChars),
    promptTokens: num(p.promptTokens),
    attachmentTokens: num(p.attachmentTokens),
    responseTokens: num(p.responseTokens),
    thinkingTokens: num(p.thinkingTokens),
    toolTokens: num(p.toolTokens),
    unmeasuredFiles: num(p.unmeasuredFiles),
    startedAt: num(p.startedAt) || Date.now(),
    finishedAt: num(p.finishedAt) || Date.now(),
  };
}

/**
 * A reply finished streaming in `conversationId`: record finished replies from the conversation
 * (it also re-measures the open chat, since the transcript reload notifies its listeners),
 * and refresh limits.
 */
function settled(conversationId: string, streamEndedAt: number | null = null) {
  scheduleTurnCheck(conversationId, streamEndedAt);
  refreshSoon();
  bus.emit('completion', { conversationId });
}

window.addEventListener('message', (e: MessageEvent) => {
  if (e.source !== window || e.data?.channel !== PAGE_CHANNEL || !extensionAlive()) return;
  const { type, payload } = e.data as { type: string; payload: unknown };
  switch (type) {
    case 'org':
      setOrgId(payload);
      break;
    case 'navigate':
      // Same-document navigation (pushState/replaceState/popstate): re-key per-chat state now.
      checkRouteNow();
      break;
    case 'completion': {
      // Old REST transport: the stream told us the model; the reply itself is recorded from the
      // conversation (content/turns.ts), the same single path as the RPC transport below.
      const report = payload && typeof payload === 'object' ? toReport(payload as Record<string, unknown>) : null;
      if (!report) return;
      setOrgId(report.orgId);
      noteModel(report.conversationId, report.model);
      settled(report.conversationId, report.finishedAt);
      break;
    }
    case 'turn-model': {
      // RPC timeline: the model the conversation is replying with, seen while it streams.
      const p = payload as { conversationId?: unknown; model?: unknown } | null;
      if (typeof p?.conversationId === 'string' && typeof p.model === 'string') noteModel(p.conversationId, p.model);
      break;
    }
    case 'turn-settled': {
      // RPC timeline: a turn stopped streaming (finished, stopped, or paused on a tool).
      const p = payload as { conversationId?: unknown } | null;
      if (typeof p?.conversationId === 'string') settled(p.conversationId);
      break;
    }
    case 'stream': {
      const p = payload as { state?: unknown; conversationId?: unknown } | null;
      if ((p?.state === 'start' || p?.state === 'end') && typeof p.conversationId === 'string') {
        bus.emit('stream', { state: p.state, conversationId: p.conversationId });
      }
      break;
    }
    case 'limits': {
      const snapshot = parseMessageLimit(payload);
      if (snapshot) void sendToBackground({ type: 'cu/limits', snapshot });
      break;
    }
  }
});

// ---- background → tab -------------------------------------------------------------

chrome.runtime.onMessage.addListener((msg: TabMessage, _sender, sendResponse) => {
  if (msg?.type === 'cu/refresh') {
    refreshLimits(true).then((ok) => sendResponse({ ok }));
    return true;
  }
  if (msg?.type === 'cu/open-dashboard') bus.emit('open-panel', { view: 'dashboard' });
  return false;
});

// ---- boot -----------------------------------------------------------------------

function needsTranscript(): boolean {
  return (['tokenDetector', 'compression', 'autoTagging', 'chatIndex'] as FeatureId[]).some((id) => isOn(settings, id));
}

async function boot() {
  try {
    settings = await getSettings();
  } catch {
    return;
  }
  const updateSurfaces = startSurfaces(settings);
  startPolling();
  startIndexSync(() => settings);
  void settleInterruptedBackfill();
  startSnapshotCapture();
  startOrganizeCapture();
  syncSizeOnTranscript();
  flushComposerQueue();

  watchConversation((id) => {
    if (!id) return;
    // Measure chats we haven't seen from the start, so per-chat cost is right from the first view,
    // then tag them for the index (same transcript fetch, shared cache).
    window.setTimeout(() => {
      void measureConversation(id, needsTranscript()).then(() => indexOpenChat(id, settings));
    }, 800);
  });

  // Display changes (presets, surfaces, threshold) apply live: no reload.
  chrome.storage.onChanged.addListener((changes, area) => {
    const next = area === 'local' ? settingsFromChange(changes, KEYS.settings, normalizeSettings) : null;
    if (!next) return;
    settings = next;
    updateSurfaces(settings);
  });
}

if (document.body) void boot();
else document.addEventListener('DOMContentLoaded', () => void boot(), { once: true });
