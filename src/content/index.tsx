/* Isolated-world content script for claude.ai:
 *  - relays the page interceptor's reports to the background worker
 *  - keeps limits fresh (usageSync)
 *  - mounts the floating widget in a shadow root, so Claude's CSS and ours never meet
 *  - adds "Usage" and "Chat index" rows to Claude's sidebar
 *  - feeds the chat index and refreshes the open chat's transcript after each reply */

import { createRoot } from 'react-dom/client';
import css from '../styles/content.css?inline';
import { settleInterruptedBackfill } from '../features/chat-index/backfill';
import { indexOpenChat, startIndexSync } from '../features/chat-index/sync';
import { startSnapshotCapture } from '../features/compression/capture';
import { isOn } from '../features/registry';
import { KEYS, PAGE_CHANNEL } from '../shared/constants';
import { parseMessageLimit } from '../shared/limits';
import { extensionAlive, sendToBackground, type TabMessage } from '../shared/messaging';
import { getSettings, normalizeSettings } from '../shared/storage';
import type { CompletionReport, FeatureId, Settings } from '../shared/types';
import { bus } from './bus';
import { flushComposerQueue, setSidebarHost } from './claudeDom';
import { checkRouteNow, measureConversation, syncSizeOnTranscript, watchConversation } from './conversation';
import { noteModel, scheduleTurnCheck } from './turns';
import { refreshLimits, refreshSoon, setOrgId, startPolling } from './usageSync';
import { SidebarRows } from './SidebarRows';
import { Widget } from './Widget';

const HOST_ID = 'claude-usage-ext-root';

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

// ---- widget ---------------------------------------------------------------------

function applyStyles(shadow: ShadowRoot) {
  try {
    // Constructable sheets aren't subject to the page's style-src CSP.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    shadow.adoptedStyleSheets = [sheet];
  } catch {
    const style = document.createElement('style');
    style.textContent = css;
    shadow.appendChild(style);
  }
}

function mountWidget() {
  if (document.getElementById(HOST_ID)) return;
  const host = document.createElement('div');
  host.id = HOST_ID;
  // Lets page-geometry checks (claudeDom.watchRightPanel) ignore our own floating UI.
  host.setAttribute('data-cu-root', '');
  const shadow = host.attachShadow({ mode: 'open' });
  applyStyles(shadow);
  const mount = document.createElement('div');
  shadow.appendChild(mount);
  document.body.appendChild(host);
  createRoot(mount).render(<Widget />);

  // If the app ever re-renders <body>'s children, put the host back.
  new MutationObserver(() => {
    if (!host.isConnected && extensionAlive()) document.body.appendChild(host);
  }).observe(document.body, { childList: true });
}

// ---- boot -----------------------------------------------------------------------

function needsTranscript(): boolean {
  return (['tokenDetector', 'compression', 'autoTagging', 'chatIndex'] as FeatureId[]).some((id) => isOn(settings, id));
}

let sidebarHost: HTMLElement | null = null;

/** The shadow host for our sidebar rows; created once and moved around by claudeDom as Claude re-renders. */
function getSidebarHost(): HTMLElement {
  if (!sidebarHost) {
    const el = document.createElement('div');
    const shadow = el.attachShadow({ mode: 'open' });
    applyStyles(shadow);
    const mount = document.createElement('div');
    shadow.appendChild(mount);
    createRoot(mount).render(<SidebarRows host={el} />);
    sidebarHost = el;
  }
  return sidebarHost;
}

function applySidebar() {
  // One row: the product name (opens the panel) with the chat index button inside it.
  setSidebarHost(settings.showSidebarItem ? getSidebarHost() : null);
}

async function boot() {
  try {
    settings = await getSettings();
  } catch {
    return;
  }
  mountWidget();
  startPolling();
  applySidebar();
  startIndexSync(() => settings);
  void settleInterruptedBackfill();
  startSnapshotCapture();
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

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !(KEYS.settings in changes)) return;
    settings = normalizeSettings(changes[KEYS.settings].newValue);
    applySidebar();
  });
}

if (document.body) void boot();
else document.addEventListener('DOMContentLoaded', () => void boot(), { once: true });
