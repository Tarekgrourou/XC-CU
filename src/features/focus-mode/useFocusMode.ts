/* Focus Mode keeps the panel out of the way of the conversation.
 *
 *   normal     today's behavior (pill or panel) — Focus Mode off, or before the first reply
 *   streaming  Claude is replying: everything collapses to a small brain icon
 *   hidden     reply finished: nothing but a faint handle at the screen edge
 *   peek       pointer lingered at that edge (or an explicit open): the panel slides in,
 *              and hides again after `autoHideMs` without interaction
 *
 * "Always show" keeps the collapse-while-streaming but returns to `normal` afterwards. */

import { useCallback, useEffect, useRef, useState } from 'react';
import { bus } from '../../content/bus';

export type FocusPhase = 'normal' | 'streaming' | 'hidden' | 'peek';
export type Side = 'left' | 'right';

/** Width of the reveal zone at the screen edge, and how long the pointer must rest there. */
const EDGE_PX = 14;
const DWELL_MS = 180;
/** Vertical reach of the zone around the widget's anchor (keeps the rest of the edge, e.g. scrollbars, free). */
const BAND_ABOVE = 260;
const BAND_BELOW = 60;

export interface FocusOptions {
  enabled: boolean;
  alwaysShow: boolean;
  autoHideMs: number;
  side: Side;
  /** viewport y of the widget's bottom edge */
  anchorY: number;
}

export function useFocusMode({ enabled, alwaysShow, autoHideMs, side, anchorY }: FocusOptions) {
  const [phase, setPhase] = useState<FocusPhase>('normal');
  const streams = useRef(0);
  const timer = useRef(0);
  const inside = useRef(false);

  const clear = () => window.clearTimeout(timer.current);
  const arm = useCallback(() => {
    clear();
    if (inside.current) return;
    timer.current = window.setTimeout(() => setPhase((p) => (p === 'peek' ? 'hidden' : p)), autoHideMs);
  }, [autoHideMs]);

  // Stream events from the page interceptor.
  useEffect(() => {
    if (!enabled) {
      streams.current = 0;
      setPhase('normal');
      return;
    }
    return bus.on('stream', ({ state }) => {
      if (state === 'start') {
        streams.current += 1;
        clear();
        setPhase('streaming');
      } else {
        streams.current = Math.max(0, streams.current - 1);
        if (streams.current === 0) setPhase(alwaysShow ? 'normal' : 'hidden');
      }
    });
  }, [enabled, alwaysShow]);

  // Reveal on edge hover — a passive listener, so no overlay ever blocks Claude's UI.
  useEffect(() => {
    if (phase !== 'hidden') return;
    let since = 0;
    const onMove = (e: MouseEvent) => {
      const atEdge = side === 'right' ? e.clientX >= window.innerWidth - EDGE_PX : e.clientX <= EDGE_PX;
      const inBand = e.clientY >= anchorY - BAND_ABOVE && e.clientY <= anchorY + BAND_BELOW;
      if (!atEdge || !inBand) {
        since = 0;
        return;
      }
      since ||= performance.now();
      if (performance.now() - since >= DWELL_MS) {
        setPhase('peek');
        arm();
      }
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    return () => window.removeEventListener('mousemove', onMove);
  }, [phase, side, anchorY, arm]);

  useEffect(() => clear, []);

  /** Explicit open (sidebar item, brain icon, keyboard): behaves like a peek. */
  const reveal = useCallback(() => {
    if (!enabled || phase === 'normal') return false;
    setPhase('peek');
    arm();
    return true;
  }, [enabled, phase, arm]);

  /** Collapse/Escape while focused: tuck away instead of showing the pill. */
  const hide = useCallback(() => {
    if (!enabled || phase === 'normal') return false;
    clear();
    setPhase(alwaysShow ? 'normal' : 'hidden');
    return true;
  }, [enabled, phase, alwaysShow]);

  const bind = {
    onPointerEnter: () => {
      inside.current = true;
      clear();
    },
    onPointerLeave: () => {
      inside.current = false;
      if (phase === 'peek') arm();
    },
    onFocusCapture: () => clear(),
    onKeyDownCapture: () => phase === 'peek' && arm(),
  };

  return { phase, reveal, hide, bind };
}
