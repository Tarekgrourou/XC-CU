/* Our one row in Claude's left sidebar, right after Claude's main navigation (HANDOFF §4; board
 * Light "Sidebar row · expanded and rail"): the pulse icon, the product name (BRAND.shortName) and
 * a chip — the corner pill shrunk (.xc-chip: "22%", "Wk 84%", amber / red with the head). On an
 * icon-only rail: the icon alone, with a dot only when something needs attention.
 * Clicking the row opens (or closes) the panel. No selected-item background. Rendered in its own
 * shadow root; geometry and type come from a real Claude nav row via CSS variables set by
 * claudeDom.placeSidebarHost (registered as the 'sidebarRow' surface in mountSurfaces.tsx).
 * Words and tone come from the panel view model, so row, pill, panel and badge agree. */

import { useEffect, useState, type CSSProperties } from 'react';
import { STRINGS } from '../shared/brand';
import { useLimitsState, useNow, useOnline, useStore } from '../ui/hooks';
import { cx } from '../ui/primitives';
import { XcIcon } from '../ui/XcIcon';
import { bus } from './bus';
import { debugSessionPct } from './debug';
import { panelView, type PanelView } from './panelView';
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

const TONE: Record<PanelView['head']['tone'], string> = { calm: '', hollow: '', warn: 'is-warn', crit: 'is-crit' };

export function SidebarRows({ host }: { host: HTMLElement }) {
  const state = useStore();
  const now = useNow(15_000);
  const online = useOnline();
  // The same limits state and view model as the badge, the pill and the panel.
  const limitsState = useLimitsState(state, now, { sessionOverride: debugSessionPct() });
  const dark = useClaudeDark(state?.settings.theme);
  const compact = useCompact(host);
  if (!state || !state.settings.showSidebarItem) return null;

  const view = panelView({
    ls: limitsState,
    limits: state.limits,
    health: state.health,
    failingSurfaces: [],
    online,
    now,
    features: { contextMeter: false, paceIndicator: true, replyCost: false },
    trackingEnabled: state.settings.trackingEnabled,
    chat: { page: 'other', tokens: null, window: 0 },
  });
  const tone = TONE[view.head.tone];
  /** the rail shows a dot only when something needs attention */
  const attention = view.head.tone === 'warn' || view.head.tone === 'crit';
  const status = view.head.text;

  return (
    <div className="cu-root" data-theme={dark ? 'dark' : 'light'} style={{ height: '100%' }}>
      {/* One flex row: icon | product name | spacer | chip. Our own layout, none of Claude's classes. */}
      <button
        type="button"
        onClick={() => bus.emit('toggle-panel')}
        title={`${STRINGS.sidebarRowTitle(status)} — open the panel`}
        aria-label={`${STRINGS.sidebarRowTitle(status)}. Open the panel`}
        className="cu-sb-row flex w-full select-none items-center overflow-hidden text-left"
        style={rowStyle}
      >
        <span className="relative flex shrink-0 items-center justify-center [&>svg]:h-full [&>svg]:w-full" style={iconBox} aria-hidden="true">
          <XcIcon name="pulse" />
          {compact && attention && <span className={cx('cu-rail-dot', tone)} />}
        </span>
        {!compact && (
          <>
            <span className="min-w-0 truncate whitespace-nowrap">{STRINGS.sidebarRow}</span>
            <span className="flex-1" aria-hidden="true" />
            {view.chip !== null && (
              <span data-cu-chip="" className={cx('xc-chip cu-num', tone)} aria-hidden="true">
                <span className="xc-dot" />
                {view.chip}
              </span>
            )}
          </>
        )}
      </button>
    </div>
  );
}
