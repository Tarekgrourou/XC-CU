/* Hint just above Claude's message box when the open chat is expensive or its
 * context is filling up. Positioned from the composer's rect (never inserted
 * into Claude's DOM), dismissible per chat, and re-shown if the chat escalates.
 * Only on a /chat/{id} page for that same chat (conversation guard), and never over
 * the page heading: if it would cover one, it isn't shown. */

import { useEffect, useState } from 'react';
import { findComposer, pageHeadingRects, startNewChat } from '../../content/claudeDom';
import { LONG_CHAT_TOKENS } from '../../shared/constants';
import { formatTokens, formatTokensOf } from '../../shared/format';
import { isCurrentScope, type Route } from '../../shared/scope';
import { CloseIcon } from '../../ui/Icons';
import { cx } from '../../ui/primitives';
import { TONE_BG, TONE_TEXT } from './ContextHealthCard';
import { hintOverlapsHeading, HINT_OFFSET } from './hintPlacement';
import { contextPressure, type PressureLevel } from './pressure';
import type { ChatCost } from './useChatCost';

/** 'none': nothing worth saying; 'long': still Light, but each reply already re-reads a lot. */
type HintLevel = 'none' | 'long' | Exclude<PressureLevel, 'light'>;
const RANK: Record<HintLevel, number> = { none: 0, long: 1, growing: 2, heavy: 3, 'near-limit': 4 };

export function hintLevel(level: PressureLevel | null, tokens: number): HintLevel {
  if (!level) return 'none';
  if (level !== 'light') return level;
  return tokens >= LONG_CHAT_TOKENS ? 'long' : 'none';
}

const DISMISS_KEY = 'cu-chat-hint-dismissed';

function readDismissed(): Record<string, HintLevel> {
  try {
    return JSON.parse(sessionStorage.getItem(DISMISS_KEY) ?? '{}');
  } catch {
    return {};
  }
}

interface Anchor {
  right: number;
  bottom: number;
  maxWidth: number;
}

const coversHeading = (r: DOMRect) => hintOverlapsHeading(r, pageHeadingRects());

function useComposerAnchor(active: boolean): Anchor | null {
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  useEffect(() => {
    if (!active) {
      setAnchor(null);
      return;
    }
    const measure = () => {
      const r = findComposer()?.getBoundingClientRect();
      const fits = r && r.width >= 240 && r.top > 60 && r.bottom <= window.innerHeight + 1;
      const next =
        r && fits && !coversHeading(r)
          ? { right: Math.round(window.innerWidth - r.right), bottom: Math.round(window.innerHeight - r.top + HINT_OFFSET), maxWidth: Math.round(r.width) }
          : null;
      setAnchor((prev) =>
        prev && next && prev.right === next.right && prev.bottom === next.bottom && prev.maxWidth === next.maxWidth ? prev : next,
      );
    };
    measure();
    const timer = window.setInterval(measure, 500);
    window.addEventListener('resize', measure);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', measure);
    };
  }, [active]);
  return anchor;
}

export function ChatHint({ cost, route, onContinue }: { cost: ChatCost | null; route: Route; onContinue?: () => void }) {
  const [dismissed, setDismissed] = useState(readDismissed);
  const tokens = cost?.contextTokens ?? null;
  const pressure = tokens === null || !cost ? null : contextPressure(tokens, cost.window.tokens);
  const level = hintLevel(pressure?.level ?? null, tokens ?? 0);
  const prior = cost ? dismissed[cost.id] : undefined;
  // Conversation guard: only on a chat page, and only with this chat's own numbers.
  const onThisChat = route.kind === 'chat' && cost !== null && isCurrentScope(cost.id, route.conversationId);
  const hidden = !onThisChat || level === 'none' || (prior !== undefined && RANK[prior] >= RANK[level]);
  const anchor = useComposerAnchor(!hidden);
  if (hidden || !anchor || !cost || !pressure || tokens === null) return null;

  const dismiss = () => {
    const next = { ...dismissed, [cost.id]: level };
    setDismissed(next);
    try {
      sessionStorage.setItem(DISMISS_KEY, JSON.stringify(next));
    } catch {
      /* storage blocked — dismissal lasts until reload */
    }
  };

  const toSnapshot = level !== 'long' ? onContinue : undefined;
  return (
    <div
      role="note"
      className="fixed z-[2147482999] flex animate-cu-in items-center gap-2 rounded-full border border-line/10 bg-surface py-1 pl-3 pr-1 text-xs text-ink-2 shadow-pill"
      style={{ right: anchor.right, bottom: anchor.bottom, maxWidth: anchor.maxWidth }}
    >
      <span className={cx('h-1.5 w-1.5 shrink-0 rounded-full', level === 'long' ? 'bg-meter' : TONE_BG[pressure.tone])} />
      <span className="truncate">
        {level === 'long' ? (
          <>
            <span className="font-medium text-ink">Long chat</span> · each reply re-reads{' '}
            <span className="cu-num">{formatTokens(tokens)}</span> tokens
          </>
        ) : (
          <>
            <span className={cx('font-medium', pressure.tone === 'neutral' ? 'text-ink' : TONE_TEXT[pressure.tone])}>{pressure.label}</span> ·{' '}
            <span className="cu-num">{formatTokensOf(tokens, pressure.max)}</span>
          </>
        )}
      </span>
      <button
        type="button"
        onClick={toSnapshot ?? startNewChat}
        className="shrink-0 rounded-full px-2 py-0.5 font-medium text-ink hover:bg-line/10"
      >
        {toSnapshot ? 'Continue in new chat' : 'New chat'}
      </button>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss"
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-line/10 hover:text-ink"
      >
        <CloseIcon size={12} />
      </button>
    </div>
  );
}
