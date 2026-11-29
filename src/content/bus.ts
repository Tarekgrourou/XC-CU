import type { OrganizeReply } from '../features/chat-index/organizeCapture';
import type { WidgetView } from '../shared/types';

/** In-page event bus between Claude DOM hooks, the page relay and the React widget. */

export interface BusEvents {
  /** open the floating panel on a tab (sidebar row, background request) */
  'open-panel': { view: WidgetView };
  /** the sidebar row: open the panel, or close it if it's already open */
  'toggle-panel': void;
  'open-index': void;
  /** open "Continue in new chat" for the current chat */
  'open-continue': void;
  /** Claude started/finished streaming a reply (Focus Mode) */
  stream: { state: 'start' | 'end'; conversationId: string };
  /** a completion finished and was reported */
  completion: { conversationId: string };
  /** a transcript was (re)loaded into the cache */
  transcript: { conversationId: string };
  /** Claude's snapshot for a chat was captured */
  snapshot: { chatId: string };
  /** Claude replied to an "Organize with Claude" request (validated, or why it was rejected) */
  'organize-reply': OrganizeReply;
}

export type BusEvent = keyof BusEvents;

const target = new EventTarget();

export const bus = {
  emit<K extends BusEvent>(type: K, ...detail: BusEvents[K] extends void ? [] : [BusEvents[K]]) {
    target.dispatchEvent(new CustomEvent(type, { detail: detail[0] }));
  },
  on<K extends BusEvent>(type: K, fn: (detail: BusEvents[K]) => void): () => void {
    const listener = (e: Event) => fn((e as CustomEvent<BusEvents[K]>).detail);
    target.addEventListener(type, listener);
    return () => target.removeEventListener(type, listener);
  },
};
