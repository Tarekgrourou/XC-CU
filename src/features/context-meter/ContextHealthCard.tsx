import type { ReactNode } from 'react';
import { formatCompact } from '../../shared/format';
import { AlertIcon, CheckCircleIcon, CompressIcon, EyeIcon } from '../../ui/Icons';
import { cx } from '../../ui/primitives';
import { contextPressure, type Pressure, type PressureLevel } from './pressure';
import type { ChatCost } from './useChatCost';

export const TONE_BG: Record<Pressure['tone'], string> = {
  good: 'bg-good',
  caution: 'bg-caution',
  accent: 'bg-accent',
  danger: 'bg-danger',
};
export const TONE_TEXT: Record<Pressure['tone'], string> = {
  good: 'text-good',
  caution: 'text-caution',
  accent: 'text-accent',
  danger: 'text-danger',
};

/** Status is never color alone: each level has its own icon and label. */
export function PressureIcon({ level, size = 16, className }: { level: PressureLevel; size?: number; className?: string }) {
  const Icon = { healthy: CheckCircleIcon, monitor: EyeIcon, compress: CompressIcon, critical: AlertIcon }[level];
  return <Icon size={size} className={className} />;
}

/** Bar with ticks at the 50/75/90% boundaries. */
export function PressureBar({ pressure }: { pressure: Pressure }) {
  return (
    <div
      className="relative h-2 w-full overflow-hidden rounded-full bg-line/10"
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pressure.pct)}
      aria-label="Context used"
    >
      <div
        className={cx('h-full rounded-full transition-[width,background-color] duration-700 ease-out', TONE_BG[pressure.tone])}
        style={{ width: `${pressure.pct}%`, minWidth: pressure.pct > 0 ? 4 : 0 }}
      />
      {[50, 75, 90].map((t) => (
        <span key={t} className="absolute inset-y-0 w-[2px] bg-surface" style={{ left: `${t}%` }} aria-hidden="true" />
      ))}
    </div>
  );
}

export function ContextHealthCard({
  cost,
  onCreateSummary,
  footer,
}: {
  cost: ChatCost;
  /** omitted when the compression feature is off; the button shows once context needs attention */
  onCreateSummary?: () => void;
  footer?: ReactNode;
}) {
  if (cost.contextTokens === null) {
    return (
      <section className="rounded-xl border border-line/10 bg-surface-2 p-3">
        <h3 className="text-sm font-medium text-ink">Context</h3>
        <p className="mt-1 text-2xs text-ink-3">Measuring this chat… send a message if this doesn't update.</p>
      </section>
    );
  }
  const p = contextPressure(cost.contextTokens);
  const urgent = p.level !== 'healthy';
  return (
    <section className="space-y-2.5 rounded-xl border border-line/10 bg-surface-2 p-3" aria-label="Context health">
      <div className="flex items-center justify-between gap-2">
        <h3 className={cx('flex items-center gap-1.5 text-sm font-semibold', TONE_TEXT[p.tone])}>
          <PressureIcon level={p.level} />
          {p.title}
        </h3>
        <span className="cu-num text-xs text-ink-2">{Math.round(p.pct)}% used</span>
      </div>
      <div className="cu-num text-base font-semibold text-ink">
        {formatCompact(p.tokens)} <span className="text-sm font-normal text-ink-3">/ {formatCompact(p.max)} tokens</span>
      </div>
      <PressureBar pressure={p} />
      <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-xs">
        <dt className="text-ink-3">Status</dt>
        <dd className="text-ink">{p.status}</dd>
        {p.recommendation && (
          <>
            <dt className="text-ink-3">Next</dt>
            <dd className="text-ink">{p.recommendation}</dd>
          </>
        )}
      </dl>
      <p className="text-2xs text-ink-3">
        Each reply re-reads <span className="cu-num">~{formatCompact(p.tokens)}</span> tokens
        {cost.replies ? ` · ${cost.replies} repl${cost.replies === 1 ? 'y' : 'ies'} · ~${formatCompact(cost.totalTokens)} so far` : ''}
      </p>
      {onCreateSummary && urgent && (
        <button
          type="button"
          onClick={onCreateSummary}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent/90"
        >
          <CompressIcon size={14} /> Create Summary
        </button>
      )}
      {footer}
    </section>
  );
}
