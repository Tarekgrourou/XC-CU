/* Where the context hint may go: just above Claude's composer, but never over a page heading. */

type Box = { top: number; bottom: number; left: number; right: number };

/** Height reserved for the hint (one line plus border), and clearance from headings. */
export const HINT_H = 30;
const HEADING_GAP = 6;
/** Space between the hint and the composer. */
export const HINT_OFFSET = 8;

/** Would the hint, placed just above the composer, overlap one of the page's headings? */
export function hintOverlapsHeading(composer: Pick<Box, 'top' | 'left' | 'right'>, headings: Box[]): boolean {
  const bottom = composer.top - HINT_OFFSET;
  const top = bottom - HINT_H;
  return headings.some(
    (h) => h.bottom + HEADING_GAP > top && h.top - HEADING_GAP < bottom && h.right > composer.left && h.left < composer.right,
  );
}
