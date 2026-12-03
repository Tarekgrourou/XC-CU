/* The corner pill (HANDOFF §4, §2 rule 5; board System "One object, three sizes"). Shown only
 * when no sidebar row and no composer line can show (placement.ts cornerPillShown). At rest:
 * the hero's number and time ("22% · 2h 49m"). On hover or focus it grows left in 150 ms into
 * the head — the panel's own status sentence plus an open button; leaving shrinks it back after
 * a short delay. Click opens the panel. Words and tone come from the panel view model. */

import { useEffect, useRef, useState } from 'react';
import { STRINGS } from '../shared/brand';
import { cx } from '../ui/primitives';
import { XcIcon } from '../ui/XcIcon';
import type { PanelView } from './panelView';

/** How long the head stays after the pointer or focus leaves (board: "after the auto-hide delay"). */
export const PILL_SHRINK_DELAY_MS = 1_200;

const TONE: Record<PanelView['head']['tone'], string> = { calm: '', warn: 'is-warn', crit: 'is-crit', hollow: 'is-hollow' };

export function CornerPill({ view, onOpen }: { view: Pick<PanelView, 'head' | 'glance'>; onOpen: () => void }) {
  const [grown, setGrown] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const grow = () => {
    window.clearTimeout(timer.current);
    setGrown(true);
  };
  const shrinkLater = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setGrown(false), PILL_SHRINK_DELAY_MS);
  };
  const tone = TONE[view.head.tone];

  return (
    <button
      type="button"
      onClick={onOpen}
      onPointerEnter={grow}
      onPointerLeave={shrinkLater}
      onFocus={grow}
      onBlur={shrinkLater}
      aria-label={STRINGS.pillLabel(view.head.text)}
      className={cx(grown ? 'xc-head cu-pill-head' : 'xc-pill cu-pill', tone)}
    >
      <span className="xc-dot" aria-hidden="true" />
      {grown ? (
        <>
          <span className="xc-text">{view.head.text}</span>
          <span className="cu-pill-open" aria-hidden="true">
            <XcIcon name="chevron-up" size={14} />
          </span>
        </>
      ) : (
        <span className="cu-num">{view.glance}</span>
      )}
    </button>
  );
}
