import { useEffect, useMemo, useState } from 'react';
import { currentRoute, watchRoute } from '../../content/conversation';
import { conversationContextTokens } from '../../shared/estimate';
import { contextWindowFor, type ContextWindow } from '../../shared/models';
import type { Route } from '../../shared/scope';
import type { StoreState } from '../../shared/types';

export interface ChatCost {
  id: string;
  /** estimated tokens the next reply re-reads; null until measured or messaged */
  contextTokens: number | null;
  replies: number;
  totalTokens: number;
  /** context window for the chat's model (or the assumed default) */
  window: ContextWindow;
  /** files/images in the chat that can't be measured from the page */
  unmeasuredFiles: number;
}

export function useRoute(): Route {
  const [route, setRoute] = useState(currentRoute);
  useEffect(() => watchRoute(setRoute), []);
  return route;
}

export function useConversationId(): string | null {
  return useRoute().conversationId;
}

/**
 * Size and running cost of the open chat. Scoped to `id`: on /new, project and
 * other pages there is no id and this returns null.
 * Model: the latest reply observed in this chat (stream data, most reliable), then
 * the model recorded on the conversation, else unknown → assumed window.
 */
export function useChatCost(state: StoreState | null, id: string | null, transcriptModel: string | null = null): ChatCost | null {
  return useMemo(() => {
    if (!state || !id) return null;
    const conv = state.conversations[id];
    let replies = 0;
    let totalTokens = 0;
    let latest: { ts: number; model: string } | null = null;
    for (const e of state.events) {
      if (e.conversationId !== id) continue;
      replies += 1;
      totalTokens += e.inputTokens + e.outputTokens;
      if (e.model && e.model !== 'unknown' && (!latest || e.ts >= latest.ts)) latest = { ts: e.ts, model: e.model };
    }
    const model = latest?.model ?? conv?.model ?? transcriptModel ?? null;
    return {
      id,
      contextTokens: conversationContextTokens(conv),
      replies,
      totalTokens,
      window: contextWindowFor(model),
      unmeasuredFiles: conv?.unmeasuredFiles ?? 0,
    };
  }, [state?.conversations, state?.events, id, transcriptModel]);
}
