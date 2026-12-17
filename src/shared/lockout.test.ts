import { describe, expect, it } from 'vitest';
import { computeLimitsState } from './limits-state';
import { draftScope, lockoutView, matchesReset, reminderMatches } from './lockout';

const now = new Date(2026, 11, 11, 16, 28).getTime();
const back = now + 72 * 60_000;

function limits(pct: number, reset: number | null = back) {
  return computeLimitsState({ now, nearLimitPct: 80, limits: {
    session: { utilization: pct, resetsAt: reset }, weekly: null, modelWeekly: [], fetchedAt: now, source: 'api',
  } });
}

describe('composer lockout', () => {
  it('shows the exact time, countdown and window progress during lockout', () => {
    expect(lockoutView(limits(100), now)).toMatchObject({
      title: 'Session back at 17:40', countdown: '1h 12m', reminder: 'Notify me at 17:40', progress: 76,
    });
  });

  it('hides when the limit is available and omits the reminder when a reset is unknown', () => {
    expect(lockoutView(limits(96), now)).toBeNull();
    expect(lockoutView(limits(100), back)).toBeNull();
    expect(lockoutView(limits(100, null), now)).toMatchObject({
      title: 'Session out', countdown: null, reminder: null, progress: null,
    });
  });

  it('keeps one reminder for small changes to the same limit window', () => {
    const request = { key: 'session', resetsAt: back };
    expect(reminderMatches(request, lockoutView(limits(100, back + 60_000), now))).toBe(true);
    expect(reminderMatches({ ...request, key: 'weekly' }, lockoutView(limits(100), now))).toBe(false);
    expect(matchesReset(back, back + 5 * 3_600_000)).toBe(false);
  });

  it('separates existing chats and keeps fresh drafts scoped to their browser tab', () => {
    expect(draftScope({ kind: 'chat', conversationId: 'a', path: '/chat/a' }, 'tab')).toBe('chat:a');
    expect(draftScope({ kind: 'new', conversationId: null, path: '/new' }, 'tab')).toBe('new:tab');
    expect(draftScope({ kind: 'project', conversationId: null, path: '/project/p' }, 'tab')).toBe('project:tab:/project/p');
    expect(draftScope({ kind: 'other', conversationId: null, path: '/settings' }, 'tab')).toBeNull();
  });
});
