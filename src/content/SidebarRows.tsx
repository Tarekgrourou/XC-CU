/* Our one row in Claude's left sidebar, right after Claude's main navigation: the product name
 * (BRAND.shortName), a session % chip and a status dot only when it means something.
 * Icon-only rails get a single icon.
 * Clicking the row opens (or closes) the panel. Neutral background — it must not look like
 * the selected page; only the % chip is tinted. Rendered in its own shadow root; geometry
 * and type come from a real Claude nav row via CSS variables set by claudeDom.placeSidebarHost
 * (registered as the 'sidebarRow' surface in mountSurfaces.tsx). */

import { useEffect, useState, type CSSProperties } from 'react';
import { STRINGS } from '../shared/brand';
import { healthIssue } from '../shared/health';
import { useLimitsState, useNow, useStore } from '../ui/hooks';
import { PulseIcon } from '../ui/Icons';
import { cx } from '../ui/primitives';
import { bus } from './bus';
import { debugSessionPct } from './debug';
import type { Level } from '../shared/limits-state';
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

/** Metrics measured from Claude's anchor row (claudeDom.measure); the host itself has the row's height and width. */
const rowStyle: CSSProperties = {
  height: '100%',
  paddingLeft: 'var(--cu-sb-pad, 10px)',
  paddingRight: 8,
  gap: 'var(--cu-sb-gap, 10px)',
  borderRadius: 'var(--cu-sb-radius, 8px)',
  fontSize: 14,
  lineHeight: '20px',
  fontWeight: 400,
  fontFamily: 'var(--cu-font, ui-sans-serif, system-ui, sans-serif)',
  color: 'var(--cu-sb-color, var(--ink-2))',
};

const iconBox: CSSProperties = {
  width: 'var(--cu-sb-icon-size, 16px)',
  height: 'var(--cu-sb-icon-size, 16px)',
};

/** Clay chip (brand) while the most urgent limit is calm; mustard when it needs attention, red from 95%. */
function chipTone(level: Level): string {
  if (level === 'crit' || level === 'reached') return 'bg-danger/15 text-danger';
  if (level === 'warn') return 'bg-caution/15 text-caution';
  return 'bg-accent/15 text-accent';
}

/**
 * The status dot appears only when it means something: mustard for a warning (needs attention,
 * ≥ the near-limit threshold), red when critical (≥ 95%), a neutral pulse while Claude replies. Otherwise no dot.
 */
function dotTone(level: Level, warn: boolean, streaming: boolean): string | null {
  if (level === 'crit' || level === 'reached') return 'bg-danger';
  if (warn || level === 'warn') return 'bg-caution';
  if (streaming) return 'bg-ink-3';
  return null;
}

export function SidebarRows({ host }: { host: HTMLElement }) {
  const state = useStore();
  const now = useNow(15_000);
  // The chip is the most urgent limit (limits-state hero), like the badge and the pill.
  const limitsState = useLimitsState(state, now, { sessionOverride: debugSessionPct() });
  const dark = useClaudeDark(state?.settings.theme);
  const compact = useCompact(host);
  const streaming = useStreaming();
  if (!state || !state.settings.showSidebarItem) return null;

  const hero = limitsState?.hero ?? null;
  const pct = hero?.pct == null ? null : Math.round(hero.pct);
  const level: Level = hero?.level ?? 'calm';
  const issue = healthIssue(state.health);
  const warn = issue?.level === 'warn';
  const status = [
    pct !== null ? `${hero!.name.toLowerCase()} ${pct}% used` : hero?.justReset ? `${hero.name.toLowerCase()} reset, updating` : 'no limits synced yet',
    streaming ? 'Claude is replying' : null,
    warn ? issue!.title : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const tone = dotTone(level, warn, streaming);
  const dot = (extra?: string) =>
    tone && <span className={cx('block h-1.5 w-1.5 shrink-0 rounded-full', tone, streaming && 'motion-safe:animate-cu-pulse', extra)} aria-hidden="true" />;
  const title = `${STRINGS.sidebarRowTitle(status)} — open the panel`;

  return (
    <div className="cu-root" data-theme={dark ? 'dark' : 'light'} style={{ height: '100%' }}>
      {/* One flex row: icon | product name | spacer | chip. Our own layout, none of Claude's classes. */}
      <button
        type="button"
        onClick={() => bus.emit('toggle-panel')}
        title={title}
        aria-label={`${STRINGS.sidebarRowTitle(status)}. Open the panel`}
        className="flex w-full select-none items-center overflow-hidden text-left transition-colors duration-150 hover:bg-line/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line/30"
        style={rowStyle}
      >
        <span className="relative flex shrink-0 items-center justify-center [&>svg]:h-full [&>svg]:w-full" style={iconBox} aria-hidden="true">
          <PulseIcon strokeWidth={1.6} />
          {/* Icon-only rail: one icon; the % is in the tooltip, the dot only when relevant. */}
          {compact && dot('absolute -right-1 -top-1 ring-2 ring-surface')}
        </span>
        {!compact && (
          <>
            <span className="min-w-0 truncate whitespace-nowrap">{STRINGS.sidebarRow}</span>
            <span className="flex-1" aria-hidden="true" />
            <span className="flex shrink-0 items-center gap-1.5" aria-hidden="true">
              {pct !== null && (
                <span data-cu-chip="" className={cx('cu-num rounded-full px-1.5 py-px text-2xs font-medium', chipTone(level))}>
                  {pct}%
                </span>
              )}
              {dot()}
            </span>
          </>
        )}
      </button>
    </div>
  );
}
