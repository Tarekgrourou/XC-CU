/* After "Ask Claude for a better snapshot", watch that chat's transcript
 * refreshes (one follows every completion) for Claude's reply, then store it. */

import { bus } from '../../content/bus';
import { cachedTranscript } from '../../content/transcriptCache';
import { sendToBackground } from '../../shared/messaging';
import { findClaudeSnapshot } from './snapshot';

const KEY = 'cu-snapshot-requests';
const MAX_WAIT_MS = 30 * 60_000;

function read(): Record<string, number> {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
}
function write(v: Record<string, number>) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    /* in-memory only */
  }
}

export function markSnapshotRequested(chatId: string) {
  write({ ...read(), [chatId]: Date.now() });
}

export function isSnapshotPending(chatId: string | null): boolean {
  if (!chatId) return false;
  const at = read()[chatId];
  return at !== undefined && Date.now() - at < MAX_WAIT_MS;
}

export function startSnapshotCapture(): () => void {
  return bus.on('transcript', ({ conversationId }) => {
    if (!isSnapshotPending(conversationId)) return;
    const t = cachedTranscript(conversationId);
    const markdown = t ? findClaudeSnapshot(t) : null;
    if (!t || !markdown) return;
    const pending = read();
    delete pending[conversationId];
    write(pending);
    void sendToBackground({
      type: 'cu/snapshot/save',
      snapshot: { chatId: conversationId, title: t.title, markdown, source: 'claude', createdAt: Date.now() },
    }).then(() => bus.emit('snapshot', { chatId: conversationId }));
  });
}
