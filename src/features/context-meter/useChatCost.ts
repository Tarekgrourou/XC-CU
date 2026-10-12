import { useEffect, useMemo, useState } from 'react';
import { currentConversationId, watchConversation } from '../../content/conversation';
import type { StoreState } from '../../shared/types';

export interface ChatCost {
  id: string;
  /** tokens re-read by the next reply; null until measured or messaged */
  contextTokens: number | null;
  replies: number;
  totalTokens: number;
}

export function useConversationId(): string | null {
  const [id, setId] = useState(currentConversationId);
  useEffect(() => watchConversation(setId), []);
  return id;
}

/** Size and running cost of the open chat, from tracked turns (seeded from the real transcript). */
export function useChatCost(state: StoreState | null, id: string | null): ChatCost | null {
  return useMemo(() => {
    if (!state || !id) return null;
    const conv = state.conversations[id];
    const cpt = Math.max(1, state.settings.charsPerToken || 4);
    let replies = 0;
    let totalTokens = 0;
    for (const e of state.events) {
      if (e.conversationId !== id) continue;
      replies += 1;
      totalTokens += e.inputTokens + e.outputTokens;
    }
    return { id, contextTokens: conv ? Math.round(conv.contextChars / cpt) : null, replies, totalTokens };
  }, [state?.conversations, state?.events, state?.settings.charsPerToken, id]);
}
