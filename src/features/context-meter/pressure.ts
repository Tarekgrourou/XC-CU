import { formatCompact } from '../../shared/format';
import { DEFAULT_CONTEXT_WINDOW, type ContextWindow } from '../../shared/models';

export type PressureLevel = 'light' | 'growing' | 'heavy' | 'near-limit';

/** Colour meaning, shared by every surface: neutral progress, mustard warning, red critical. */
export type StatusTone = 'neutral' | 'caution' | 'danger';

export interface Pressure {
  level: PressureLevel;
  /** 0–100, capped */
  pct: number;
  tokens: number;
  max: number;
  /** The status name, identical on every surface: Light · Growing · Heavy · Near limit */
  label: string;
  /** One line of advice, null when there's nothing to do */
  recommendation: string | null;
  tone: StatusTone;
}

/** Light < 50% · Growing 50–75% · Heavy 75–90% · Near limit ≥ 90%. */
export function levelFor(pct: number): PressureLevel {
  if (pct >= 90) return 'near-limit';
  if (pct >= 75) return 'heavy';
  if (pct >= 50) return 'growing';
  return 'light';
}

export const PRESSURE_COPY: Record<PressureLevel, Omit<Pressure, 'level' | 'pct' | 'tokens' | 'max'>> = {
  light: { label: 'Light', recommendation: null, tone: 'neutral' },
  growing: { label: 'Growing', recommendation: null, tone: 'neutral' },
  heavy: {
    label: 'Heavy',
    recommendation: 'Continue in a new chat from a snapshot before the context fills up.',
    tone: 'caution',
  },
  'near-limit': {
    label: 'Near limit',
    recommendation: 'Claude may start forgetting early details. Continue in a new chat from a snapshot.',
    tone: 'danger',
  },
};

/** The "Continue in new chat" button is the view's primary action only from Heavy upward. */
export function continueIsPrimary(level: PressureLevel): boolean {
  return level === 'heavy' || level === 'near-limit';
}

/** Tooltip copy for any context figure. */
export function contextInfoText(window: ContextWindow, unmeasuredFiles = 0): string {
  const size = formatCompact(window.tokens);
  const which = window.known && window.model
    ? `Context window: ${size} (${window.model.label}).`
    : window.model
      ? `Context window: assumed ${size} (no window on record for ${window.model.label}).`
      : `Context window: assumed ${size} (model not detected).`;
  const files = unmeasuredFiles > 0 ? ` ${unmeasuredFiles} attached file(s) couldn't be measured.` : '';
  return `Estimate from the chat's visible text. Excludes files, images, project knowledge and system instructions.${files} ${which}`;
}

export function contextPressure(tokens: number, max = DEFAULT_CONTEXT_WINDOW): Pressure {
  const pct = max > 0 ? Math.min(100, Math.max(0, (tokens / max) * 100)) : 0;
  const level = levelFor(pct);
  return { level, pct, tokens, max, ...PRESSURE_COPY[level] };
}
