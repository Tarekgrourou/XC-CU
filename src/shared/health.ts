import { LIMITS_FAILURES_TO_WARN, STREAM_FAILURES_TO_WARN } from './constants';
import type { LimitsSnapshot, SyncHealth } from './types';

/**
 * What the user can do about an issue (SPEC: every health notice gets a next action). Each surface
 * words it itself (healthActionLabel): inside claude.ai never "Open claude.ai" (HANDOFF §2 rule 9).
 */
export type HealthAction = 'sign-in' | 'reload' | 'refresh' | 'usage-page';

export interface HealthIssue {
  /** `info` = nothing is broken (e.g. signed out); `warn` = Claude probably changed something. */
  level: 'info' | 'warn';
  title: string;
  detail: string;
  action: HealthAction;
}

/** Where the notice shows: the panel on claude.ai, or the toolbar popup. */
export type HealthPlace = 'panel' | 'popup';

/**
 * The button text. The popup can only act through a claude.ai tab, so with none open every action
 * becomes "Open claude.ai" (except Claude's usage page, which opens directly).
 */
export function healthActionLabel(action: HealthAction, place: HealthPlace, claudeTabOpen = true): string {
  if (action === 'usage-page') return "Open Claude's usage page";
  if (place === 'panel') {
    if (action === 'sign-in') return 'Sign in';
    if (action === 'reload') return 'Reload this page';
    return 'Try again';
  }
  if (action === 'sign-in' || !claudeTabOpen) return 'Open claude.ai';
  return action === 'reload' ? 'Reload claude.ai' : 'Try again';
}

/** Every notice to show, problems (warn) before information, otherwise in the given order. */
export function orderIssues(list: Array<HealthIssue | null>): HealthIssue[] {
  const present = list.filter((i): i is HealthIssue => i !== null);
  return [...present.filter((i) => i.level === 'warn'), ...present.filter((i) => i.level !== 'warn')];
}

/** Limits couldn't be read LIMITS_FAILURES_TO_WARN times in a row since the last good read. */
export function limitsUnreadable(health: SyncHealth): boolean {
  const { limits } = health;
  return limits.failures >= LIMITS_FAILURES_TO_WARN && (limits.okAt === null || (limits.failAt ?? 0) > limits.okAt);
}

/** The single most important problem to show, or null when everything is being read fine. */
export function healthIssue(health: SyncHealth): HealthIssue | null {
  const { limits, stream } = health;
  const limitsDown = limitsUnreadable(health);

  if (limitsDown) {
    switch (limits.reason) {
      case 'signed-out':
        return { level: 'info', title: 'Signed out of Claude', detail: 'Sign in to claude.ai to sync your limits.', action: 'sign-in' };
      case 'no-org':
        return {
          level: 'warn',
          title: "Couldn't find your Claude account",
          detail: 'Limits will sync once claude.ai finishes loading. If this persists, Claude may have changed how accounts load.',
          action: 'reload',
        };
      case 'http':
        return {
          level: 'warn',
          title: "Couldn't read limits",
          detail: `Claude's usage endpoint returned an error${limits.status ? ` (HTTP ${limits.status})` : ''}. Showing the last known values.`,
          action: 'refresh',
        };
      default:
        return {
          level: 'warn',
          title: "Couldn't read limits",
          detail: "Claude's usage data changed format, so this extension may need an update. Showing the last known values.",
          action: 'refresh',
        };
    }
  }

  if (stream.failures >= STREAM_FAILURES_TO_WARN) {
    return {
      level: 'warn',
      title: "Messages aren't being counted",
      detail: "Claude's reply format changed, so activity and token stats may be incomplete. Limits still sync.",
      action: 'reload',
    };
  }
  return null;
}

/** Claude reported a model-specific limit we couldn't read: Settings → Usage would show more than we do. */
export function modelLimitIssue(limits: LimitsSnapshot | null): HealthIssue | null {
  if (!limits?.modelKeysUnparsed?.length) return null;
  return {
    level: 'info',
    title: "A model limit couldn't be read",
    detail: "Claude reports a model-specific limit this version doesn't understand; usage shown may be incomplete.",
    action: 'usage-page',
  };
}
