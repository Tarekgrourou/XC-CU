import { validateComposerRow, type Interval, type Rect } from '../shared/surfaces';
import type { AnchorResult } from './surfaces';
import { resolveSidebarAnchor, rightPanelOffset, sidebarPlacementProblem, sidebarStateFromWidth, type Box, type SidebarAnchor, type SidebarState } from './placement';

/* Everything that depends on claude.ai's markup lives here, so a Claude UI
 * change means editing one file. If a hook point can't be found, the feature quietly
 * stays off and the floating widget still works. The one deliberate throw is
 * placeSidebarHost's placement check, which the surface registry turns into "invalid". */


// ---- theme --------------------------------------------------------------------

function luminance(color: string): number | null {
  const m = color.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/);
  if (!m || (m[4] !== undefined && Number(m[4]) === 0)) return null;
  const [r, g, b] = [m[1], m[2], m[3]].map((v) => {
    const c = Number(v) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Claude marks its theme on <html>; fall back to the painted background, then the OS. */
export function detectClaudeDark(): boolean {
  const html = document.documentElement;
  const mode = (html.getAttribute('data-mode') ?? '').toLowerCase();
  if (mode.includes('dark')) return true;
  if (mode.includes('light')) return false;
  if (html.classList.contains('dark')) return true;
  if (html.classList.contains('light')) return false;
  for (const el of [document.body, html]) {
    if (!el) continue;
    const l = luminance(getComputedStyle(el).backgroundColor);
    if (l !== null) return l < 0.2;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function watchClaudeTheme(onChange: (dark: boolean) => void): () => void {
  let last = detectClaudeDark();
  const check = () => {
    const next = detectClaudeDark();
    if (next !== last) {
      last = next;
      onChange(next);
    }
  };
  const mo = new MutationObserver(check);
  const opts = { attributes: true, attributeFilter: ['class', 'data-mode', 'data-theme', 'style'] };
  mo.observe(document.documentElement, opts);
  if (document.body) mo.observe(document.body, opts);
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener('change', check);
  return () => {
    mo.disconnect();
    mq.removeEventListener('change', check);
  };
}

/** Claude's UI font, so the widget's type matches the page exactly. */
export function claudeFont(): string {
  return document.body ? getComputedStyle(document.body).fontFamily : '';
}

// ---- sidebar row ------------------------------------------------------------------

/* Our row lives in its own shadow root (content/SidebarRows.tsx), so Claude's CSS never
 * touches it. Anchor: Claude's navigation list → its last top-level nav item ([data-nav-item],
 * today "customize" / Plugins); our host goes right after it. Lookups, in order
 * (placement.ts resolveSidebarAnchor): nav[data-nav-list], nav[aria-label="Navigation"], the
 * Plugins link's nav item. No hashed class names in any selector.
 *
 * The host carries none of Claude's classes or row attributes (data-row, data-roving-item,
 * data-nav-item), so it stays out of Claude's layout and keyboard roving. Its height, inset and
 * icon offset are measured from the anchor row. After every placement the row is checked
 * (placement.ts sidebarPlacementProblem): a misplaced or squashed row is never left on the page —
 * the mount throws, the registry removes it and reports it, and the pill takes over. */

const MARK = 'data-cu-sidebar';
/** On every shadow host the extension adds to claude.ai (panel, sidebar row, composer line). */
export const OWN_HOST_ATTR = 'data-cu-host';

export type SidebarAnchorFound = SidebarAnchor<HTMLElement>;

const rendered = (el: Element | null | undefined): el is Element => Boolean(el && el.getClientRects().length > 0);
const box = (r: DOMRect) => `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}×${Math.round(r.height)}`;

function lookupSidebarAnchor(): SidebarAnchorFound | null {
  return resolveSidebarAnchor<HTMLElement>({
    navByList: document.querySelector<HTMLElement>('nav[data-nav-list]'),
    navByLabel: document.querySelector<HTMLElement>('nav[aria-label="Navigation"]'),
    pluginsLink: document.querySelector<HTMLElement>('a[href="/plugins"]'),
  });
}

/** Claude's navigation list, whether or not it has an anchor (for the sidebar state). */
function sidebarNav(): HTMLElement | null {
  return document.querySelector<HTMLElement>('nav[data-nav-list]') ?? document.querySelector<HTMLElement>('nav[aria-label="Navigation"]');
}

let host: HTMLElement | null = null;
/** Asks the surface registry for a re-check (set by content/surfaces wiring). */
let requestCheck: () => void = () => undefined;
/** Re-measures when the nav's or the anchor's size changes (collapse, peek, resize). */
let sizes: ResizeObserver | null = null;
let observed: { nav: Element; anchor: Element } | null = null;
let stopThemeWatch: (() => void) | null = null;
let lastMeasureKey = '';
/** The last placement failure, kept until the layout changes, so a bad row isn't re-inserted on every check. */
let failed: { key: string; problem: string } | null = null;
/** Settings → Show debug info: how the row was placed. */
let debug = '';

function remeasure() {
  lastMeasureKey = '';
  requestCheck();
}

function watchSizes(nav: Element, anchor: Element) {
  if (observed?.nav === nav && observed.anchor === anchor) return;
  sizes?.disconnect();
  sizes ??= new ResizeObserver(remeasure);
  sizes.observe(nav);
  sizes.observe(anchor);
  observed = { nav, anchor };
}

const layoutKey = ({ nav, anchor, via }: SidebarAnchorFound) => {
  const n = nav.getBoundingClientRect();
  const a = anchor.getBoundingClientRect();
  return `${via}:${Math.round(n.width)}:${Math.round(a.left)}:${Math.round(a.width)}:${Math.round(a.height)}`;
};

/** Copies the anchor row's metrics onto our host: height, inset and width, icon offset, gap, radius, colour, font. */
function measure({ nav, anchor }: SidebarAnchorFound) {
  if (!host) return;
  const a = anchor.getBoundingClientRect();
  const icon = anchor.querySelector('svg, img');
  const ir = icon?.getBoundingClientRect();
  const link = anchor.querySelector<HTMLElement>('a[href]');
  const lr = link?.getBoundingClientRect();
  const iconLeft = ir && ir.width > 0 ? Math.max(4, Math.round(ir.left - a.left)) : 10;
  const iconSize = ir && ir.width >= 12 && ir.width <= 24 ? Math.round(ir.width) : 16;
  const gap = ir && lr && lr.left > ir.right ? Math.min(20, Math.max(4, Math.round(lr.left - ir.right))) : 10;

  host.style.height = `${Math.round(a.height)}px`;
  host.style.width = `${Math.round(a.width)}px`;
  host.style.marginLeft = '0px';
  host.style.marginLeft = `${Math.round(a.left - host.getBoundingClientRect().left)}px`;
  const vars: Record<string, string> = {
    '--cu-sb-pad': `${iconLeft}px`,
    '--cu-sb-icon-size': `${iconSize}px`,
    '--cu-sb-gap': `${gap}px`,
    '--cu-sb-radius': getComputedStyle(anchor).borderTopLeftRadius || '8px',
    '--cu-sb-color': getComputedStyle(link ?? anchor).color,
    '--cu-font': claudeFont(),
  };
  for (const [k, v] of Object.entries(vars)) host.style.setProperty(k, v);
  host.toggleAttribute('data-compact', sidebarStateFromWidth(nav.getBoundingClientRect().width) === 'collapsed');
}

/** Why our row, as placed, isn't right (and the debug line either way). */
function checkPlacement(found: SidebarAnchorFound): string | null {
  if (!host) return 'row not created';
  const h = host.getBoundingClientRect();
  const a = found.anchor.getBoundingClientRect();
  const n = found.nav.getBoundingClientRect();
  const chip = host.shadowRoot?.querySelector('[data-cu-chip]');
  debug = `via ${found.via} · nav ${Math.round(n.width)}px · ${sidebarStateFromWidth(n.width) === 'collapsed' ? 'rail' : 'expanded'} · row ${box(h)} vs anchor ${box(a)}`;
  return sidebarPlacementProblem({
    afterAnchor: host.previousElementSibling === found.anchor,
    host: { left: h.left, right: h.right, height: h.height },
    anchor: { height: a.height },
    nav: { left: n.left, right: n.right },
    chipWidth: chip ? chip.getBoundingClientRect().width : 0,
  });
}

export interface SidebarInfo {
  state: SidebarState;
  /** our row is in the sidebar right now */
  rowAttached: boolean;
  /** Settings → Show debug info: anchor lookup, nav width, expanded/rail, row vs anchor rect */
  debug: string;
}

let info: SidebarInfo = { state: 'none', rowAttached: false, debug: '' };
const infoListeners = new Set<(info: SidebarInfo) => void>();

function publish(nav: HTMLElement | null) {
  const next: SidebarInfo = {
    state: sidebarStateFromWidth(rendered(nav) ? nav!.getBoundingClientRect().width : null),
    rowAttached: Boolean(host?.isConnected && nav?.contains(host)),
    debug,
  };
  if (next.state === info.state && next.rowAttached === info.rowAttached && next.debug === info.debug) return;
  info = next;
  infoListeners.forEach((fn) => fn(next));
}

/** Pinned open / rail (from the nav's rendered width), whether our row is in it, and the debug line. */
export function watchSidebarState(fn: (info: SidebarInfo) => void): () => void {
  infoListeners.add(fn);
  fn(info);
  return () => infoListeners.delete(fn);
}

/** Where our sidebar row goes. No rendered navigation: not here. A navigation without an anchor: missing. */
export function findSidebarAnchor(): AnchorResult<SidebarAnchorFound> {
  const found = lookupSidebarAnchor();
  if (!found || !rendered(found.anchor)) {
    const nav = sidebarNav();
    debug = rendered(nav) ? 'no top-level nav item ([data-nav-item]) found' : 'no sidebar navigation on this page';
    publish(nav);
    return rendered(nav) && !found ? { kind: 'missing', note: 'no top-level nav item in the sidebar' } : { kind: 'not-here' };
  }
  // A row that failed its placement check isn't re-inserted until the layout changes.
  if (failed) {
    if (failed.key === layoutKey(found)) {
      publish(found.nav);
      return { kind: 'invalid', note: `mount failed: ${failed.problem}` };
    }
    failed = null;
  }
  return { kind: 'found', anchor: found };
}

/**
 * Places `el` (the shadow host for our row) right after the anchor, measures it from the anchor
 * row, then checks it. Idempotent: called on every registry check while the anchor is there.
 * Throws when the row isn't where and how big it should be (the registry then removes it).
 */
export function placeSidebarHost(el: HTMLElement, found: SidebarAnchorFound, onLayoutChange: () => void) {
  requestCheck = onLayoutChange;
  if (host !== el) {
    host?.remove();
    host = el;
    lastMeasureKey = '';
  }
  el.setAttribute(MARK, '');
  el.style.display = 'block';
  el.style.boxSizing = 'border-box';
  if (!stopThemeWatch) {
    window.addEventListener('resize', remeasure);
    stopThemeWatch = watchClaudeTheme(() => window.setTimeout(remeasure, 50));
  }
  watchSizes(found.nav, found.anchor);
  try {
    if (found.anchor.nextElementSibling !== el) {
      // Re-attach the same element (idempotent), so the React root inside it survives Claude's re-renders.
      for (const stale of document.querySelectorAll(`[${MARK}]`)) if (stale !== el) stale.remove();
      found.anchor.after(el);
      lastMeasureKey = '';
      // Check again once React has rendered the row's content (chip width).
      window.setTimeout(requestCheck, 300);
    }
    const key = layoutKey(found);
    if (key !== lastMeasureKey) {
      lastMeasureKey = key;
      measure(found);
    }
  } catch {
    /* sidebar mid-render — the next check tries again */
  }
  const problem = checkPlacement(found);
  publish(found.nav);
  if (problem) {
    failed = { key: layoutKey(found), problem };
    throw new Error(problem);
  }
}

/** Removes our row (setting off, no valid anchor, or a failed placement) and stops its watchers. */
export function removeSidebarHost() {
  // Only our own host: a newer copy of the content script may have its own row in place
  // (stale copies are removed when a row is placed).
  host?.remove();
  // After a failed placement keep watching the nav and anchor sizes, so a layout fix brings the row back.
  if (!failed) {
    sizes?.disconnect();
    observed = null;
  }
  window.removeEventListener('resize', remeasure);
  stopThemeWatch?.();
  stopThemeWatch = null;
  lastMeasureKey = '';
  publish(sidebarNav());
}

// ---- right-side panel (artifacts, files) ----

const panelListeners = new Set<(offset: number) => void>();
let panelOffset = 0;
let panelTimer = 0;
let panelObserver: MutationObserver | null = null;

/** `main`, else the composer's first full-height ancestor. */
function chatColumn(): Element | null {
  const main = document.querySelector('main');
  if (main) return main;
  let el: Element | null = findComposer();
  while (el && el.getBoundingClientRect().height < window.innerHeight * 0.6) el = el.parentElement;
  return el;
}

function checkRightPanel() {
  panelTimer = 0;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const candidates: Box[] = [];
  // The chat column, so neither it, anything in it, nor the page shell around it is mistaken for a panel.
  const column = chatColumn();
  const related = (el: Element) => (column ? el.contains(column) || column.contains(el) : undefined);
  // The topmost elements near the bottom-right corner, and their ancestors (our UI is in shadow roots, so never matched).
  for (const [x, y] of [[w - 24, h - 24], [w - 24, h / 2]]) {
    for (let el = document.elementFromPoint(x, y) as HTMLElement | null; el && el !== document.body; el = el.parentElement) {
      if (el.hasAttribute('data-cu-root')) break;
      const r = el.getBoundingClientRect();
      candidates.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom, holdsMain: related(el) });
    }
  }
  const next = rightPanelOffset(candidates, { w, h });
  if (next === panelOffset) return;
  panelOffset = next;
  panelListeners.forEach((fn) => fn(next));
}

function schedulePanelCheck() {
  if (!panelTimer) panelTimer = window.setTimeout(checkRightPanel, 250);
}

/** How far from the right edge floating UI must stay to sit left of Claude's side panel (0 when none is open). */
export function watchRightPanel(fn: (offset: number) => void): () => void {
  panelListeners.add(fn);
  if (!panelObserver) {
    panelObserver = new MutationObserver(schedulePanelCheck);
    panelObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'data-state'] });
    window.addEventListener('resize', schedulePanelCheck);
  }
  checkRightPanel();
  fn(panelOffset);
  return () => {
    panelListeners.delete(fn);
    if (!panelListeners.size && panelObserver) {
      panelObserver.disconnect();
      panelObserver = null;
      window.removeEventListener('resize', schedulePanelCheck);
    }
  };
}

// ---- composer -------------------------------------------------------------------

/** Claude's message box. Null when not on screen. */
export function findComposer(): HTMLElement | null {
  const editor = findEditor();
  if (!editor) return null;
  const framed = editor.closest<HTMLElement>('fieldset');
  if (framed) return framed;
  // Otherwise the nearest rounded ancestor is the visible box around the editor.
  let el: HTMLElement | null = editor.parentElement;
  for (let i = 0; el && i < 8; i++, el = el.parentElement) {
    if (parseFloat(getComputedStyle(el).borderTopLeftRadius) >= 12) return el;
  }
  return editor;
}

// ---- composer footer row (the composer line's anchor) ------------------------------------

/* The row under the message box that holds Claude's disclaimer and the model/effort selector.
 * Found structurally, never by text or hashed class names: climb from the editor until an
 * ancestor holds a menu button below it (the model selector; its test id is preferred when
 * present), then climb from that button to the first ancestor about as wide as the composer.
 * validateComposerRow (shared/surfaces) must pass, or nothing is mounted. */

export interface ComposerFooter {
  row: HTMLElement;
  editor: HTMLElement;
}

const rectOf = (el: Element): Rect => {
  const r = el.getBoundingClientRect();
  return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
};

function modelSelectorBelow(scope: HTMLElement, editor: Rect): HTMLElement | null {
  const below = (b: HTMLElement) => b.getClientRects().length > 0 && b.getBoundingClientRect().top >= editor.bottom - 2;
  const tagged = [...scope.querySelectorAll<HTMLElement>('[data-testid*="model-selector"]')].find(below);
  if (tagged) return tagged;
  // Without the test id: the right-most menu button below the editor, in its right half
  // (where Claude keeps the model selector; the left side holds attach/tools menus).
  const middle = (editor.left + editor.right) / 2;
  const menus = [...scope.querySelectorAll<HTMLElement>('button[aria-haspopup]')].filter((b) => below(b) && b.getBoundingClientRect().left > middle);
  return menus.sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right)[0] ?? null;
}

export function findComposerFooterAnchor(): AnchorResult<ComposerFooter> {
  const editor = findEditor();
  if (!editor) return { kind: 'not-here' };
  const editorRect = rectOf(editor);
  let scope: HTMLElement | null = editor.parentElement;
  let model: HTMLElement | null = null;
  for (let i = 0; scope && i < 10 && !model; i++) {
    model = modelSelectorBelow(scope, editorRect);
    if (!model) scope = scope.parentElement;
  }
  if (!model || !scope) return { kind: 'invalid', note: 'no model selector below the message box' };
  const box = findComposer() ?? editor;
  const composerWidth = box.getBoundingClientRect().width;
  let row: HTMLElement | null = model.parentElement;
  while (row && row !== scope && row.getBoundingClientRect().width < composerWidth * 0.8) row = row.parentElement;
  if (!row) return { kind: 'invalid', note: 'no row around the model selector' };
  const problem = validateComposerRow(rectOf(row), editorRect, composerWidth, row.contains(model));
  return problem ? { kind: 'invalid', note: problem } : { kind: 'found', anchor: { row, editor } };
}

/** Boxes already in the footer row (buttons, links, text), so the composer line only uses free space. */
export function composerRowOccupied(row: HTMLElement, own: Element | null): Interval[] {
  const band = row.getBoundingClientRect();
  const out: Interval[] = [];
  for (const el of row.querySelectorAll<HTMLElement>('button, a, [role="button"], input, select, span, div, p')) {
    if (own && (el === own || own.contains(el))) continue;
    const leaf = el.matches('button, a, [role="button"], input, select') || (el.children.length === 0 && (el.textContent ?? '').trim() !== '');
    if (!leaf) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0 || r.bottom <= band.top || r.top >= band.bottom) continue;
    out.push({ left: r.left, right: r.right });
  }
  return out;
}

/** Use Claude's own "New chat" link so navigation stays in-app. */
export function startNewChat() {
  const link = document.querySelector<HTMLAnchorElement>('a[href="/new"]');
  if (link) link.click();
  else location.assign('/new');
}

function findEditor(): HTMLElement | null {
  const el = document.querySelector<HTMLElement>(
    'div[contenteditable="true"].ProseMirror, [contenteditable="true"][role="textbox"], fieldset [contenteditable="true"], fieldset textarea',
  );
  return el && el.offsetParent !== null ? el : null;
}

function editorText(editor: HTMLElement): string {
  return editor instanceof HTMLTextAreaElement ? editor.value : editor.innerText;
}

/** Anchors the card and draft label alongside the existing composer and reads only its plain text. */
export function watchComposerAccessories(top: HTMLElement, bottom: HTMLElement,
  onText: (text: string | null, input: boolean) => void,
): () => void {
  let seen: HTMLElement | null = null;
  let text: string | null = null;
  const sync = (event?: Event) => {
    const editor = findEditor();
    const box = findComposer();
    if (!box || !editor || box === editor) {
      top.remove();
      bottom.remove();
    } else {
      if (box.previousElementSibling !== top) box.before(top);
      if (box.nextElementSibling !== bottom) box.after(bottom);
    }
    const current = editor ? editorText(editor) : null;
    const input = Boolean(editor && event?.target instanceof Node && editor.contains(event.target));
    if (seen !== editor || text !== current || input) {
      seen = editor;
      text = current;
      onText(text, input);
    }
  };
  let frame = 0;
  const observer = new MutationObserver(() => {
    if (!frame) frame = window.requestAnimationFrame(() => {
      frame = 0;
      sync();
    });
  });
  observer.observe(document.body, { subtree: true, childList: true });
  document.addEventListener('input', sync, true);
  window.addEventListener('resize', sync);
  sync();
  return () => {
    observer.disconnect();
    window.cancelAnimationFrame(frame);
    document.removeEventListener('input', sync, true);
    window.removeEventListener('resize', sync);
    top.remove();
    bottom.remove();
  };
}

export function restoreComposerDraft(text: string): boolean {
  const editor = findEditor();
  return Boolean(editor && !editorText(editor).trim() && insertIntoComposer(text));
}

/**
 * Puts text into Claude's message box without sending it. ProseMirror handles a
 * synthetic paste best (keeps line breaks); execCommand is the fallback.
 */
export function insertIntoComposer(text: string): boolean {
  const editor = findEditor();
  if (!editor) return false;

  if (editor instanceof HTMLTextAreaElement) {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    setter?.call(editor, editor.value ? `${editor.value}\n\n${text}` : text);
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    editor.focus();
    return true;
  }

  editor.focus();
  const sel = window.getSelection();
  if (sel) {
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  }
  const before = editor.textContent ?? '';
  try {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  } catch {
    /* ClipboardEvent constructor unsupported */
  }
  if ((editor.textContent ?? '') !== before) return true;
  return document.execCommand('insertText', false, text);
}

const QUEUE_KEY = 'cu-composer-queue';

/** Inserts `text` into a fresh chat's composer once it's available (e.g. after starting a new chat). */
export function queueComposerText(text: string) {
  try {
    sessionStorage.setItem(QUEUE_KEY, JSON.stringify({ text, at: Date.now() }));
  } catch {
    /* storage blocked — the in-memory attempt below still runs */
  }
  flushComposerQueue(text);
}

/** Retries for ~10 s; also called on boot in case the navigation reloaded the page. */
export function flushComposerQueue(direct?: string) {
  let payload: { text: string; at: number } | null = direct ? { text: direct, at: Date.now() } : null;
  if (!payload) {
    try {
      payload = JSON.parse(sessionStorage.getItem(QUEUE_KEY) ?? 'null');
    } catch {
      payload = null;
    }
  }
  if (!payload || Date.now() - payload.at > 60_000) return;
  const text = payload.text;
  let tries = 0;
  const attempt = () => {
    // Only on a fresh chat with an empty composer, and only once.
    const editor = findEditor();
    const onNewChat = !location.pathname.startsWith('/chat/');
    if (editor && onNewChat && !(editor.textContent ?? '').trim() && insertIntoComposer(text)) {
      try {
        sessionStorage.removeItem(QUEUE_KEY);
      } catch {
        /* ignore */
      }
      return;
    }
    if (++tries < 40) window.setTimeout(attempt, 250);
  };
  window.setTimeout(attempt, 300);
}
