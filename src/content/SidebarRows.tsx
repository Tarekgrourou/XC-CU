/* Our one row in Claude's left sidebar, right after Claude's main navigation: the product name
 * (BRAND.shortName), a session % chip, a status dot only when it means something, and a small
 * chat-index button that appears on hover/focus. Icon-only rails get a single icon.
 * Clicking the row opens (or closes) the panel. Neutral background — it must not look like
 * the selected page; only the % chip is tinted. Rendered in its own shadow root; geometry
 * and type come from a real Claude nav row via CSS variables set by claudeDom.placeSidebarHost
 * (registered as the 'sidebarRow' surface in mountSurfaces.tsx). */

import { useEffect, useState, type CSSProperties } from 'react';
import { isOn } from '../features/registry';
import { STRINGS } from '../shared/brand';
import { nearLimit, usageLevel } from '../shared/display';
import { healthIssue } from '../shared/health';
import { useNow, useStore } from '../ui/hooks';
import { IndexIcon, PulseIcon } from '../ui/Icons';
import { cx } from '../ui/primitives';
import { bus } from './bus';
import { displaySessionPct } from './debug';
import { useClaudeDark } from './useClaudeDark';

function useCompact(host: HTMLElement): boolean {
  const [compact, setCompact] = useState(() => host.hasAttribute('data-compact'));
  useEffect(() => {
    const mo = new MutationObserver(() => setCompact(host.hasAttribute('data-compact')));
    mo.observe(host, { attributes: true, attributeFilter: ['data-compact'] });
    return () => mo.disconnect();
  }, [host]);
  return compact;
}

function useStreaming(): boolean {
  const [count, setCount] = useState(0);
  useEffect(() => bus.on('stream', ({ state }) => setCount((c) => Math.max(0, c + (state === 'start' ? 1 : -1)))), []);
  return count > 0;
}

const rowStyle: CSSProperties = {
  marginLeft: 'var(--cu-sb-inset, 0px)',
  width: 'var(--cu-sb-width, 100%)',
  maxWidth: 'calc(100% - var(--cu-sb-inset, 0px))',
  height: 'var(--cu-sb-h, 32px)',
  borderRadius: 'var(--cu-sb-radius, 8px)',
  fontSize: 14,
  lineHeight: '20px',
  fontWeight: 400,
  fontFamily: 'var(--cu-font, ui-sans-serif, system-ui, sans-serif)',
  color: 'var(--cu-sb-color, rgb(var(--cu-ink-2)))',
};

const iconBox: CSSProperties = {
  left: 'var(--cu-sb-icon-left, 10px)',
  width: 'var(--cu-sb-icon-size, 16px)',
  height: 'var(--cu-sb-icon-size, 16px)',
};

/** Clay chip (brand) while usage is fine; mustard from the near-limit threshold, red from 95%. */
function chipTone(pct: number): string {
  const level = usageLevel(pct, nearLimit());
  if (level === 'danger') return 'bg-danger/15 text-danger';
  if (level === 'warn') return 'bg-caution/15 text-caution';
  return 'bg-accent/15 text-accent';
}

/**
 * The status dot appears only when it means something: mustard for a warning (needs attention,
 * ≥ the near-limit threshold), red when critical (≥ 95%), a neutral pulse while Claude replies. Otherwise no dot.
 */
function dotTone(pct: number | null, warn: boolean, streaming: boolean): string | null {
  const level = pct === null ? 'ok' : usageLevel(pct, nearLimit());
  if (level === 'danger') return 'bg-danger';
  if (warn || level === 'warn') return 'bg-caution';
  if (streaming) return 'bg-ink-3';
  return null;
}

export function SidebarRows({ host }: { host: HTMLElement }) {
  const state = useStore();
  const now = useNow(15_000);
  const dark = useClaudeDark(state?.settings.theme);
  const compact = useCompact(host);
  const streaming = useStreaming();
  if (!state || !state.settings.showSidebarItem) return null;

  const showIndex = isOn(state.settings, 'chatIndex');
  const session = displaySessionPct(state.limits, now);
  const pct = session === null ? null : Math.round(session);
  const issue = healthIssue(state.health);
  const warn = issue?.level === 'warn';
  const status = [
    pct !== null ? `session ${pct}% used` : 'no limits synced yet',
    streaming ? 'Claude is replying' : null,
    warn ? issue!.title : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const tone = dotTone(pct, warn, streaming);
  const dot = (extra?: string) =>
    tone && <span className={cx('block h-1.5 w-1.5 shrink-0 rounded-full', tone, streaming && 'motion-safe:animate-cu-pulse', extra)} aria-hidden="true" />;
  const title = `${STRINGS.sidebarRowTitle(status)} — open the panel`;

  return (
    <div className={cx('cu-root', dark && 'cu-dark')}>
      <div className="py-px">
        <div className="group relative block shrink-0 select-none overflow-hidden transition-colors duration-150 hover:bg-line/5" style={rowStyle}>
          <button
            type="button"
            onClick={() => bus.emit('toggle-panel')}
            title={title}
            aria-label={`${STRINGS.sidebarRowTitle(status)}. Open the panel`}
            className="absolute inset-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line/30"
            style={{ borderRadius: 'inherit' }}
          >
            <span className="absolute top-1/2 -translate-y-1/2 [&>svg]:h-full [&>svg]:w-full" style={iconBox} aria-hidden="true">
              <PulseIcon strokeWidth={1.6} />
              {/* Icon-only rail: one icon; the % is in the tooltip, the dot only when relevant. */}
              {compact && dot('absolute -right-1 -top-1 ring-2 ring-surface')}
            </span>
            {!compact && (
              <>
                <span className="absolute top-1/2 -translate-y-1/2 whitespace-nowrap leading-5" style={{ left: 'var(--cu-sb-text-left, 36px)' }}>
                  {STRINGS.sidebarRow}
                </span>
                <span
                  className={cx(
                    'absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1.5 motion-safe:transition-[right] motion-safe:duration-150',
                    // Make room for the chat-index button, which appears on hover/focus only.
                    showIndex && 'group-focus-within:right-9 group-hover:right-9',
                  )}
                  aria-hidden="true"
                >
                  {pct !== null && <span className={cx('cu-num rounded-full px-1.5 py-px text-2xs font-medium', chipTone(pct))}>{pct}%</span>}
                  {dot()}
                </span>
              </>
            )}
          </button>
          {!compact && showIndex && (
            <button
              type="button"
              onClick={() => bus.emit('open-index')}
              title="Chat index — search and browse your chats"
              aria-label="Open the chat index"
              className="absolute right-1 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md opacity-0 hover:bg-line/10 focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 motion-safe:transition-opacity"
            >
              <IndexIcon size={14} strokeWidth={1.5} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
