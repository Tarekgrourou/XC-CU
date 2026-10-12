/* Which chat is open, and how big it really is.
 *
 * Every reply re-reads the whole conversation, so a chat's size is what each
 * new message costs. Turns observed by the interceptor keep that size current,
 * but a chat started before the extension was installed (or on another device)
 * has history we never saw, and edits/retries change the history in ways the
 * turn stream doesn't show. So whenever the transcript is loaded (on open, and
 * after each reply) its real size replaces the estimate; only the count is kept. */

import { KEYS } from '../shared/constants';
import { extensionAlive, sendToBackground } from '../shared/messaging';
import type { ConversationMeta } from '../shared/types';
import { bus } from './bus';
import { cachedTranscript, loadTranscript } from './transcriptCache';

const CHAT_PATH_RE = /^\/chat\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;

export function currentConversationId(): string | null {
  return CHAT_PATH_RE.exec(location.pathname)?.[1] ?? null;
}

type Listener = (id: string | null) => void;
const listeners = new Set<Listener>();
let current = currentConversationId();
let timer = 0;

function check() {
  const id = currentConversationId();
  if (id === current) return;
  current = id;
  listeners.forEach((fn) => fn(id));
}

/** Claude is a SPA, so poll the path (cheap) rather than patching history APIs. One poller for all subscribers. */
export function watchConversation(onChange: Listener): () => void {
  if (!timer) current = currentConversationId(); // nobody was watching, so `current` may be stale
  listeners.add(onChange);
  onChange(current);
  if (!timer) {
    timer = window.setInterval(check, 1_000);
    window.addEventListener('popstate', check);
  }
  return () => {
    listeners.delete(onChange);
    if (!listeners.size) {
      window.clearInterval(timer);
      window.removeEventListener('popstate', check);
      timer = 0;
    }
  };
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
      void sendToBackground({ type: 'cu/seed-conversation', conversationId, contextChars: t.chars });
    }
  });
}
