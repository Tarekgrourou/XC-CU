/* Isolated-world content script for claude.ai:
 *  - relays the page interceptor's reports to the background worker
 *  - keeps limits fresh (usageSync)
 *  - starts the surface registry (mountSurfaces): panel + pill, sidebar row, composer line,
 *    each in its own shadow root so Claude's CSS and ours never meet
 *  - measures the open chat and refreshes its transcript after each reply */

import { parseCompletionSignal } from '../claude/completion';
import { startSnapshotCapture } from '../features/compression/capture';
import { KEYS, PAGE_CHANNEL } from '../shared/constants';
import { settingsFromChange } from '../shared/display';
import { parseMessageLimit } from '../shared/limits';
import { extensionAlive, sendToBackground, type TabMessage } from '../shared/messaging';
import { getSettings, normalizeSettings, updateUi } from '../shared/storage';
import type { Settings } from '../shared/types';
import { bus } from './bus';
import { flushComposerQueue } from './claudeDom';
import { checkRouteNow, measureConversation, syncSizeOnTranscript, watchConversation } from './conversation';
import { noteModel, scheduleTurnCheck } from './turns';
import { refreshLimits, refreshSoon, setOrgId, startPolling } from './usageSync';
import { startSurfaces } from './mountSurfaces';
import { startSurfaceReports } from './surfaceStore';

/** Latest settings, kept current from storage (read synchronously by timers and relays). */
let settings: Settings = normalizeSettings(undefined);

// ---- page interceptor → background ---------------------------------------------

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
      const signal = parseCompletionSignal(payload, Date.now());
      if (!signal) return;
      setOrgId(signal.orgId);
      noteModel(signal.conversationId, signal.model);
      settled(signal.conversationId, signal.finishedAt);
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
  if (msg?.type === 'cu/show-panel') {
    void updateUi({ collapsed: false }).then(() => {
      bus.emit('open-panel');
      sendResponse({ ok: true });
    }, () => sendResponse({ ok: false }));
    return true;
  }
  if (msg?.type === 'cu/refresh') {
    refreshLimits(true).then((ok) => sendResponse({ ok }));
    return true;
  }
  return false;
});

// ---- boot -----------------------------------------------------------------------


async function boot() {
  try {
    settings = await getSettings();
  } catch {
    return;
  }
  const updateSurfaces = startSurfaces(settings);
  startSurfaceReports();
  startPolling();
  startSnapshotCapture();
  syncSizeOnTranscript();
  flushComposerQueue();

  watchConversation((id) => {
    if (!id) return;
    // Measure chats we haven't seen from the start, so per-chat cost is right from the first view.
    window.setTimeout(() => {
      void measureConversation(id, true);
    }, 800);
  });

  // Display changes (surfaces, threshold) apply live: no reload.
  chrome.storage.onChanged.addListener((changes, area) => {
    const next = area === 'local' ? settingsFromChange(changes, KEYS.settings, normalizeSettings) : null;
    if (!next) return;
    settings = next;
    updateSurfaces(settings);
  });
}

if (document.body) void boot();
else document.addEventListener('DOMContentLoaded', () => void boot(), { once: true });
