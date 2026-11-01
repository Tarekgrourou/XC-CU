/* Focus Mode keeps the panel out of the way of the conversation.
 *
 *   normal     today's behavior (pill or panel) — Focus Mode off, or before the first reply
 *   streaming  Claude is replying: everything collapses to a small brain icon
 *   hidden     reply finished: only a small handle tab where the panel was (FocusHandle)
 *   peek       the handle was hovered or clicked (or an explicit open): the panel slides in,
 *              and hides again after `autoHideMs` without interaction
 *
 * There is deliberately no invisible hover zone at the screen edge: it collided with
 * the page's scrollbar.
 *
 * "Always show" keeps the collapse-while-streaming but returns to `normal` afterwards. */

import { useCallback, useEffect, useRef, useState } from 'react';
import { bus } from '../../content/bus';

export type FocusPhase = 'normal' | 'streaming' | 'hidden' | 'peek';
export type { Side } from './handle';

export interface FocusOptions {
  enabled: boolean;
  alwaysShow: boolean;
  autoHideMs: number;
}

export function useFocusMode({ enabled, alwaysShow, autoHideMs }: FocusOptions) {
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

  useEffect(() => clear, []);

  /** Open from the handle, the brain icon, the sidebar or the keyboard: a peek that auto-hides. */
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
