import { LIMITS_FAILURES_TO_WARN, STREAM_FAILURES_TO_WARN } from './constants';
import type { SyncHealth } from './types';

export interface HealthIssue {
  /** `info` = nothing is broken (e.g. signed out); `warn` = Claude probably changed something. */
  level: 'info' | 'warn';
  title: string;
  detail: string;
}

/** The single most important problem to show, or null when everything is being read fine. */
export function healthIssue(health: SyncHealth): HealthIssue | null {
  const { limits, stream } = health;
  const limitsDown = limits.failures >= LIMITS_FAILURES_TO_WARN && (limits.okAt === null || (limits.failAt ?? 0) > limits.okAt);

  if (limitsDown) {
    switch (limits.reason) {
      case 'signed-out':
        return { level: 'info', title: 'Signed out of Claude', detail: 'Sign in to claude.ai to sync your limits.' };
      case 'no-org':
        return {
          level: 'warn',
          title: "Couldn't find your Claude account",
          detail: 'Limits will sync once claude.ai finishes loading. If this persists, Claude may have changed how accounts load.',
        };
      case 'http':
        return {
          level: 'warn',
          title: "Couldn't read limits",
          detail: `Claude's usage endpoint returned an error${limits.status ? ` (HTTP ${limits.status})` : ''}. Showing the last known values.`,
        };
      default:
        return {
          level: 'warn',
          title: "Couldn't read limits",
          detail: "Claude's usage data changed format, so this extension may need an update. Showing the last known values.",
        };
    }
  }

  if (stream.failures >= STREAM_FAILURES_TO_WARN) {
    return {
      level: 'warn',
      title: "Messages aren't being counted",
      detail: "Claude's reply format changed, so activity and token stats may be incomplete. Limits still sync.",
    };
  }
  return null;
}
