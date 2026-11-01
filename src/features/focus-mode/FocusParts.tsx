import { useEffect, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { BrainIcon } from '../../ui/Icons';
import { HANDLE_H, HANDLE_W, handlePosition, type BoxRect, type Side } from './handle';

export type { BoxRect } from './handle';

/** Shown while Claude streams: a small, quiet icon in place of the pill/panel. */
export function FocusIcon({ onClick, onPointerDown }: { onClick: () => void; onPointerDown?: (e: ReactPointerEvent) => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      onPointerDown={onPointerDown}
      aria-label="Claude is replying — open the usage panel"
      title="Claude is replying"
      className="flex h-8 w-8 animate-cu-in items-center justify-center rounded-full border border-line/10 bg-surface text-ink-2 shadow-pill hover:text-ink"
    >
      <BrainIcon size={16} className="animate-cu-pulse" />
    </button>
  );
}

/** Invisible padding around the 6×40 tab, so it's easy to hit without being bigger on screen. */
const HIT_PAD = 6;
/** How long the pointer rests on the tab before it opens the panel (avoids accidental reveals). */
const HOVER_MS = 120;

/** While hidden, the only trace of the panel: a small muted tab. Hover or click it to reveal the panel. */
export function FocusHandle({ rect, side, onReveal }: { rect: BoxRect; side: Side; onReveal: () => void }) {
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const { left, top } = handlePosition(rect, side, { w: window.innerWidth, h: window.innerHeight });
  const style: CSSProperties = { left: left - HIT_PAD, top: top - HIT_PAD, padding: HIT_PAD };
  return (
    <button
      type="button"
      aria-label="Show the usage panel"
      title="Show the usage panel"
      onClick={() => {
        window.clearTimeout(timer.current);
        onReveal();
      }}
      onPointerEnter={() => {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(onReveal, HOVER_MS);
      }}
      onPointerLeave={() => window.clearTimeout(timer.current)}
      className="group fixed z-[2147483000] animate-cu-fade rounded-full focus-visible:outline-none"
      style={style}
    >
      <span
        className="block rounded-full bg-line/30 transition-colors duration-150 group-hover:bg-line/50 group-focus-visible:bg-accent"
        style={{ width: HANDLE_W, height: HANDLE_H }}
      />
    </button>
  );
}
