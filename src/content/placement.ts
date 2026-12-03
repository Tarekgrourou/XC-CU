/* Pure layout decisions for the sidebar row and the floating pill (unit-tested; the DOM
 * reading lives in claudeDom.ts, the rendering in SidebarRows.tsx / Widget.tsx). */

import type { PillDisplay } from '../shared/types';

// ---- sidebar row placement ---------------------------------------------------------

/** The bit of a DOM element the anchor lookup needs (an HTMLElement fits; tests use a fake). */
export interface NavNode {
  readonly children: ArrayLike<NavNode>;
  readonly parentElement: NavNode | null;
  hasAttribute(name: string): boolean;
}

/** Which lookup found the anchor (shown in the debug view). */
export type AnchorVia = 'data-nav-list' | 'aria-label' | 'plugins-link';

export interface SidebarAnchor<N extends NavNode> {
  /** Claude's navigation list */
  nav: N;
  /** the last top-level nav item (today "customize" / Plugins); our row goes right after it */
  anchor: N;
  via: AnchorVia;
}

/** The last direct child of `nav` that is a top-level nav item ([data-nav-item]); rows inside the lists never count. */
export function lastNavItem<N extends NavNode>(nav: N): N | null {
  const kids = Array.from(nav.children) as N[];
  for (let i = kids.length - 1; i >= 0; i--) if (kids[i].hasAttribute('data-nav-item')) return kids[i];
  return null;
}

/** The nav item a link sits in (closest [data-nav-item]), or null. */
export function closestNavItem<N extends NavNode>(el: N | null): N | null {
  for (let n: NavNode | null = el; n; n = n.parentElement) if (n.hasAttribute('data-nav-item')) return n as N;
  return null;
}

/**
 * Where our row goes, from three lookups in order: nav[data-nav-list], then
 * nav[aria-label="Navigation"] (its last direct [data-nav-item] child), then the Plugins link's
 * nav item. No anchor → null (the row stays hidden and the pill takes over).
 */
export function resolveSidebarAnchor<N extends NavNode>(found: {
  navByList: N | null;
  navByLabel: N | null;
  pluginsLink: N | null;
}): SidebarAnchor<N> | null {
  for (const [nav, via] of [
    [found.navByList, 'data-nav-list'],
    [found.navByLabel, 'aria-label'],
  ] as const) {
    const anchor = nav ? lastNavItem(nav) : null;
    if (nav && anchor) return { nav, anchor, via };
  }
  const item = closestNavItem(found.pluginsLink);
  const nav = item?.parentElement as N | null | undefined;
  return item && nav ? { nav, anchor: item, via: 'plugins-link' } : null;
}

/** A nav at least this wide is a pinned-open sidebar (full rows); narrower is the icon rail. */
export const EXPANDED_SIDEBAR_PX = 120;

export type SidebarState = 'expanded' | 'collapsed' | 'none';

/** Expanded vs rail: from the navigation's own rendered width, nothing else. */
export function sidebarStateFromWidth(navWidth: number | null): SidebarState {
  if (navWidth === null) return 'none';
  return navWidth >= EXPANDED_SIDEBAR_PX ? 'expanded' : 'collapsed';
}

export interface HBox {
  left: number;
  right: number;
}

export interface SidebarPlacement {
  /** our host's previous element sibling is the anchor */
  afterAnchor: boolean;
  host: HBox & { height: number };
  anchor: { height: number };
  nav: HBox;
  /** rendered width of the % chip, 0 when there is none */
  chipWidth: number;
}

/** Below this our row can't show its content: never "valid". */
export const MIN_ROW_PX = 20;
/** Allowed height difference from the anchor row, and horizontal slack for sub-pixel layout. */
export const ROW_HEIGHT_SLACK_PX = 4;
const EDGE_SLACK_PX = 1;

/**
 * Why our row, as mounted, isn't where and how big it should be — or null when it is. A squashed
 * or misplaced row is never "valid": the caller hides it and reports the reason.
 */
export function sidebarPlacementProblem(p: SidebarPlacement): string | null {
  const w = p.host.right - p.host.left;
  if (!p.afterAnchor) return 'row is not right after the anchor';
  if (p.host.height < MIN_ROW_PX) return `row is squashed (${Math.round(p.host.height)}px high)`;
  if (Math.abs(p.host.height - p.anchor.height) > ROW_HEIGHT_SLACK_PX)
    return `row is ${Math.round(p.host.height)}px high, anchor ${Math.round(p.anchor.height)}px`;
  if (p.host.left < p.nav.left - EDGE_SLACK_PX || p.host.right > p.nav.right + EDGE_SLACK_PX) return 'row is outside the sidebar';
  if (p.chipWidth > w) return 'chip is wider than the row';
  return null;
}

// ---- floating pill ----------------------------------------------------------------

export type PillMode = 'hidden' | 'ring' | 'pill';

/**
 * What the floating pill shows, by its Display setting:
 *  - Always: the full pill.
 *  - Only near the limit: the full pill from the near-limit threshold, otherwise nothing.
 *  - On hover: a faint ring that expands on hover/focus — nothing while the pinned sidebar
 *    shows our row (it already shows the %); from the threshold the full pill, which opens by
 *    itself for a moment and then waits for a hover.
 *  - Off: nothing.
 */
export function pillMode(o: {
  mode: PillDisplay;
  /** the most urgent limit's % (limits-state hero) */
  sessionPct: number | null;
  nearLimitPct: number;
  sidebar: SidebarState;
  rowAttached: boolean;
  /** the most urgent limit needs attention (amber by % or by projection); default: % ≥ threshold */
  alert?: boolean;
}): PillMode {
  const near = o.alert ?? (o.sessionPct ?? 0) >= o.nearLimitPct;
  switch (o.mode) {
    case 'off':
      return 'hidden';
    case 'always':
      return 'pill';
    case 'near':
      return near ? 'pill' : 'hidden';
    case 'hover':
      if (near) return 'pill';
      return o.sidebar === 'expanded' && o.rowAttached ? 'hidden' : 'ring';
  }
}

// ---- right-side panel ---------------------------------------------------------------

/** rightPanelOffset's gap between Claude's side panel and our floating UI. */
export const RIGHT_PANEL_MARGIN = 12;

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** is, contains or sits inside the chat column; undefined when the chat column couldn't be found */
  holdsMain?: boolean;
}

/**
 * A right-side panel (artifacts, files) is a tall box that touches the viewport's right edge and
 * isn't (or doesn't contain) the chat column — so a panel dragged wider than half the window
 * still counts. Without a known chat column, it must start past the middle. Returns how far from
 * the right edge our floating UI must stay to sit left of it (panel width + margin), or 0.
 */
export function rightPanelOffset(candidates: Box[], viewport: { w: number; h: number }, margin = RIGHT_PANEL_MARGIN): number {
  let offset = 0;
  for (const b of candidates) {
    const touchesRight = viewport.w - b.right <= 2;
    const tall = b.bottom - b.top >= viewport.h * 0.6;
    const beside = b.holdsMain === undefined ? b.left > viewport.w * 0.45 : !b.holdsMain && b.left > viewport.w * 0.2;
    if (touchesRight && tall && beside) offset = Math.max(offset, viewport.w - b.left + margin);
  }
  return offset;
}

// ---- the panel's place (HANDOFF §2 rule 8) ---------------------------------------------------

/** The panel sits this far from the chat area's right edge and from the viewport's edges. */
export const PANEL_EDGE_PX = 16;
/** Gap between the panel and the top of Claude's message box. */
export const PANEL_ABOVE_COMPOSER_PX = 12;
/** Below this much height the body scrolls under the head rather than shrinking further. */
export const PANEL_MIN_HEIGHT_PX = 160;

export interface PanelSpot {
  right: number;
  bottom: number;
  maxHeight: number;
}

/**
 * Right of the chat area, 16 px from its edge (left of Claude's side panel when one is open), just
 * above the message box — the same place wherever it was opened from. It never reaches down over
 * the message box or the model selector under it; without a message box on screen it sits 16 px
 * from the bottom. `rightOffset` is rightPanelOffset's result (0 = no side panel).
 */
export function panelSpot(o: { viewport: { w: number; h: number }; rightOffset: number; composerTop: number | null }): PanelSpot {
  const { w, h } = o.viewport;
  const sidePanel = o.rightOffset > 0 ? o.rightOffset - RIGHT_PANEL_MARGIN : 0;
  const right = Math.min(PANEL_EDGE_PX + sidePanel, Math.max(PANEL_EDGE_PX, w - 340 - PANEL_EDGE_PX));
  const composer = o.composerTop !== null && o.composerTop > 0 && o.composerTop < h ? o.composerTop : null;
  const bottom = composer === null ? PANEL_EDGE_PX : h - composer + PANEL_ABOVE_COMPOSER_PX;
  const maxHeight = Math.max(PANEL_MIN_HEIGHT_PX, h - bottom - PANEL_EDGE_PX);
  return { right, bottom, maxHeight };
}
