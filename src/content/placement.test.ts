import { describe, expect, it } from 'vitest';
import { insertionGroup, isContentHref, isIconOnly, pillMode, rightPanelOffset, sidebarAnchorProblem, sidebarStateFromWidth, type NavRowInfo } from './placement';

// Rows as claudeDom reads them: [group, isBoundary], in DOM order.
const rows = (...r: Array<[string, boolean]>): Array<NavRowInfo<string>> => r.map(([group, boundary]) => ({ group, boundary }));

describe('sidebar row placement', () => {
  const live = rows(
    ['top', false], // New
    ['top', false], // Search
    ['main', false], // Projects
    ['main', false], // Artifacts
    ['main', false], // Artifacts "+"
    ['main', false], // Design
    ['main', false], // More
    ['pinned', true], // h3 > button[data-group-toggle] "Pinned"
    ['projects', true], // /project/… links
  );

  it("goes after the group of the last native item before the first section", () => {
    expect(insertionGroup(live)).toBe('main');
  });
  it('ignores names: reordering or hiding items ("Edit sidebar…") keeps the same answer', () => {
    const reordered = rows(['top', false], ['main', false], ['main', false], ['pinned', true]);
    expect(insertionGroup(reordered)).toBe('main');
    // every item of the main group hidden: the row follows the last native item left
    expect(insertionGroup(rows(['top', false], ['top', false], ['pinned', true]))).toBe('top');
  });
  it('is the same whether "More" has rendered yet or not', () => {
    const beforeMore = rows(['top', false], ['main', false], ['main', false], ['pinned', true]);
    const afterMore = rows(['top', false], ['main', false], ['main', false], ['main', false], ['pinned', true]);
    expect(insertionGroup(beforeMore)).toBe(insertionGroup(afterMore));
  });
  it('handles a sidebar with no sections, and one with no native items', () => {
    expect(insertionGroup(rows(['top', false], ['main', false]))).toBe('main');
    expect(insertionGroup(rows(['pinned', true]))).toBeNull();
    expect(insertionGroup([])).toBeNull();
  });
});

describe('sidebar anchor checks', () => {
  it('ends the main navigation at any link into content: chats, projects, or newer id-carrying routes', () => {
    for (const href of ['/chat/3f2a9c1e-1111-4111-8111-111111111111', '/project/abc', '/cowork/3f2a9c1e-1111-4111-8111-111111111111', '/task/3F2A9C1E-1111-4111-8111-111111111111?x=1']) {
      expect(isContentHref(href)).toBe(true);
    }
    for (const href of ['/new', '/projects', '/artifacts', '/recents', '/code', null]) expect(isContentHref(href)).toBe(false);
  });
  it('accepts the real main navigation: wide items at the top of the sidebar, scrolling or not', () => {
    expect(sidebarAnchorProblem({ state: 'expanded', itemWidth: 240, scroller: null })).toBeNull();
    expect(sidebarAnchorProblem({ state: 'expanded', itemWidth: 240, scroller: { offsetInContent: 260, clientHeight: 700 } })).toBeNull();
    // collapsed rail: icon-sized items are expected
    expect(sidebarAnchorProblem({ state: 'collapsed', itemWidth: 32, scroller: null })).toBeNull();
  });
  it('rejects an anchor deep inside the scrolling chat list', () => {
    expect(sidebarAnchorProblem({ state: 'expanded', itemWidth: 240, scroller: { offsetInContent: 2400, clientHeight: 700 } })).toMatch(/scrolling chat list/);
  });
  it('rejects an icon-sized anchor in an open sidebar (e.g. a chat item\'s "⋯" button)', () => {
    expect(sidebarAnchorProblem({ state: 'expanded', itemWidth: 24, scroller: null })).toMatch(/icon-sized/);
  });
  it('decides icon-only from the whole nav item', () => {
    expect([0, 32, 89, 90, 240].map(isIconOnly)).toEqual([false, true, true, false, false]);
  });
});

describe('sidebar state', () => {
  it('reads pinned-open vs collapsed from the rendered width, never a setting', () => {
    expect(sidebarStateFromWidth(256)).toBe('expanded');
    expect(sidebarStateFromWidth(32)).toBe('collapsed'); // also while the overlay shows the panel
    expect(sidebarStateFromWidth(null)).toBe('none');
  });
});

describe('floating pill', () => {
  const base = { sessionPct: 6, rowAttached: true, nearLimitPct: 80, mode: 'hover' as const };
  it('On hover: hides while the open sidebar shows the row, and shows a ring otherwise', () => {
    expect(pillMode({ ...base, sidebar: 'expanded' })).toBe('hidden');
    expect(pillMode({ ...base, sidebar: 'collapsed' })).toBe('ring');
    expect(pillMode({ ...base, sidebar: 'expanded', rowAttached: false })).toBe('ring'); // no row to open the panel from
    expect(pillMode({ ...base, sidebar: 'none' })).toBe('ring');
  });
  it('On hover: shows the full pill from the near-limit threshold, whatever the sidebar does', () => {
    for (const sidebar of ['expanded', 'collapsed', 'none'] as const) {
      expect(pillMode({ ...base, sessionPct: 80, sidebar })).toBe('pill');
      expect(pillMode({ ...base, sessionPct: 79.9, sidebar })).not.toBe('pill');
    }
  });
  it('Always, Off and Only near the limit', () => {
    expect(pillMode({ ...base, mode: 'always', sidebar: 'expanded' })).toBe('pill');
    expect(pillMode({ ...base, mode: 'off', sessionPct: 99, sidebar: 'none' })).toBe('hidden');
    expect(pillMode({ ...base, mode: 'near', sidebar: 'none' })).toBe('hidden');
    expect(pillMode({ ...base, mode: 'near', sessionPct: 80, sidebar: 'expanded' })).toBe('pill');
  });
  it('follows the threshold setting', () => {
    expect(pillMode({ ...base, mode: 'near', sessionPct: 62, nearLimitPct: 60, sidebar: 'none' })).toBe('pill');
    expect(pillMode({ ...base, mode: 'near', sessionPct: 88, nearLimitPct: 90, sidebar: 'none' })).toBe('hidden');
  });
});

describe("Claude's side panel", () => {
  const viewport = { w: 1600, h: 900 };
  it("keeps floating UI left of a right-hand panel", () => {
    const panel = { left: 1000, right: 1600, top: 60, bottom: 900 };
    expect(rightPanelOffset([panel], viewport)).toBe(600 + 12);
  });
  it('ignores full-width page content and small elements', () => {
    expect(rightPanelOffset([{ left: 260, right: 1600, top: 0, bottom: 900 }], viewport)).toBe(0); // main column
    expect(rightPanelOffset([{ left: 1400, right: 1600, top: 800, bottom: 860 }], viewport)).toBe(0); // a small button
    expect(rightPanelOffset([], viewport)).toBe(0);
  });
  it('counts a panel dragged wider than half the window, never the chat column or its shell', () => {
    const wide = { left: 500, right: 1600, top: 0, bottom: 900, holdsMain: false };
    const shell = { left: 0, right: 1600, top: 0, bottom: 900, holdsMain: true };
    expect(rightPanelOffset([wide, shell], viewport)).toBe(1100 + 12);
    expect(rightPanelOffset([{ left: 900, right: 1600, top: 0, bottom: 900, holdsMain: true }], viewport)).toBe(0); // narrow window, chat column
  });
});
