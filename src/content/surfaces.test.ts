import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../shared/constants';
import { fitComposerLine, largestGap, surfaceIssue, validateComposerRow, type MeasuredItem } from '../shared/surfaces';
import type { Settings } from '../shared/types';
import { attachHost, createSurfaceRegistry, type AnchorResult } from './surfaces';

/** A tiny stand-in for DOM nodes: enough for attachHost. */
class FakeNode {
  parentNode: FakeNode | null = null;
  children: FakeNode[] = [];
  constructor(public marked = false) {}
  appendChild(n: FakeNode) {
    n.parentNode?.children.splice(n.parentNode.children.indexOf(n), 1);
    n.parentNode = this;
    this.children.push(n);
  }
  remove() {
    this.parentNode?.children.splice(this.parentNode.children.indexOf(this), 1);
    this.parentNode = null;
  }
  all(): FakeNode[] {
    return this.children.flatMap((c) => [c, ...c.all()]);
  }
  querySelectorAll() {
    return this.all().filter((n) => n.marked);
  }
}

function setup(find: () => AnchorResult<FakeNode>, settings: Partial<Settings> = {}) {
  let t = 0;
  const doc = new FakeNode();
  const host = new FakeNode(true);
  const mounts: FakeNode[] = [];
  const registry = createSurfaceRegistry({ settings: () => ({ ...DEFAULT_SETTINGS, composerLine: true, ...settings }), now: () => t, failAfterMs: 5_000 });
  registry.register<FakeNode>({
    id: 'composerLine',
    enabled: (s) => s.composerLine,
    find,
    mount: (row) => {
      mounts.push(row);
      attachHost(doc, row, host, 'data-cu-composer');
    },
    unmount: () => host.remove(),
  });
  return { doc, host, mounts, registry, advance: (ms: number) => (t += ms) };
}

const status = (r: ReturnType<typeof setup>['registry']) => r.statuses().find((s) => s.id === 'composerLine')!;

describe('surface registry', () => {
  it('mounting twice gives one element', () => {
    const row = new FakeNode();
    const env = setup(() => ({ kind: 'found', anchor: row }));
    env.doc.appendChild(row);
    env.registry.check();
    env.registry.check();
    expect(env.mounts).toHaveLength(2); // mount is called on every check…
    expect(env.doc.querySelectorAll()).toHaveLength(1); // …but only one host ever exists
    expect(status(env.registry).state).toBe('mounted');
  });

  it('removes a copy left by an earlier content script', () => {
    const row = new FakeNode();
    const env = setup(() => ({ kind: 'found', anchor: row }));
    env.doc.appendChild(row);
    row.appendChild(new FakeNode(true)); // stale host
    env.registry.check();
    expect(env.doc.querySelectorAll()).toEqual([env.host]);
  });

  it('renders nothing when the anchor is missing, and reports it after a grace period', () => {
    const row = new FakeNode();
    let present = true;
    const env = setup(() => (present ? { kind: 'found', anchor: row } : { kind: 'missing', note: 'row gone' }));
    env.doc.appendChild(row);
    env.registry.check();
    present = false;
    env.registry.check();
    expect(env.doc.querySelectorAll()).toHaveLength(0);
    expect(status(env.registry)).toMatchObject({ state: 'anchor-missing', failing: false });
    expect(surfaceIssue(env.registry.statuses())).toBeNull();

    env.advance(5_000);
    env.registry.check();
    expect(status(env.registry).failing).toBe(true);
    expect(surfaceIssue(env.registry.statuses())?.title).toBe("Composer line unavailable: Claude's page layout changed");

    present = true;
    env.registry.check();
    expect(status(env.registry)).toMatchObject({ state: 'mounted', failing: false });
  });

  it('does not mount when validation fails, and never reports a page without the anchor', () => {
    const invalid = setup(() => ({ kind: 'invalid', note: 'no model selector in the row' }));
    invalid.registry.check();
    expect(invalid.mounts).toHaveLength(0);
    expect(status(invalid.registry).state).toBe('invalid');

    const elsewhere = setup(() => ({ kind: 'not-here' }));
    elsewhere.registry.check();
    elsewhere.advance(60_000);
    elsewhere.registry.check();
    expect(status(elsewhere.registry)).toMatchObject({ state: 'not-here', failing: false });
  });

  it('unmounts when turned off in settings', () => {
    const row = new FakeNode();
    const env = setup(() => ({ kind: 'found', anchor: row }), { composerLine: false });
    env.doc.appendChild(row);
    env.registry.check();
    expect(env.mounts).toHaveLength(0);
    expect(status(env.registry).state).toBe('disabled');
  });

  it('teardown unmounts everything for good (orphaned content script)', () => {
    const row = new FakeNode();
    const env = setup(() => ({ kind: 'found', anchor: row }));
    env.doc.appendChild(row);
    env.registry.check();
    expect(env.doc.querySelectorAll()).toHaveLength(1);
    env.registry.teardown();
    env.registry.check();
    expect(env.doc.querySelectorAll()).toHaveLength(0);
  });

  it("keeps a surface's own no-room report until it changes", () => {
    const row = new FakeNode();
    const env = setup(() => ({ kind: 'found', anchor: row }));
    env.doc.appendChild(row);
    env.registry.check();
    env.registry.report('composerLine', 'no-room');
    env.registry.check();
    expect(status(env.registry).state).toBe('no-room');
    env.registry.report('composerLine', 'mounted');
    expect(status(env.registry).state).toBe('mounted');
  });
});

describe('composer row validation', () => {
  const editor = { left: 590, right: 1300, top: 863, bottom: 884 };
  const row = { left: 576, right: 1344, top: 903, bottom: 927 };

  it('accepts the row below the editor that holds the model selector', () => {
    expect(validateComposerRow(row, editor, 768, true)).toBeNull();
  });

  it('rejects anything that does not look like the footer row', () => {
    expect(validateComposerRow(row, editor, 768, false)).toMatch(/model selector/);
    expect(validateComposerRow({ ...row, top: 840, bottom: 864 }, editor, 768, true)).toMatch(/below/);
    expect(validateComposerRow({ ...row, bottom: 1003 }, editor, 768, true)).toMatch(/one line/);
    expect(validateComposerRow({ ...row, right: 800 }, editor, 768, true)).toMatch(/narrower/);
  });
});

describe('composer line placement and degradation', () => {
  it('finds the widest free gap between Claude’s items', () => {
    // Live layout: attach buttons, centred disclaimer, model selector + effort.
    const gap = largestGap({ left: 576, right: 1344 }, [{ left: 583, right: 679 }, { left: 848, right: 1072 }, { left: 1133, right: 1337 }], 12);
    expect(gap).toEqual({ left: 691, right: 836 });
    expect(largestGap({ left: 0, right: 100 }, [{ left: 0, right: 100 }])).toBeNull();
  });

  const items: MeasuredItem[] = [
    { id: 'session', width: 170, shortWidth: 80, tinyWidth: 24 },
    { id: 'context', width: 80 },
    { id: 'weekly', width: 70 },
  ];

  it('shows everything when it fits, then drops items from the end', () => {
    expect(fitComposerLine(items, 400, 18)).toEqual({ kind: 'items', ids: ['session', 'context', 'weekly'] });
    expect(fitComposerLine(items, 300, 18)).toEqual({ kind: 'items', ids: ['session', 'context'] });
    expect(fitComposerLine(items, 180, 18)).toEqual({ kind: 'items', ids: ['session'] });
  });

  it('then shows only the session % ("Session 6%", then "6%"), then nothing', () => {
    expect(fitComposerLine(items, 120, 18)).toEqual({ kind: 'session-only', tiny: false });
    expect(fitComposerLine(items, 60, 18)).toEqual({ kind: 'session-only', tiny: true });
    expect(fitComposerLine(items, 20, 18)).toEqual({ kind: 'none' });
    expect(fitComposerLine(items, 60, 18, 36)).toEqual({ kind: 'session-only', tiny: true });
    expect(fitComposerLine(items, 50, 18, 36)).toEqual({ kind: 'none' });
  });
});
