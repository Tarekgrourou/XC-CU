import { formatTokensOf } from '../../shared/format';
import { AlertIcon, CircleIcon, CompressIcon, EyeIcon, InfoIcon } from '../../ui/Icons';
import { buttonPrimary, buttonSecondary, cx } from '../../ui/primitives';
import { contextInfoText, contextPressure, continueIsPrimary, type Pressure, type PressureLevel, type StatusTone } from './pressure';
import type { ChatCost } from './useChatCost';

/** Neutral for progress, mustard for warning, red for critical — the same on every surface. */
export const TONE_BG: Record<StatusTone, string> = {
  neutral: 'bg-meter',
  caution: 'bg-caution',
  danger: 'bg-danger',
};
export const TONE_TEXT: Record<StatusTone, string> = {
  neutral: 'text-ink-2',
  caution: 'text-caution',
  danger: 'text-danger',
};
const TONE_CHIP: Record<StatusTone, string> = {
  neutral: 'bg-line/10 text-ink-2',
  caution: 'bg-caution/15 text-caution',
  danger: 'bg-danger/15 text-danger',
};

/** Status is never color alone: each level has its own icon and label. */
export function PressureIcon({ level, size = 16, className }: { level: PressureLevel; size?: number; className?: string }) {
  const Icon = { fresh: CircleIcon, growing: EyeIcon, heavy: CompressIcon, 'near-limit': AlertIcon }[level];
  return <Icon size={size} className={className} />;
}

/** "Fresh", "Growing", "Heavy" or "Near limit", with its icon. */
export function StatusChip({ pressure }: { pressure: Pressure }) {
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-medium', TONE_CHIP[pressure.tone])}>
      <PressureIcon level={pressure.level} size={12} />
      {pressure.label}
    </span>
  );
}

/** Bar with ticks at the 50/75/90% boundaries. */
export function PressureBar({ pressure }: { pressure: Pressure }) {
  return (
    <div
      className="relative h-1.5 w-full overflow-hidden rounded-full bg-line/10"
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

/** The "what this number means" tooltip: estimate, what it excludes, which window is assumed. */
export function ContextInfo({ cost }: { cost: ChatCost }) {
  const text = contextInfoText(cost.window, cost.unmeasuredFiles);
  return (
    <span className="cursor-help text-ink-3 hover:text-ink" title={text} aria-label={text} role="img">
      <InfoIcon size={13} />
    </span>
  );
}

/** Off a conversation page (new chat, project, settings…): one quiet line, nothing to measure yet. */
export function NoChatContextCard({ kind }: { kind: 'new' | 'project' | 'other' }) {
  return (
    <p className="rounded-lg bg-surface-2 px-3 py-2 text-2xs text-ink-3" aria-label="Context">
      {kind === 'new' ? 'New chat — context health appears after the first reply.' : 'Open a chat to see its context health.'}
    </p>
  );
}

/**
 * Context for the open chat: status chip, "~144K / 200K", and one "Continue in new chat"
 * button — the view's primary action only from Heavy upward, secondary below that.
 */
export function ContextHealthCard({ cost, onContinue }: { cost: ChatCost; onContinue?: () => void }) {
  if (cost.contextTokens === null) {
    return (
      <section className="rounded-xl border border-line/10 bg-surface-2 p-3" aria-label="Context">
        <h3 className="flex items-center justify-between text-xs font-medium text-ink-3">
          Context <ContextInfo cost={cost} />
        </h3>
        <p className="mt-1 text-2xs text-ink-3">Measuring this chat… send a message if this doesn't update.</p>
      </section>
    );
  }
  const p = contextPressure(cost.contextTokens, cost.window.tokens);
  return (
    <section className="space-y-2 rounded-xl border border-line/10 bg-surface-2 p-3" aria-label="Context for this chat">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2">
          <h3 className="text-xs font-medium text-ink-3">Context</h3>
          <StatusChip pressure={p} />
        </span>
        <ContextInfo cost={cost} />
      </div>
      <div className="cu-num text-base font-semibold text-ink">
        {formatTokensOf(p.tokens, p.max)} <span className="text-xs font-normal text-ink-3">tokens</span>
      </div>
      <PressureBar pressure={p} />
      {p.recommendation && <p className={cx('text-2xs', TONE_TEXT[p.tone])}>{p.recommendation}</p>}
      {cost.unmeasuredFiles > 0 && (
        <p className="text-2xs text-ink-3">
          + {cost.unmeasuredFiles} file{cost.unmeasuredFiles === 1 ? '' : 's'} not measured (images, PDFs)
        </p>
      )}
      {onContinue && (
        <button type="button" onClick={onContinue} className={cx('w-full', continueIsPrimary(p.level) ? buttonPrimary : buttonSecondary)}>
          <CompressIcon size={14} /> Continue in new chat
        </button>
      )}
    </section>
  );
}
