/* Pure layout decisions for the sidebar row and the floating pill (unit-tested; the DOM
 * reading lives in claudeDom.ts, the rendering in SidebarRows.tsx / Widget.tsx). */

import type { PillDisplay } from '../shared/types';

// ---- sidebar row placement ---------------------------------------------------------

export interface NavRowInfo<G> {
  /** the container the row belongs to (Claude's nav group) */
  group: G;
  /** a section header (Pinned, Recents…) or a project/chat link: the main navigation ended before it */
  boundary: boolean;
}

/**
 * Where our row goes: right after the group of the last native nav item before the first
 * section boundary. Name-free, so reordering or hiding items ("Edit sidebar…") just changes
 * which item is last. Null when there's no native item.
 */
export function insertionGroup<G>(rows: Array<NavRowInfo<G>>): G | null {
  let last: G | null = null;
  for (const r of rows) {
    if (r.boundary) break;
    last = r.group;
  }
  return last;
}

/**
 * A link into the content lists (a chat, a project, or any newer item type claude.ai adds):
 * the main navigation ended before it. Name-free: content items carry an id in their route,
 * native nav items (/new, /projects, /artifacts…) don't.
 */
const CONTENT_ROUTE = /\/(chat|project)\/|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
export function isContentHref(href: string | null): boolean {
  return CONTENT_ROUTE.test(href ?? '');
}

/** Native nav items narrower than this show icons only (a collapsed rail). */
export const ICON_ONLY_BELOW_PX = 90;
/** An aside at least this wide is a pinned-open sidebar; narrower is the collapsed rail. */
export const EXPANDED_SIDEBAR_PX = 120;

export type SidebarState = 'expanded' | 'collapsed' | 'none';

export function sidebarStateFromWidth(asideWidth: number | null): SidebarState {
  if (asideWidth === null) return 'none';
  return asideWidth >= EXPANDED_SIDEBAR_PX ? 'expanded' : 'collapsed';
}

/** Icon-only row: decided from the whole nav item's width (never one small button inside it). */
export function isIconOnly(itemWidth: number): boolean {
  return itemWidth > 0 && itemWidth < ICON_ONLY_BELOW_PX;
}

export interface SidebarAnchorCheck {
  state: SidebarState;
  /** width of the whole nav item our row goes after */
  itemWidth: number;
  /** when the item is inside a scrolling container in the sidebar: its offset from the top of
   * that container's content, and the container's visible height */
  scroller: { offsetInContent: number; clientHeight: number } | null;
}

/**
 * Why a candidate anchor can't be Claude's main navigation, or null when it can. The main nav
 * sits at the top of the sidebar, so an item below the first screenful of a scrolling list is
 * inside the chat list; and in a pinned-open sidebar, nav items are never icon-sized.
 */
export function sidebarAnchorProblem(c: SidebarAnchorCheck): string | null {
  if (c.scroller && c.scroller.offsetInContent > c.scroller.clientHeight) return 'anchor is inside the scrolling chat list';
  if (c.state === 'expanded' && isIconOnly(c.itemWidth)) return 'anchor is icon-sized in an open sidebar';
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
  sessionPct: number | null;
  nearLimitPct: number;
  sidebar: SidebarState;
  rowAttached: boolean;
}): PillMode {
  const near = (o.sessionPct ?? 0) >= o.nearLimitPct;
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
export function rightPanelOffset(candidates: Box[], viewport: { w: number; h: number }, margin = 12): number {
  let offset = 0;
  for (const b of candidates) {
    const touchesRight = viewport.w - b.right <= 2;
    const tall = b.bottom - b.top >= viewport.h * 0.6;
    const beside = b.holdsMain === undefined ? b.left > viewport.w * 0.45 : !b.holdsMain && b.left > viewport.w * 0.2;
    if (touchesRight && tall && beside) offset = Math.max(offset, viewport.w - b.left + margin);
  }
  return offset;
}
