/* The composer line: a quiet usage line in the free space of the row under Claude's message
 * box ("Session 6% · resets in 3h 4m · ~144K context"). Rendered in its own shadow root; the
 * host is positioned over free space only (mountSurfaces.tsx), so Claude's disclaimer and model
 * selector are never pushed, wrapped or covered. When the space shrinks it degrades: items drop
 * from the end, then only the session %, then nothing (reported as 'no-room').
 * Click opens the panel. Neutral text; mustard at 80%, red at 95%, like everywhere else. */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isOn } from '../features/registry';
import { useChatCost, useRoute } from '../features/context-meter/useChatCost';
import { BRAND } from '../shared/brand';
import { forecast, formatReplies, SHORT_REPLY_CONTEXT } from '../shared/calibration';
import { nearLimit } from '../shared/display';
import { formatDuration, formatTokens } from '../shared/format';
import { effectiveWindow } from '../shared/limits';
import { COMPOSER_ITEMS, fitComposerLine, type ComposerItemId } from '../shared/surfaces';
import type { StoreState } from '../shared/types';
import { useNow, useStore } from '../ui/hooks';
import { cx, meterTone, pctTextTone } from '../ui/primitives';
import { bus } from './bus';
import { displaySessionPct } from './debug';
import { surfaces } from './surfaceStore';
import { useClaudeDark } from './useClaudeDark';

/** Width of " · " between items (with gaps), and of the bar (with its gap) in the bar style. */
const SEPARATOR_PX = 18;
const BAR_PX = 36;
/** the button's horizontal padding */
const PAD_PX = 8;

interface Item {
  id: ComposerItemId;
  text: string;
  /** usage % this item reports (for its colour), when it reports one */
  pct?: number;
}

function useHostWidth(host: HTMLElement): number {
  const read = () => Number(host.getAttribute('data-width') ?? 0);
  const [w, setW] = useState(read);
  useEffect(() => {
    const mo = new MutationObserver(() => setW(read()));
    mo.observe(host, { attributes: true, attributeFilter: ['data-width'] });
    return () => mo.disconnect();
  }, [host]);
  return w;
}

function buildItems(state: StoreState, id: string | null, contextTokens: number | null, family: string | null, now: number): Item[] {
  const s = state.settings;
  const want = s.composerLineItems;
  const session = effectiveWindow(state.limits?.session ?? null, now);
  const sessionPct = displaySessionPct(state.limits, now);
  const out: Item[] = [];
  for (const key of COMPOSER_ITEMS) {
    if (!want[key]) continue;
    if (key === 'session' && sessionPct !== null) {
      const pct = Math.round(sessionPct);
      const left = session?.resetsAt ? session.resetsAt - now : null;
      out.push({ id: key, pct, text: left && left > 0 ? `Session ${pct}% · resets in ${formatDuration(left)}` : `Session ${pct}%` });
    }
    if (key === 'context' && id && contextTokens !== null) out.push({ id: key, text: `${formatTokens(contextTokens)} context` });
    if (key === 'repliesLeft' && isOn(s, 'replyForecast') && session && family) {
      const f = forecast(state.calibration[family] ?? null, session.utilization, id ? (contextTokens ?? 0) : SHORT_REPLY_CONTEXT);
      if (f.kind === 'estimate') {
        const count = f.confident ? `≈ ${formatReplies(f.mid)}` : `${formatReplies(f.low)}–${formatReplies(f.high)}`;
        out.push({ id: key, text: `${count} ${id ? 'replies' : 'short replies'} left` });
      }
    }
    if (key === 'weekly') {
      const weekly = effectiveWindow(state.limits?.weekly ?? null, now);
      if (weekly) out.push({ id: key, pct: Math.round(weekly.utilization), text: `Weekly ${Math.round(weekly.utilization)}%` });
    }
  }
  return out;
}

export function ComposerLine({ host }: { host: HTMLElement }) {
  const state = useStore();
  const now = useNow(15_000);
  const route = useRoute();
  const dark = useClaudeDark(state?.settings.theme);
  const available = useHostWidth(host);
  // Keyed on the URL's conversation id: switching chats never shows the previous chat's context.
  const id = route.conversationId;
  const cost = useChatCost(state, id);
  const family = state
    ? id
      ? (cost?.window.model?.family ?? state.conversations[id]?.family ?? null)
      : (Object.values(state.calibration).sort((a, b) => b.n - a.n)[0]?.family ?? null)
    : null;
  const items = useMemo(
    () => (state ? buildItems(state, id, cost?.contextTokens ?? null, family, now) : []),
    [state, id, cost?.contextTokens, family, now],
  );

  // Measure each item's text off-screen, then decide what fits.
  const measureRef = useRef<HTMLDivElement>(null);
  const [widths, setWidths] = useState<Record<string, number>>({});
  const texts = items.map((i) => i.text);
  const session = items.find((i) => i.id === 'session');
  const short = session ? `Session ${session.pct}%` : '';
  const tiny = session ? `${session.pct}%` : '';
  const key = [...texts, short, tiny].join('|');
  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!el) return;
    const next: Record<string, number> = {};
    el.querySelectorAll<HTMLElement>('[data-text]').forEach((s) => (next[s.dataset.text!] = Math.ceil(s.getBoundingClientRect().width)));
    setWidths(next);
  }, [key]);

  const bar = state?.settings.composerLineStyle === 'bar' && session !== undefined;
  const measured = items.every((i) => widths[i.text] !== undefined);
  const fit = measured
    ? fitComposerLine(
        items.map((i) =>
          i.id === 'session' ? { id: i.id, width: widths[i.text], shortWidth: widths[short], tinyWidth: widths[tiny] } : { id: i.id, width: widths[i.text] },
        ),
        available,
        SEPARATOR_PX,
        PAD_PX + (bar ? BAR_PX : 0),
      )
    : null;
  const nothing = !items.length || fit?.kind === 'none';

  useEffect(() => {
    if (fit) surfaces.report('composerLine', nothing ? 'no-room' : 'mounted', nothing ? `${available}px free` : undefined);
  }, [fit?.kind, nothing, available]);

  if (!state) return null;
  const shown = fit?.kind === 'items' ? items.filter((i) => fit.ids.includes(i.id)) : [];
  const label = `${BRAND.name}: ${texts.join(' · ') || 'no usage synced yet'}. Open the panel`;

  return (
    <div className={cx('cu-root', dark && 'cu-dark')} style={{ height: '100%' }}>
      {/* Off-screen measuring: same type as the line. */}
      <div ref={measureRef} aria-hidden="true" className="pointer-events-none invisible absolute left-0 top-0 whitespace-nowrap text-xs">
        {texts.map((t) => (
          <span key={t} data-text={t} className="cu-num">
            {t}
          </span>
        ))}
        {[short, tiny].filter((t) => t && !texts.includes(t)).map((t) => (
          <span key={t} data-text={t} className="cu-num">
            {t}
          </span>
        ))}
      </div>
      {fit && !nothing && (
        <button
          type="button"
          onClick={() => bus.emit('open-panel', { view: 'overview' })}
          aria-label={label}
          title={label}
          className="flex h-full max-w-full items-center gap-1.5 overflow-hidden whitespace-nowrap rounded-md px-1 text-xs text-ink-3 hover:text-ink-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-line/30 motion-safe:transition-colors"
          style={{ fontFamily: 'var(--cu-font, inherit)' }}
        >
          {bar && session && (
            <span className="block h-[3px] w-[30px] shrink-0 overflow-hidden rounded-full bg-line/15" aria-hidden="true">
              <span className={cx('block h-full rounded-full', meterTone(session.pct!))} style={{ width: `${Math.min(100, session.pct!)}%` }} />
            </span>
          )}
          {fit.kind === 'session-only' && session ? (
            <span className={cx('cu-num', session.pct! >= nearLimit() && pctTextTone(session.pct!))}>{fit.tiny ? tiny : short}</span>
          ) : (
            shown.map((i, n) => (
              <span key={i.id} className="flex items-center gap-1.5">
                {n > 0 && <span aria-hidden="true">·</span>}
                <span className={cx('cu-num', i.pct !== undefined && i.pct >= nearLimit() && pctTextTone(i.pct))}>{i.text}</span>
              </span>
            ))
          )}
        </button>
      )}
    </div>
  );
}
