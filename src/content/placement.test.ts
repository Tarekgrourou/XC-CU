import { describe, expect, it } from 'vitest';
import {
  closestNavItem,
  lastNavItem,
  MIN_ROW_PX,
  panelSpot,
  pillMode,
  resolveSidebarAnchor,
  rightPanelOffset,
  sidebarPlacementProblem,
  sidebarStateFromWidth,
  type NavNode,
  type SidebarPlacement,
} from './placement';

/** A tiny element stand-in: tag, attributes, children, parent. */
class El implements NavNode {
  parentElement: El | null = null;
  children: El[] = [];
  constructor(
    public tag: string,
    private attrs: Record<string, string> = {},
    kids: El[] = [],
  ) {
    for (const k of kids) this.append(k);
  }
  append(k: El) {
    k.parentElement = this;
    this.children.push(k);
  }
  remove() {
    const p = this.parentElement;
    if (p) p.children.splice(p.children.indexOf(this), 1);
    this.parentElement = null;
  }
  hasAttribute(n: string) {
    return n in this.attrs;
  }
  getAttribute(n: string) {
    return this.attrs[n] ?? null;
  }
  /** document.querySelector stand-in for the three lookups */
  find(test: (e: El) => boolean): El | null {
    for (const c of this.children) {
      if (test(c)) return c;
      const hit = c.find(test);
      if (hit) return hit;
    }
    return null;
  }
}
const h = (tag: string, attrs: Record<string, string> = {}, ...kids: El[]) => new El(tag, attrs, kids);
const navItem = (name: string, href: string) => h('div', { 'data-nav-item': name, 'data-row': '' }, h('span', { 'data-cds': 'Icon' }), h('a', { href }), h('i'));
const listRow = (href: string) => h('div', { 'data-row': '', 'data-nav-item': 'recent' }, h('a', { href }), h('button'));

/** claude.ai's sidebar, Dec 2026 (trimmed): top nav items, then the lists. */
function liveSidebar(opts: { listsPainted?: boolean } = {}) {
  const lists = h(
    'div',
    { 'data-lists': 'true', 'data-kind': 'cowork' },
    h('section', { 'data-section': 'pinned' }, listRow('/cowork/a1')),
    h('section', { 'data-section': 'custom-1' }, listRow('/cowork/b1')),
    h(
      'div',
      { 'data-testid': 'sidebar-recents', 'data-first-paint': opts.listsPainted === false ? 'pending' : 'released' },
      ...(opts.listsPainted === false ? [] : [h('section', { 'data-section': 'cowork-state-done' }, listRow('/cowork/setup'), listRow('/cowork/x2'))]),
    ),
  );
  const nav = h(
    'nav',
    { 'aria-label': 'Navigation', 'data-nav-list': '', id: 'frame-peek-popover' },
    h('a', { href: '/new', 'data-action': 'new', 'data-row': '' }),
    h('button', { 'data-action': 'search', 'data-row': '' }),
    h('span'),
    navItem('projects', '/cowork/projects'),
    navItem('artifacts-chorus', '/artifacts'),
    navItem('scheduled', '/scheduled'),
    navItem('design', '/design'),
    navItem('customize', '/plugins'),
    h('span', { 'data-copy-unwrap': '' }),
    lists,
  );
  const doc = h('body', {}, nav);
  const lookups = () => ({
    navByList: doc.find((e) => e.tag === 'nav' && e.hasAttribute('data-nav-list')),
    navByLabel: doc.find((e) => e.tag === 'nav' && e.getAttribute('aria-label') === 'Navigation'),
    pluginsLink: doc.find((e) => e.tag === 'a' && e.getAttribute('href') === '/plugins'),
  });
  return { doc, nav, lists, lookups };
}

describe('sidebar row anchor (claude.ai, Dec 2026)', () => {
  it('mounts after the last top-level nav item ("customize")', () => {
    const { nav, lookups } = liveSidebar();
    const found = resolveSidebarAnchor(lookups())!;
    expect(found.via).toBe('data-nav-list');
    expect(found.nav).toBe(nav);
    expect(found.anchor.getAttribute('data-nav-item')).toBe('customize');
  });
  it('ignores rows inside the lists, before and after their first paint', () => {
    for (const listsPainted of [false, true]) {
      const found = resolveSidebarAnchor(liveSidebar({ listsPainted }).lookups())!;
      expect(found.anchor.getAttribute('data-nav-item')).toBe('customize');
    }
    // rows in the lists can carry data-nav-item too; only direct children of the nav count
    const { nav } = liveSidebar();
    expect(lastNavItem(nav)?.getAttribute('data-nav-item')).toBe('customize');
  });
  it('falls back to aria-label="Navigation", then to the Plugins link', () => {
    const byLabel = liveSidebar();
    const l = byLabel.lookups();
    expect(resolveSidebarAnchor({ ...l, navByList: null })?.via).toBe('aria-label');
    const byLink = resolveSidebarAnchor({ navByList: null, navByLabel: null, pluginsLink: l.pluginsLink })!;
    expect(byLink.via).toBe('plugins-link');
    expect(byLink.anchor.getAttribute('data-nav-item')).toBe('customize');
    expect(byLink.nav).toBe(byLabel.nav);
    expect(closestNavItem(l.pluginsLink)?.getAttribute('data-nav-item')).toBe('customize');
  });
  it('follows "Edit sidebar…": the last item left is the anchor; none left → no anchor (row hidden, pill)', () => {
    const { nav, lookups } = liveSidebar();
    nav.children.find((c) => c.getAttribute('data-nav-item') === 'customize')!.remove();
    expect(resolveSidebarAnchor(lookups())!.anchor.getAttribute('data-nav-item')).toBe('design');
    for (const c of nav.children.filter((c) => c.hasAttribute('data-nav-item'))) c.remove();
    // never /new or Search
    expect(resolveSidebarAnchor(lookups())).toBeNull();
  });
  it('has no anchor when the navigation is gone', () => {
    const { nav, lookups } = liveSidebar();
    nav.remove();
    expect(resolveSidebarAnchor(lookups())).toBeNull();
  });
});

describe('sidebar row placement check', () => {
  const ok: SidebarPlacement = {
    afterAnchor: true,
    host: { left: 8, right: 252, height: 32 },
    anchor: { height: 32 },
    nav: { left: 0, right: 260 },
    chipWidth: 34,
  };
  it('accepts a row right after the anchor, as tall as it, inside the nav', () => {
    expect(sidebarPlacementProblem(ok)).toBeNull();
    expect(sidebarPlacementProblem({ ...ok, host: { ...ok.host, height: 35 } })).toBeNull(); // within 4px
  });
  it('rejects a row that is not right after the anchor (e.g. moved to the bottom of the lists)', () => {
    expect(sidebarPlacementProblem({ ...ok, afterAnchor: false })).toMatch(/not right after/);
  });
  it('never accepts a squashed row', () => {
    expect(sidebarPlacementProblem({ ...ok, host: { ...ok.host, height: MIN_ROW_PX - 1 }, anchor: { height: MIN_ROW_PX - 1 } })).toMatch(/squashed/);
    expect(sidebarPlacementProblem({ ...ok, host: { ...ok.host, height: 24 } })).toMatch(/24px high, anchor 32px/);
    // the chip can't fit: the row is too narrow for its content
    expect(sidebarPlacementProblem({ ...ok, host: { left: 8, right: 38, height: 32 } })).toMatch(/chip is wider/);
  });
  it('rejects a row outside the sidebar horizontally', () => {
    expect(sidebarPlacementProblem({ ...ok, host: { ...ok.host, right: 300 } })).toMatch(/outside/);
  });
});

describe('sidebar state', () => {
  it('reads pinned-open vs collapsed from the rendered width, never a setting', () => {
    expect(sidebarStateFromWidth(256)).toBe('expanded');
    expect(sidebarStateFromWidth(32)).toBe('collapsed'); // also while the overlay shows the panel
    expect(sidebarStateFromWidth(null)).toBe('none');
  });
  it("decides expanded vs rail from the nav's own width only: 260px expanded, 64px rail", () => {
    expect(sidebarStateFromWidth(260)).toBe('expanded');
    expect(sidebarStateFromWidth(64)).toBe('collapsed');
    expect(sidebarStateFromWidth(120)).toBe('expanded');
    expect(sidebarStateFromWidth(119)).toBe('collapsed');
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

describe('panel place (HANDOFF §2 rule 8)', () => {
  const viewport = { w: 1440, h: 900 };
  it('right of the chat area, 16 px in, just above the message box', () => {
    expect(panelSpot({ viewport, rightOffset: 0, composerTop: 760 })).toEqual({ right: 16, bottom: 152, maxHeight: 732 });
  });
  it("left of Claude's side panel when one is open", () => {
    // rightPanelOffset = panel width 480 + its 12 px margin
    expect(panelSpot({ viewport, rightOffset: 492, composerTop: 760 }).right).toBe(496);
  });
  it('without a message box on screen: 16 px from the bottom', () => {
    expect(panelSpot({ viewport, rightOffset: 0, composerTop: null })).toEqual({ right: 16, bottom: 16, maxHeight: 868 });
    expect(panelSpot({ viewport, rightOffset: 0, composerTop: 1200 }).bottom).toBe(16);
  });
  it('stays on screen when the side panel leaves no room; short windows scroll the body', () => {
    expect(panelSpot({ viewport: { w: 900, h: 900 }, rightOffset: 700, composerTop: 760 }).right).toBe(900 - 340 - 16);
    expect(panelSpot({ viewport: { w: 1440, h: 300 }, rightOffset: 0, composerTop: 150 }).maxHeight).toBe(160);
  });
});
