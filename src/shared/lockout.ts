import { formatDuration } from './format';
import { formatClock, type LimitsState } from './limits-state';
import type { Route } from './scope';

/** Claude sometimes reports a slightly different reset time for one limit window. */
export function matchesReset(a: number, b: number): boolean {
  return Math.abs(a - b) < 30 * 60_000;
}

export interface ResetReminder {
  key: string;
  name: string;
  resetsAt: number;
  tabId?: number;
}

export type ResetReminders = Record<string, ResetReminder>;

export const LOCKOUT_DRAFT_PREFIX = 'cu.lockoutDraft:';

export interface KeptDraft {
  text: string;
  savedAt: number;
}

export function lockoutView(state: LimitsState | null, now: number) {
  const limit = state?.hero;
  if (!limit || limit.level !== 'reached' || (limit.resetsAt !== null && limit.resetsAt <= now)) return null;
  const at = limit.resetsAt === null ? null : formatClock(limit.resetsAt, now);
  const back = at && (at.includes(' ') ? at : `at ${at}`);
  return {
    key: limit.key,
    resetsAt: limit.resetsAt,
    title: back ? `${limit.name} back ${back}` : `${limit.name} out`,
    countdown: limit.resetsAt === null ? null : formatDuration(limit.resetsAt - now),
    reminder: back ? `Notify me ${back}` : null,
    progress: limit.elapsedFrac === null ? null : Math.round(limit.elapsedFrac * 100),
  };
}

export function reminderMatches(reminder: Pick<ResetReminder, 'key' | 'resetsAt'> | undefined,
  limit: { key: string; resetsAt: number | null } | null,
) {
  return Boolean(reminder && limit && limit.resetsAt !== null && reminder.key === limit.key &&
    matchesReset(reminder.resetsAt, limit.resetsAt));
}

export function draftScope(route: Route, tab: string): string | null {
  if (route.conversationId) return `chat:${route.conversationId}`;
  if (route.kind === 'new') return `new:${tab}`;
  if (route.kind === 'project') return `project:${tab}:${route.path.replace(/\/$/, '')}`;
  return null;
}
