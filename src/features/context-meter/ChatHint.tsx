/* Hint just above Claude's message box when the open chat is expensive or its
 * context is filling up. Positioned from the composer's rect (never inserted
 * into Claude's DOM), dismissible per chat, and re-shown if the chat escalates. */

import { useEffect, useState } from 'react';
import { findComposer, startNewChat } from '../../content/claudeDom';
import { LONG_CHAT_TOKENS } from '../../shared/constants';
import { formatCompact } from '../../shared/format';
import { CloseIcon } from '../../ui/Icons';
import { cx } from '../../ui/primitives';
import { TONE_BG } from './ContextHealthCard';
import { contextPressure, type PressureLevel } from './pressure';
import type { ChatCost } from './useChatCost';

type HintLevel = 'long' | PressureLevel;
const RANK: Record<HintLevel, number> = { healthy: 0, long: 1, monitor: 2, compress: 3, critical: 4 };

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

function useComposerAnchor(active: boolean): Anchor | null {
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  useEffect(() => {
    if (!active) {
      setAnchor(null);
      return;
    }
    const measure = () => {
      const r = findComposer()?.getBoundingClientRect();
      const next =
        r && r.width >= 240 && r.top > 60 && r.bottom <= window.innerHeight + 1
          ? { right: Math.round(window.innerWidth - r.right), bottom: Math.round(window.innerHeight - r.top + 8), maxWidth: Math.round(r.width) }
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

export function ChatHint({ cost, onCreateSummary }: { cost: ChatCost | null; onCreateSummary?: () => void }) {
  const [dismissed, setDismissed] = useState(readDismissed);
  const tokens = cost?.contextTokens ?? null;
  const pressure = tokens === null ? null : contextPressure(tokens);
  const level: HintLevel =
    !pressure ? 'healthy' : pressure.level !== 'healthy' ? pressure.level : (tokens ?? 0) >= LONG_CHAT_TOKENS ? 'long' : 'healthy';
  const prior = cost ? dismissed[cost.id] : undefined;
  const hidden = !cost || level === 'healthy' || (prior !== undefined && RANK[prior] >= RANK[level]);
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

  const summarize = level !== 'long' && onCreateSummary;
  return (
    <div
      role="note"
      className="fixed z-[2147482999] flex animate-cu-in items-center gap-2 rounded-full border border-line/10 bg-surface py-1 pl-3 pr-1 text-xs text-ink-2 shadow-pill"
      style={{ right: anchor.right, bottom: anchor.bottom, maxWidth: anchor.maxWidth }}
    >
      <span className={cx('h-1.5 w-1.5 shrink-0 rounded-full', level === 'long' ? 'bg-accent' : TONE_BG[pressure.tone])} />
      <span className="truncate">
        {level === 'long' ? (
          <>
            <span className="font-medium text-ink">Long chat</span> · each reply re-reads{' '}
            <span className="cu-num">~{formatCompact(tokens)}</span> tokens
          </>
        ) : (
          <>
            <span className="font-medium text-ink">{pressure.title}</span> ·{' '}
            <span className="cu-num">
              {formatCompact(tokens)} / {formatCompact(pressure.max)}
            </span>
          </>
        )}
      </span>
      <button
        type="button"
        onClick={summarize ? onCreateSummary : startNewChat}
        className="shrink-0 rounded-full px-2 py-0.5 font-medium text-accent hover:bg-accent/10"
      >
        {summarize ? 'Create summary' : 'New chat'}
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
