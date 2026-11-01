/* Geometry of the Focus mode handle: a small tab on the panel's last position. */

export type Side = 'left' | 'right';

/** Last on-screen box of the panel (or pill), in viewport coordinates. */
export interface BoxRect {
  top: number;
  left: number;
  right: number;
  bottom: number;
}

export const HANDLE_W = 6;
export const HANDLE_H = 40;
/** Keeps the tab clear of the page scrollbar and the viewport edge. */
export const EDGE_GAP = 16;

/** On the outer edge of the panel's last position (the side it slides in from), vertically centred on it. */
export function handlePosition(rect: BoxRect, side: Side, viewport: { w: number; h: number }): { left: number; top: number } {
  const centre = (rect.top + rect.bottom) / 2;
  const top = Math.min(Math.max(EDGE_GAP, centre - HANDLE_H / 2), viewport.h - HANDLE_H - EDGE_GAP);
  const x = side === 'right' ? rect.right - HANDLE_W : rect.left;
  const left = Math.min(Math.max(EDGE_GAP, x), viewport.w - HANDLE_W - EDGE_GAP);
  return { left, top };
}
