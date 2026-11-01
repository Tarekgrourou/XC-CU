/* Conversation-scoped async results. Anything computed for a chat (transcript
 * loads, analyses, snapshots) is tagged with that chat's id; when it resolves
 * after the user has moved to another chat (or to /new), the result is dropped
 * instead of overwriting what's on screen. */

export interface Scoped<T> {
  conversationId: string | null;
  value: T;
}

export function tagScope<T>(conversationId: string | null, value: T): Scoped<T> {
  return { conversationId, value };
}

/** True when a result computed for `resultId` still belongs on screen. */
export function isCurrentScope(resultId: string | null, currentId: string | null): boolean {
  return resultId !== null && resultId === currentId;
}

/**
 * Wraps a setter so it only applies values for the conversation that is current
 * *when the value arrives* (not when the work started).
 */
export function guardScope<T>(
  resultId: string | null,
  getCurrentId: () => string | null,
  apply: (value: T) => void,
): (value: T) => boolean {
  return (value: T) => {
    if (!isCurrentScope(resultId, getCurrentId())) return false;
    apply(value);
    return true;
  };
}

// ---- routes ----------------------------------------------------------------------

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const CHAT_RE = new RegExp(`^/chat/(${UUID})(?:/|$)`, 'i');
const PROJECT_RE = new RegExp(`^/project/(${UUID})(?:/|$)`, 'i');

export type RouteKind = 'chat' | 'new' | 'project' | 'other';

export interface Route {
  kind: RouteKind;
  /** set only on a conversation page — the one id per-chat state may be keyed on */
  conversationId: string | null;
  path: string;
}

/** claude.ai pathname → which kind of page it is. Only /chat/{uuid} has a conversation. */
export function parseRoute(pathname: string): Route {
  const path = pathname || '/';
  const chat = CHAT_RE.exec(path);
  if (chat) return { kind: 'chat', conversationId: chat[1].toLowerCase(), path };
  if (path === '/' || path === '/new' || path.startsWith('/new?')) return { kind: 'new', conversationId: null, path };
  if (PROJECT_RE.test(path)) return { kind: 'project', conversationId: null, path };
  return { kind: 'other', conversationId: null, path };
}
