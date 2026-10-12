import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { BrainIcon } from '../../ui/Icons';
import { cx } from '../../ui/primitives';
import type { Side } from './useFocusMode';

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

/** The only trace of the panel while hidden: a faint handle where it will slide in from. */
export function EdgeHandle({ side, anchorY }: { side: Side; anchorY: number }) {
  const style: CSSProperties = { top: Math.max(8, anchorY - 60), [side]: 2 };
  return (
    <span
      aria-hidden="true"
      className={cx('pointer-events-none fixed z-[2147483000] h-10 w-1 animate-cu-fade rounded-full bg-line/25')}
      style={style}
    />
  );
}
