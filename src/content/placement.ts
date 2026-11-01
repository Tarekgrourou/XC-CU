/* Pure layout decisions for the sidebar row and the floating pill (unit-tested; the DOM
 * reading lives in claudeDom.ts, the rendering in SidebarRows.tsx / Widget.tsx). */

import { WARN_AT } from '../shared/constants';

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

/** Native nav items narrower than this show icons only (a collapsed rail). */
export const ICON_ONLY_BELOW_PX = 90;
/** An aside at least this wide is a pinned-open sidebar; narrower is the collapsed rail. */
export const EXPANDED_SIDEBAR_PX = 120;

export type SidebarState = 'expanded' | 'collapsed' | 'none';

export function sidebarStateFromWidth(asideWidth: number | null): SidebarState {
  if (asideWidth === null) return 'none';
  return asideWidth >= EXPANDED_SIDEBAR_PX ? 'expanded' : 'collapsed';
}

// ---- floating pill ----------------------------------------------------------------

export type PillMode = 'hidden' | 'ring' | 'pill';

/**
 * - session ≥ 80%: the full pill, always (it's worth the space)
 * - "always show the floating pill" setting: the full pill
 * - sidebar pinned open with our row in it: nothing (the row already shows the %)
 * - otherwise (collapsed sidebar, or no row): a faint ring that expands on hover/focus
 */
export function pillMode(o: { sessionPct: number | null; sidebar: SidebarState; rowAttached: boolean; alwaysShowPill: boolean }): PillMode {
  if ((o.sessionPct ?? 0) >= WARN_AT || o.alwaysShowPill) return 'pill';
  if (o.sidebar === 'expanded' && o.rowAttached) return 'hidden';
  return 'ring';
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
