import type { ReactNode } from 'react';
import { usageLevel, nearLimit } from '../shared/display';
import { familyColor, familyLabel } from '../shared/models';
import type { ModelFamily } from '../shared/types';

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/**
 * Colour meanings, everywhere: neutral for progress, mustard for warning only (from the "Near limit"
 * threshold, default 80%), red for critical only (95%). Clay is reserved for primary buttons and the brand mark.
 */
export function meterTone(pct: number): string {
  const level = usageLevel(pct, nearLimit());
  return level === 'danger' ? 'bg-danger' : level === 'warn' ? 'bg-caution' : 'bg-meter';
}

/** Text colour for a usage percentage, same thresholds as meterTone. */
export function pctTextTone(pct: number): string {
  const level = usageLevel(pct, nearLimit());
  return level === 'danger' ? 'text-danger' : level === 'warn' ? 'text-caution' : 'text-ink';
}

/** One primary action per view: clay fill. Everything else is `buttonSecondary`. */
export const buttonPrimary =
  'flex items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent/90';
export const buttonSecondary =
  'flex items-center justify-center gap-1.5 rounded-lg border border-line/15 px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-line/5';

export function Meter({ value, className, tone }: { value: number | null; className?: string; tone?: string }) {
  const pct = value === null ? 0 : Math.max(0, Math.min(100, value));
  return (
    <div
      className={cx('relative h-1.5 w-full overflow-hidden rounded-full bg-line/10', className)}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value === null ? undefined : Math.round(pct)}
    >
      <div
        className={cx('h-full rounded-full transition-[width,background-color] duration-700 ease-out', tone ?? meterTone(pct))}
        style={{ width: `${pct}%`, minWidth: pct > 0 ? 3 : 0 }}
      />
    </div>
  );
}

export function IconButton({
  label,
  onClick,
  children,
  active,
  className,
}: {
  label: string;
  onClick?: () => void;
  children: ReactNode;
  active?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cx(
        'inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-3 transition-colors duration-150',
        'hover:bg-line/5 hover:text-ink active:bg-line/10',
        active && 'bg-line/5 text-ink',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function SectionLabel({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-2 flex items-baseline justify-between gap-2">
      <h3 className="text-xs font-medium text-ink-3">{children}</h3>
      {right && <div className="text-2xs text-ink-3">{right}</div>}
    </div>
  );
}

export function Divider({ className }: { className?: string }) {
  return <div className={cx('h-px w-full bg-line/10', className)} />;
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section className={cx('rounded-xl border border-line/10 bg-surface p-4', className)}>{children}</section>
  );
}

export function Swatch({ family, className }: { family: ModelFamily; className?: string }) {
  return <span className={cx('inline-block h-2 w-2 shrink-0 rounded-full', className)} style={{ background: familyColor(family) }} />;
}

export function Legend({ families }: { families: ModelFamily[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {families.map((f) => (
        <li key={f} className="flex items-center gap-1.5 text-2xs text-ink-2">
          <Swatch family={f} />
          {familyLabel(f)}
        </li>
      ))}
    </ul>
  );
}

export function Tooltip({ x, y, children, align = 'center' }: { x: number; y: number; children: ReactNode; align?: 'center' | 'left' | 'right' }) {
  const shift = align === 'center' ? '-50%' : align === 'right' ? '-100%' : '0';
  return (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-20 whitespace-nowrap rounded-md bg-ink px-2 py-1.5 text-2xs text-surface shadow-pill animate-cu-fade"
      style={{ left: x, top: y, transform: `translate(${shift}, calc(-100% - 6px))` }}
    >
      {children}
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  hint,
  disabled = false,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <label className={cx('flex items-center justify-between gap-3 py-2', disabled ? 'cursor-default opacity-40' : 'cursor-pointer')}>
      <span className="min-w-0">
        <span className="block text-sm text-ink">{label}</span>
        {hint && <span className="block text-2xs text-ink-3">{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx(
          'relative h-5 w-9 shrink-0 rounded-full transition-colors duration-200',
          checked ? 'bg-accent' : 'bg-line/20',
        )}
      >
        <span
          className={cx(
            'absolute left-0 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200 ease-out',
            checked ? 'translate-x-[18px]' : 'translate-x-0.5',
          )}
        />
      </button>
    </label>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  className,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div role="tablist" className={cx('inline-flex shrink-0 rounded-lg bg-line/5 p-0.5', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          onClick={() => onChange(o.value)}
          className={cx(
            'whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-all duration-150',
            o.value === value ? 'bg-surface text-ink shadow-pill' : 'text-ink-3 hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
