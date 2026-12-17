import type { SurfaceId } from './surfaces';
import type { CompletionReport, EventsQuery, LimitsFailure, LimitsSnapshot, Snapshot } from './types';

/** Messages sent to the background service worker. */
export type BackgroundMessage =
  | { type: 'cu/track'; report: CompletionReport }
  | { type: 'cu/limits'; snapshot: LimitsSnapshot }
  | { type: 'cu/refresh' }
  | { type: 'cu/clear' }
  | { type: 'cu/limits-failed'; reason: LimitsFailure; status?: number }
  | { type: 'cu/seed-conversation'; conversationId: string; contextTokens: number; model: string | null; unmeasuredFiles: number }
  | { type: 'cu/test-notification' }
  | { type: 'cu/reset-reminder'; key: string; resetsAt: number; enabled: boolean }
  /** the panel's "Customize display" link: content scripts can't open the options page themselves */
  | { type: 'cu/open-options' }
  | { type: 'cu/claim-welcome' }
  | { type: 'cu/snapshot/save'; snapshot: Snapshot }
  | { type: 'cu/snapshot/get'; chatId: string }
  /** tracked replies (IndexedDB `events` store, or `cu.events` while the v4 migration is pending) */
  | { type: 'cu/events/query'; query: EventsQuery }
  /** a claude.ai tab's failing surfaces (empty when none), for the popup's health notices */
  | { type: 'cu/surfaces/report'; failing: SurfaceId[] };

/** Messages the background sends to claude.ai tabs. */
export type TabMessage = { type: 'cu/refresh' } | { type: 'cu/show-panel' };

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
