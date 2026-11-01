/* Which chat is open, and how big it really is.
 *
 * Every reply re-reads the whole conversation, so a chat's size is what each
 * new message costs. Turns observed by the interceptor keep that size current,
 * but a chat started before the extension was installed (or on another device)
 * has history we never saw, and edits/retries change the history in ways the
 * turn stream doesn't show. So whenever the transcript is loaded (on open, and
 * after each reply) its real size replaces the estimate; only the count is kept. */

import { KEYS } from '../shared/constants';
import { parseRoute, type Route } from '../shared/scope';
import { extensionAlive, sendToBackground } from '../shared/messaging';
import type { ConversationMeta } from '../shared/types';
import { bus } from './bus';
import { cachedTranscript, loadTranscript } from './transcriptCache';

export function currentRoute(): Route {
  return parseRoute(location.pathname);
}

export function currentConversationId(): string | null {
  return currentRoute().conversationId;
}

type RouteListener = (route: Route) => void;
const listeners = new Set<RouteListener>();
let current: Route = currentRoute();
let timer = 0;

function check() {
  const route = currentRoute();
  if (route.path === current.path) return;
  current = route;
  listeners.forEach((fn) => fn(route));
}

/**
 * Re-reads the URL now. Called for every same-document navigation the page-world
 * script reports (pushState/replaceState/popstate), so per-chat state resets at
 * once instead of on the next poll.
 */
export function checkRouteNow() {
  check();
}

type NavigationLike = { addEventListener(t: string, fn: () => void): void; removeEventListener(t: string, fn: () => void): void };

/** One watcher for all subscribers: Navigation API events, plus a 1 s poll as the safety net. */
export function watchRoute(onChange: RouteListener): () => void {
  const nav = (window as unknown as { navigation?: NavigationLike }).navigation;
  if (!timer) {
    current = currentRoute(); // nobody was watching, so `current` may be stale
    timer = window.setInterval(check, 1_000);
    window.addEventListener('popstate', check);
    nav?.addEventListener('currententrychange', check);
  }
  listeners.add(onChange);
  onChange(current);
  return () => {
    listeners.delete(onChange);
    if (!listeners.size) {
      window.clearInterval(timer);
      window.removeEventListener('popstate', check);
      nav?.removeEventListener('currententrychange', check);
      timer = 0;
    }
  };
}

/** Like watchRoute, but only fires when the conversation id changes. */
export function watchConversation(onChange: (id: string | null) => void): () => void {
  let last: string | null | undefined;
  return watchRoute((route) => {
    if (route.conversationId === last) return;
    last = route.conversationId;
    onChange(route.conversationId);
  });
}

/**
 * Loads the chat's transcript unless nothing needs it (an already-measured chat with all
 * transcript features off). Every load re-syncs the chat's size via `syncSizeOnTranscript`.
 */
export async function measureConversation(id: string, transcriptWanted: boolean) {
  if (!extensionAlive()) return;
  try {
    if (!transcriptWanted) {
      const stored = (await chrome.storage.local.get(KEYS.conversations))[KEYS.conversations] as
        | Record<string, ConversationMeta>
        | undefined;
      if (stored?.[id]?.seeded) return;
    }
    await loadTranscript(id);
  } catch {
    /* best effort — the observed-turns estimate still applies */
  }
}

/** Keeps the tracked context size equal to the real transcript whenever one is (re)loaded. */
export function syncSizeOnTranscript(): () => void {
  return bus.on('transcript', ({ conversationId }) => {
    const t = cachedTranscript(conversationId);
    if (t && t.chars > 0 && extensionAlive()) {
      void sendToBackground({
        type: 'cu/seed-conversation',
        conversationId,
        contextTokens: t.tokens,
        model: t.model,
        unmeasuredFiles: t.unmeasuredFiles,
      });
    }
  });
}
