import type { ChatEdit, ChatListItem, CompletionReport, LimitsFailure, LimitsSnapshot, Snapshot } from './types';

export interface AnalyzeChatPayload {
  id: string;
  title: string;
  /** capped text sample, one entry per message; tagged in memory by the background and never stored */
  parts: string[];
  claudeProjectId: string | null;
  claudeProjectName: string | null;
  /** a background retry for an unreadable chat, not the user opening it */
  retry?: boolean;
}

/** Messages sent to the background service worker. */
export type BackgroundMessage =
  | { type: 'cu/track'; report: CompletionReport }
  | { type: 'cu/limits'; snapshot: LimitsSnapshot }
  | { type: 'cu/refresh' }
  | { type: 'cu/clear' }
  | { type: 'cu/calibration/reset' }
  | { type: 'cu/limits-failed'; reason: LimitsFailure; status?: number }
  | { type: 'cu/seed-conversation'; conversationId: string; contextTokens: number; model: string | null; unmeasuredFiles: number }
  | { type: 'cu/test-notification' }
  /** the panel's "Customize display" link: content scripts can't open the options page themselves */
  | { type: 'cu/open-options' }
  | { type: 'cu/index/sync-list'; items: ChatListItem[] }
  | { type: 'cu/index/analyze'; chat: AnalyzeChatPayload }
  | { type: 'cu/index/opened'; id: string }
  | { type: 'cu/index/query' }
  | { type: 'cu/index/get'; id: string }
  | { type: 'cu/index/edit'; edit: ChatEdit }
  /** "Organize with Claude": suggestions the user ticked in the preview */
  | { type: 'cu/index/organize-apply'; changes: { id: string; collection: string; tags: string[] }[] }
  | { type: 'cu/index/organize-undo' }
  | { type: 'cu/index/organize-undo-state' }
  | { type: 'cu/snapshot/save'; snapshot: Snapshot }
  | { type: 'cu/snapshot/get'; chatId: string };

/** Messages the background sends to claude.ai tabs. */
export type TabMessage = { type: 'cu/refresh' } | { type: 'cu/open-dashboard' };

export interface RefreshResult {
  ok: boolean;
  tabs: number;
}

/** sendMessage that tolerates a reloaded extension (the old content script's context is gone). */
export async function sendToBackground<T = unknown>(msg: BackgroundMessage): Promise<T | undefined> {
  try {
    return (await chrome.runtime.sendMessage(msg)) as T;
  } catch {
    return undefined;
  }
}

export function extensionAlive(): boolean {
  try {
    return Boolean(chrome.runtime?.id);
  } catch {
    return false;
  }
}
