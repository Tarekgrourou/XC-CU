/* Every place the extension shows usage, declared once. Each surface has an id, a name the
 * user sees in notices, an enabled state read from settings, and a fallback for when its
 * anchor on claude.ai can't be found. The content-side runtime (content/surfaces.ts) finds
 * anchors and mounts; the toolbar badge lives in the background and only declares itself.
 *
 * Safe-failure rules (shared by all surfaces):
 *  - anchor missing → render nothing (never in a wrong place)
 *  - re-checked on DOM changes through one throttled observer
 *  - mounting is idempotent (never duplicates)
 *  - a surface whose anchor should be there but keeps failing is reported to the
 *    "Needs attention" notice by name; everything else keeps working. */

import type { HealthIssue } from './health';
import type { Settings } from './types';

export type SurfaceId = 'badge' | 'sidebarRow' | 'pill' | 'panel' | 'composerLine';

export type SurfaceState =
  /** shown */
  | 'mounted'
  /** turned off in settings */
  | 'disabled'
  /** this page has no place for it (e.g. no composer on a settings page): not an error */
  | 'not-here'
  /** the page should have its anchor but it wasn't found */
  | 'anchor-missing'
  /** an anchor candidate was found but didn't look right, so nothing was mounted */
  | 'invalid'
  /** mounted, but not enough room to show anything */
  | 'no-room';

export interface SurfaceMeta {
  id: SurfaceId;
  label: string;
  enabled: (s: Settings) => boolean;
  /** what happens when the anchor is missing */
  fallback: string;
}

export const SURFACES: SurfaceMeta[] = [
  { id: 'badge', label: 'Toolbar badge', enabled: (s) => s.showBadge, fallback: 'Chrome always has the toolbar icon' },
  { id: 'sidebarRow', label: 'Sidebar row', enabled: (s) => s.showSidebarItem, fallback: 'Nothing; the corner pill takes over when the composer line is not showing either' },
  { id: 'pill', label: 'Corner pill', enabled: () => true, fallback: 'On the page body; only when neither the sidebar row nor the composer line shows' },
  { id: 'panel', label: 'Panel', enabled: () => true, fallback: 'Always on the page body' },
  { id: 'composerLine', label: 'Composer line', enabled: (s) => s.composerLine, fallback: 'Nothing; the corner pill takes over when the sidebar row is not showing either' },
];

export const surfaceLabel = (id: SurfaceId) => SURFACES.find((s) => s.id === id)?.label ?? id;

export interface SurfaceStatus {
  id: SurfaceId;
  state: SurfaceState;
  /** the anchor has been missing or invalid (where it should exist) for long enough to report */
  failing: boolean;
  /** extra detail for the debug view */
  note?: string;
}

/** A failing anchor is reported only after this long, so a page still rendering isn't "broken". */
export const SURFACE_FAIL_AFTER_MS = 5_000;

/** The "Needs attention" notice for failing surfaces, or null. */
export function surfaceIssue(statuses: SurfaceStatus[]): HealthIssue | null {
  return surfaceIssueFor(statuses.filter((s) => s.failing).map((s) => s.id));
}

/** The same notice from failing surface ids (the popup reads them from cu.surfaceHealth). */
export function surfaceIssueFor(ids: SurfaceId[]): HealthIssue | null {
  const failing = SURFACES.filter((s) => ids.includes(s.id));
  if (!failing.length) return null;
  const names = failing.map((s) => s.label);
  return {
    level: 'warn',
    title: `${names.join(', ')} unavailable: Claude's page layout changed`,
    detail: "It stays hidden rather than appearing in the wrong place. Everything else keeps working; an update to this extension will bring it back.",
    action: 'reload',
  };
}

/** Failing surfaces per claude.ai tab (cu.surfaceHealth; written by the background, per tab id). */
export type SurfaceHealth = Record<string, { failing: SurfaceId[]; at: number }>;

/** A tab reported its failing surfaces: an empty list removes the tab. */
export function nextSurfaceHealth(prev: SurfaceHealth, tabId: number, failing: SurfaceId[], now: number): SurfaceHealth {
  const next = { ...prev };
  const known = SURFACES.map((s) => s.id).filter((id) => failing.includes(id));
  if (known.length) next[String(tabId)] = { failing: known, at: now };
  else delete next[String(tabId)];
  return next;
}

/** A tab closed or left claude.ai. */
export function dropSurfaceTab(prev: SurfaceHealth, tabId: number): SurfaceHealth {
  if (!(String(tabId) in prev)) return prev;
  const next = { ...prev };
  delete next[String(tabId)];
  return next;
}

/** Surfaces failing in a claude.ai tab that is still open (`openTabIds`: tabs on claude.ai now). */
export function failingSurfaces(health: SurfaceHealth, openTabIds: number[]): SurfaceId[] {
  const open = new Set(openTabIds.map(String));
  const all = new Set(Object.entries(health).flatMap(([tab, t]) => (open.has(tab) ? t.failing : [])));
  return SURFACES.map((s) => s.id).filter((id) => all.has(id));
}

// ---- composer line: what fits --------------------------------------------------------

/** The board widths describe the whole composer row. Its actual free gap can be much smaller. */
export const COMPOSER_MIN_PX = 220;
export const LINE_FORMS = ['full', 'link', 'untimed', 'compact', 'label'] as const;
export type LineForm = (typeof LINE_FORMS)[number];
export type LineWidths = Readonly<Record<LineForm, number>>;

export function fitComposerLine(widths: LineWidths, available: number, rowWidth: number, hasChatLink = true): LineForm | 'none' {
  if (rowWidth < COMPOSER_MIN_PX) return 'none';
  if ((!hasChatLink || rowWidth > 460) && widths.full <= available) return 'full';
  if (rowWidth > 340 && widths.link <= available) return 'link';
  if ((!hasChatLink || rowWidth > 260) && widths.untimed <= available) return 'untimed';
  if (widths.compact <= available) return 'compact';
  return widths.label <= available ? 'label' : 'none';
}

export function composerLineCopy(line: { label: string; time: string; chat: string | null; continueLink?: boolean }, form: LineForm) {
  const short = form === 'compact' || form === 'label';
  const used = !short && line.label.endsWith('%') ? ' used' : '';
  const timed = form === 'full' || form === 'link';
  const when = timed && line.time ? ` · ${line.time}` : '';
  const link = (line.chat || line.continueLink) && form !== 'label' ? (short ? 'Continue' : 'Continue in new chat') : null;
  return { chip: line.label + used + when, chat: form === 'full' ? line.chat : null, link };
}

// ---- composer line: where it goes ----------------------------------------------------

export interface Interval {
  left: number;
  right: number;
}

/**
 * The widest free horizontal gap in a row, given the boxes already in it (Claude's buttons,
 * disclaimer, model selector), keeping `pad` px clear of each. Null when nothing is free.
 */
export function largestGap(row: Interval, occupied: Interval[], pad = 8): Interval | null {
  const boxes = occupied
    .filter((b) => b.right > row.left && b.left < row.right && b.right > b.left)
    .map((b) => ({ left: b.left - pad, right: b.right + pad }))
    .sort((a, b) => a.left - b.left);
  let best: Interval | null = null;
  let cursor = row.left;
  for (const b of [...boxes, { left: row.right, right: row.right }]) {
    if (b.left > cursor) {
      const gap = { left: cursor, right: Math.min(b.left, row.right) };
      if (!best || gap.right - gap.left > best.right - best.left) best = gap;
    }
    cursor = Math.max(cursor, b.right);
  }
  return best && best.right - best.left > 0 ? best : null;
}

export interface Rect extends Interval {
  top: number;
  bottom: number;
}

/**
 * Does this row look like the footer under the composer? Below the editor, about as wide as
 * the composer, one line tall, and holding the model selector. If not, nothing is mounted.
 */
export function validateComposerRow(row: Rect, editor: Rect, composerWidth: number, hasModelSelector: boolean): string | null {
  if (!hasModelSelector) return 'no model selector in the row';
  if (row.top < editor.bottom - 4) return 'row is not below the editor';
  if (row.top - editor.bottom > 160) return 'row is too far below the editor';
  const h = row.bottom - row.top;
  if (h < 16 || h > 64) return 'row is not one line tall';
  if (row.right - row.left < composerWidth * 0.6) return 'row is narrower than the composer';
  return null;
}
