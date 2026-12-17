/* After "Improve · 1 reply", watch that chat's transcript refreshes (one follows every
 * completion) for Claude's reply (HANDOFF §6.4):
 *   found       store it as the chat's snapshot (replaces the draft)
 *   unreadable  keep the draft; the dialog says so and offers "Try again"
 * Requests live in sessionStorage (per tab), so closing the dialog keeps the request. */

import { bus } from '../../content/bus';
import { cachedTranscript } from '../../content/transcriptCache';
import { sendToBackground } from '../../shared/messaging';
import { snapshotReply } from './snapshot';

const KEY = 'cu-snapshot-requests';
const ISSUE_KEY = 'cu-snapshot-unreadable';
const MAX_WAIT_MS = 30 * 60_000;

/** chat id → when the request was placed and how many messages the chat had then */
type Requests = Record<string, { at: number; after: number }>;

function read<T extends object>(key: string): T {
  try {
    const v = JSON.parse(sessionStorage.getItem(key) ?? '{}');
    return v && typeof v === 'object' ? v : ({} as T);
  } catch {
    return {} as T;
  }
}
function write(key: string, v: object) {
  try {
    sessionStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* in-memory only */
  }
}

function request(chatId: string): { at: number; after: number } | null {
  const r = read<Requests>(KEY)[chatId] as unknown;
  // Older builds stored a bare timestamp.
  if (typeof r === 'number') return { at: r, after: 0 };
  return r && typeof r === 'object' ? (r as { at: number; after: number }) : null;
}

function clearRequest(chatId: string) {
  const all = read<Requests>(KEY);
  delete all[chatId];
  write(KEY, all);
}

function setUnreadable(chatId: string, on: boolean) {
  const all = read<Record<string, number>>(ISSUE_KEY);
  if (on) all[chatId] = Date.now();
  else delete all[chatId];
  write(ISSUE_KEY, all);
}

/** The request was placed in the message box; `messageCount` = messages in the chat right now. */
export function markSnapshotRequested(chatId: string, messageCount: number) {
  write(KEY, { ...read<Requests>(KEY), [chatId]: { at: Date.now(), after: messageCount } });
  setUnreadable(chatId, false);
}

export function isSnapshotPending(chatId: string | null): boolean {
  if (!chatId) return false;
  const r = request(chatId);
  return r !== null && Date.now() - r.at < MAX_WAIT_MS;
}

/** Claude's last reply to a request wasn't a snapshot (cleared by the next request or a good reply). */
export function isSnapshotUnreadable(chatId: string | null): boolean {
  return !!chatId && read<Record<string, number>>(ISSUE_KEY)[chatId] !== undefined;
}

export function startSnapshotCapture(): () => void {
  return bus.on('transcript', ({ conversationId }) => {
    if (!isSnapshotPending(conversationId)) return;
    const t = cachedTranscript(conversationId);
    if (!t) return;
    const reply = snapshotReply(t, request(conversationId)?.after ?? 0);
    if (reply.kind === 'none') return;
    clearRequest(conversationId);
    if (reply.kind === 'unreadable') {
      setUnreadable(conversationId, true);
      bus.emit('snapshot', { chatId: conversationId, status: 'unreadable' });
      return;
    }
    setUnreadable(conversationId, false);
    void sendToBackground({
      type: 'cu/snapshot/save',
      snapshot: { chatId: conversationId, title: t.title, markdown: reply.markdown, source: 'claude', createdAt: Date.now() },
    }).then(() => bus.emit('snapshot', { chatId: conversationId, status: 'ready' }));
  });
}
