/* v2 step 4: every health notice has a next action, worded per surface; surface failures reach
 * the popup through cu.surfaceHealth. Plus the consolidated helpers (ids, plural). */

import { describe, expect, it } from 'vitest';
import { DEFAULT_HEALTH } from './constants';
import { plural } from './format';
import { healthActionLabel, healthIssue, modelLimitIssue, orderIssues, type HealthIssue } from './health';
import { isUuid, UUID_SOURCE } from './ids';
import { parseRoute } from './scope';
import { dropSurfaceTab, failingSurfaces, nextSurfaceHealth, surfaceIssue, surfaceIssueFor } from './surfaces';
import type { LimitsFailure, LimitsSnapshot, SyncHealth } from './types';

const NOW = new Date(2026, 11, 3, 17, 0).getTime();

const limitsDown = (reason: LimitsFailure, status?: number): SyncHealth => ({
  ...DEFAULT_HEALTH,
  limits: { okAt: null, failAt: NOW, failures: 3, reason, status },
});

describe('health notices: next action', () => {
  it('each issue has an action', () => {
    expect(healthIssue(limitsDown('signed-out'))?.action).toBe('sign-in');
    expect(healthIssue(limitsDown('no-org'))?.action).toBe('reload');
    expect(healthIssue(limitsDown('http', 500))?.action).toBe('refresh');
    expect(healthIssue(limitsDown('parse'))?.action).toBe('refresh');
    expect(healthIssue({ ...DEFAULT_HEALTH, stream: { okAt: null, failAt: NOW, failures: 2 } })?.action).toBe('reload');
    expect(modelLimitIssue({ modelKeysUnparsed: ['x'] } as unknown as LimitsSnapshot)?.action).toBe('usage-page');
    expect(surfaceIssueFor(['sidebarRow'])?.action).toBe('reload');
  });

  it('the panel never says "Open claude.ai" (rule 9); the popup does when it must', () => {
    const actions = ['sign-in', 'reload', 'refresh', 'usage-page'] as const;
    expect(actions.map((a) => healthActionLabel(a, 'panel'))).toEqual(['Sign in', 'Reload this page', 'Try again', "Open Claude's usage page"]);
    for (const a of actions) {
      expect(healthActionLabel(a, 'panel', false)).not.toMatch(/Open claude\.ai/);
    }
    expect(actions.map((a) => healthActionLabel(a, 'popup', true))).toEqual(['Open claude.ai', 'Reload claude.ai', 'Try again', "Open Claude's usage page"]);
    expect(actions.map((a) => healthActionLabel(a, 'popup', false))).toEqual(['Open claude.ai', 'Open claude.ai', 'Open claude.ai', "Open Claude's usage page"]);
  });

  it('all notices are kept, problems first', () => {
    const info: HealthIssue = { level: 'info', title: 'i', detail: '', action: 'usage-page' };
    const warn: HealthIssue = { level: 'warn', title: 'w', detail: '', action: 'reload' };
    expect(orderIssues([info, null, warn]).map((i) => i.title)).toEqual(['w', 'i']);
    expect(orderIssues([null, null])).toEqual([]);
  });
});

describe('surface failures in the popup (cu.surfaceHealth)', () => {
  it('a tab reports its failing surfaces; an empty report or a closed tab removes it', () => {
    let h = nextSurfaceHealth({}, 7, ['sidebarRow'], NOW);
    expect(h).toEqual({ '7': { failing: ['sidebarRow'], at: NOW } });
    h = nextSurfaceHealth(h, 8, ['composerLine', 'sidebarRow'], NOW);
    expect(failingSurfaces(h, [7, 8])).toEqual(['sidebarRow', 'composerLine']);
    expect(nextSurfaceHealth(h, 7, [], NOW)).not.toHaveProperty('7');
    expect(dropSurfaceTab(h, 8)).not.toHaveProperty('8');
    expect(dropSurfaceTab(h, 99)).toBe(h);
  });

  it('only tabs still open on claude.ai count (a tab that navigated away is ignored)', () => {
    const h = nextSurfaceHealth({}, 7, ['sidebarRow'], NOW);
    expect(failingSurfaces(h, [])).toEqual([]);
    expect(failingSurfaces(h, [3])).toEqual([]);
    expect(surfaceIssueFor(failingSurfaces(h, []))).toBeNull();
  });

  it('popup and panel give the same notice', () => {
    const fromTab = surfaceIssue([{ id: 'sidebarRow', state: 'invalid', failing: true }]);
    expect(surfaceIssueFor(failingSurfaces(nextSurfaceHealth({}, 7, ['sidebarRow'], NOW), [7]))).toEqual(fromTab);
    expect(fromTab?.title).toBe("Sidebar row unavailable: Claude's page layout changed");
  });
});

describe('shared helpers', () => {
  it('one UUID pattern for ids and routes', () => {
    expect(isUuid('0b8e1c2a-1f3d-4c5e-9a7b-123456789abc')).toBe(true);
    expect(isUuid('0B8E1C2A-1F3D-4C5E-9A7B-123456789ABC')).toBe(true);
    expect(isUuid('not-a-uuid')).toBe(false);
    expect(isUuid(42)).toBe(false);
    expect(new RegExp(`^${UUID_SOURCE}$`).test('0b8e1c2a-1f3d-4c5e-9a7b-123456789abc')).toBe(true);
    expect(parseRoute('/chat/0b8e1c2a-1f3d-4c5e-9a7b-123456789abc')).toMatchObject({ kind: 'chat' });
  });

  it('plural', () => {
    expect([plural(0, 'message'), plural(1, 'message'), plural(3, 'day')]).toEqual(['0 messages', '1 message', '3 days']);
  });
});
