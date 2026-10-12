import { CONTEXT_WINDOW_TOKENS } from '../../shared/constants';

export type PressureLevel = 'healthy' | 'monitor' | 'compress' | 'critical';

export interface Pressure {
  level: PressureLevel;
  /** 0–100, capped */
  pct: number;
  tokens: number;
  max: number;
  title: string;
  /** "Status: …" line */
  status: string;
  /** "Recommendation: …" line, null when there's nothing to do */
  recommendation: string | null;
  /** Tailwind color token for bars and the status dot */
  tone: 'good' | 'caution' | 'accent' | 'danger';
}

/** 0–50% healthy · 50–75% monitor · 75–90% compress soon · 90%+ critical. */
export function levelFor(pct: number): PressureLevel {
  if (pct >= 90) return 'critical';
  if (pct >= 75) return 'compress';
  if (pct >= 50) return 'monitor';
  return 'healthy';
}

const COPY: Record<PressureLevel, Omit<Pressure, 'level' | 'pct' | 'tokens' | 'max'>> = {
  healthy: { title: 'Context healthy', status: 'Safe to continue', recommendation: null, tone: 'good' },
  monitor: {
    title: 'Context getting large',
    status: 'Monitor',
    recommendation: 'Create a conversation checkpoint',
    tone: 'caution',
  },
  compress: {
    title: 'Compress soon',
    status: 'Compress soon',
    recommendation: 'Create a summary and continue in a new chat before context fills up',
    tone: 'accent',
  },
  critical: {
    title: 'Context critical',
    status: 'Critical',
    recommendation: 'Claude may start forgetting early details — continue from a summary in a new chat',
    tone: 'danger',
  },
};

export function contextPressure(tokens: number, max = CONTEXT_WINDOW_TOKENS): Pressure {
  const pct = max > 0 ? Math.min(100, Math.max(0, (tokens / max) * 100)) : 0;
  const level = levelFor(pct);
  return { level, pct, tokens, max, ...COPY[level] };
}
