/** In-page event bus between Claude DOM hooks, the page relay and the React widget. */

export interface BusEvents {
  /** open the floating panel (composer line) */
  'open-panel': void;
  /** the sidebar row: open the panel, or close it if it's already open */
  'toggle-panel': void;
  /** the composer line's link: open "Continue in new chat" for the open chat */
  continue: void;
  /** Claude started/finished streaming a reply */
  stream: { state: 'start' | 'end'; conversationId: string };
  /** a completion finished and was reported */
  completion: { conversationId: string };
  /** a transcript was (re)loaded into the cache */
  transcript: { conversationId: string };
  /** Claude answered a snapshot request: ready = stored as the chat's snapshot; unreadable = not in the format */
  snapshot: { chatId: string; status: 'ready' | 'unreadable' };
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
