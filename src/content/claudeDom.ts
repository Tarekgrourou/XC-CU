import { validateComposerRow, type Interval, type Rect } from '../shared/surfaces';
import type { AnchorResult } from './surfaces';
import { insertionGroup, isContentHref, isIconOnly, rightPanelOffset, sidebarAnchorProblem, sidebarStateFromWidth, type Box, type SidebarState } from './placement';

/* Everything that depends on claude.ai's markup lives here, so a Claude UI
 * change means editing one file. Nothing in here throws: if a hook point can't
 * be found, the feature quietly stays off and the floating widget still works. */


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
 * touches it. This module only places that host in Claude's sidebar and measures a real
 * nav item, so the row lines up with Claude's: icon column, height, radius, font, colour.
 *
 * Placement is structural and name-free: right after the group that holds the last
 * native nav item before the first section (Pinned, Recents…) or chat/project link.
 * Users can reorder or hide items ("Edit sidebar…"), so no item is named. The host goes
 * *outside* that group's own list, so React never inserts items around it. */

const MARK = 'data-cu-sidebar';

function sidebarRoot(): HTMLElement | null {
  const labelled = document.querySelector<HTMLElement>('aside[aria-label="Sidebar"]');
  if (labelled) return labelled;
  let best: HTMLElement | null = null;
  let most = 0;
  for (const el of document.querySelectorAll<HTMLElement>('nav, aside')) {
    const n = el.querySelectorAll('a[href]').length;
    if (n > most) {
      most = n;
      best = el;
    }
  }
  return best;
}

/** A section header (Pinned, Starred, Recents…) or a link to a chat, project or other content item. */
function isBoundary(el: Element): boolean {
  if (el.matches('[data-group-toggle]') || el.closest('h2, h3, [data-group-toggle]')) return true;
  return isContentHref(el.getAttribute('href'));
}

/** The nearest scrolling container of `el` inside the sidebar, with `el`'s offset in its content. */
function scrollerOf(el: HTMLElement, root: HTMLElement): { offsetInContent: number; clientHeight: number } | null {
  for (let p = el.parentElement; p && p !== root.parentElement; p = p.parentElement) {
    if (!/(auto|scroll)/.test(getComputedStyle(p).overflowY) || p.scrollHeight <= p.clientHeight) continue;
    const offsetInContent = el.getBoundingClientRect().top - p.getBoundingClientRect().top + p.scrollTop;
    return { offsetInContent, clientHeight: p.clientHeight };
  }
  return null;
}

/**
 * The whole nav item a link belongs to — including extras on the same row, such as the
 * "+" next to Artifacts. Climbs until the parent also holds a link on a *different* row
 * (the next nav item).
 */
function navItemOf(link: HTMLElement): HTMLElement {
  const box = link.getBoundingClientRect();
  const onOtherRow = (a: Element) => Math.abs(a.getBoundingClientRect().top - box.top) > box.height / 2;
  let item: HTMLElement = link;
  while (item.parentElement && !/^(NAV|ASIDE)$/.test(item.parentElement.tagName)) {
    const parent = item.parentElement;
    const current = item;
    // Hover-only extras (Artifacts' "+") have no box while hidden; they're not another row.
    if (visibleNavEls(parent).some((a) => !current.contains(a) && onOtherRow(a))) break;
    item = parent;
  }
  return item;
}

export interface MainNav {
  root: HTMLElement;
  /** the last native nav item (link or button), and its whole row */
  last: HTMLElement;
  item: HTMLElement;
  /** what our host goes right after: the item's group, or the item when it isn't grouped */
  after: HTMLElement;
}

/** Rendered links and buttons inside `el` (not hidden, not ours). */
function visibleNavEls(el: Element): HTMLElement[] {
  return [...el.querySelectorAll<HTMLElement>('a[href], button')].filter((a) => !a.closest(`[${MARK}]`) && a.getClientRects().length > 0);
}

function findMainNav(): MainNav | null {
  const root = sidebarRoot();
  if (!root) return null;
  const rows = visibleNavEls(root).map((el) => ({ group: el, boundary: isBoundary(el) }));
  const last = insertionGroup(rows);
  if (!last) return null;
  const item = navItemOf(last);
  const group = item.parentElement;
  // The item's group, unless that group also holds content (a chat list): never go after a list.
  const siblings = group && group !== root ? visibleNavEls(group).filter((a) => !item.contains(a)) : [];
  const after = group && siblings.length && !siblings.some(isBoundary) ? group : item;
  return { root, last, item, after };
}

/** Text color of a nav row that isn't the current page (active rows are highlighted). */
function restingColor(fallback: HTMLElement, root: HTMLElement): string {
  const idle = [...root.querySelectorAll<HTMLAnchorElement>('a[href]')].find(
    (a) => a.getAttribute('aria-current') !== 'page' && !isBoundary(a) && !location.pathname.startsWith(a.getAttribute('href') ?? '\u0000'),
  );
  return getComputedStyle(idle ?? fallback).color;
}

let host: HTMLElement | null = null;
/** Asks the surface registry for a re-check (set by content/surfaces wiring). */
let requestCheck: () => void = () => undefined;
/** Re-measure when the last item's or the sidebar's width changes (collapse, overlay, resize). */
let sizes: ResizeObserver | null = null;
/** Backup for the ResizeObserver: collapsing flips a class/style on the sidebar itself. */
let rootAttrs: MutationObserver | null = null;
let observed: { root: Element; link: Element } | null = null;
let stopThemeWatch: (() => void) | null = null;
let lastMeasureKey = '';

function remeasure() {
  lastMeasureKey = '';
  requestCheck();
}

function watchSizes(root: Element, link: Element) {
  if (observed?.root === root && observed.link === link) return;
  sizes?.disconnect();
  sizes ??= new ResizeObserver(remeasure);
  sizes.observe(root);
  sizes.observe(link);
  rootAttrs?.disconnect();
  rootAttrs ??= new MutationObserver(remeasure);
  rootAttrs.observe(root, { attributes: true, attributeFilter: ['class', 'style', 'data-state', 'data-collapsed'] });
  observed = { root, link };
}

function measure(nav: MainNav) {
  if (!host) return;
  const link = nav.last;
  const linkRect = link.getBoundingClientRect();
  const icon = link.querySelector('svg, img');
  const iconRect = icon?.getBoundingClientRect();

  // Only geometry that is robust to Claude's markup is copied: the row box and the icon position.
  const iconLeft = iconRect && iconRect.width > 0 ? Math.max(4, Math.round(iconRect.left - linkRect.left)) : 10;
  const iconSize = iconRect && iconRect.width >= 12 && iconRect.width <= 24 ? Math.round(iconRect.width) : 16;
  host.style.marginTop = '0px';
  const hostRect = host.getBoundingClientRect();
  const vars: Record<string, string> = {
    '--cu-sb-inset': `${Math.max(0, Math.round(linkRect.left - hostRect.left))}px`,
    '--cu-sb-width': `${Math.round(linkRect.width)}px`,
    '--cu-sb-h': `${Math.max(32, Math.round(linkRect.height))}px`,
    '--cu-sb-radius': getComputedStyle(link).borderTopLeftRadius || '8px',
    '--cu-sb-icon-left': `${iconLeft}px`,
    '--cu-sb-icon-size': `${iconSize}px`,
    '--cu-sb-text-left': `${iconLeft + iconSize + 10}px`,
    '--cu-sb-color': restingColor(link, nav.root),
    '--cu-font': claudeFont(),
  };
  for (const [k, v] of Object.entries(vars)) host.style.setProperty(k, v);
  // Icon-only only when Claude's own items are (mirrors the whole neighbouring item, never the
  // aside's width: the temporary overlay shows full labels inside a narrow aside).
  host.toggleAttribute('data-compact', isIconOnly(nav.item.getBoundingClientRect().width));

  // Sit one native gap below the last item (absorbs the group's trailing spacer).
  const prev = nav.item.previousElementSibling;
  const gap = prev ? Math.max(0, Math.round(nav.item.getBoundingClientRect().top - prev.getBoundingClientRect().bottom)) : 2;
  const shift = Math.round(nav.item.getBoundingClientRect().bottom + gap - host.getBoundingClientRect().top);
  host.style.marginTop = `${Math.max(-12, Math.min(0, shift))}px`;
}

export interface SidebarInfo {
  state: SidebarState;
  /** our row is in the sidebar right now */
  rowAttached: boolean;
}

let info: SidebarInfo = { state: 'none', rowAttached: false };
const infoListeners = new Set<(info: SidebarInfo) => void>();

function publish(root: HTMLElement | null) {
  const next: SidebarInfo = {
    state: sidebarStateFromWidth(root ? root.getBoundingClientRect().width : null),
    rowAttached: Boolean(host?.isConnected && root?.contains(host)),
  };
  if (next.state === info.state && next.rowAttached === info.rowAttached) return;
  info = next;
  infoListeners.forEach((fn) => fn(next));
}

/** Pinned open / collapsed (decided from the sidebar's rendered width), and whether our row is in it. */
export function watchSidebarState(fn: (info: SidebarInfo) => void): () => void {
  infoListeners.add(fn);
  fn(info);
  return () => infoListeners.delete(fn);
}

/** Where our sidebar row goes. No sidebar, or one showing no nav at all (hidden on a narrow window): not here. */
export function findSidebarAnchor(): AnchorResult<MainNav> {
  const root = sidebarRoot();
  if (!root || !visibleNavEls(root).length) {
    publish(root);
    return { kind: 'not-here' };
  }
  const nav = findMainNav();
  if (!nav) {
    publish(root);
    return { kind: 'missing', note: 'main navigation not found in the sidebar' };
  }
  // Never placed in the wrong spot: a candidate that can't be the main navigation is rejected,
  // so the registry unmounts the row and reports it (the pill takes over).
  const problem = sidebarAnchorProblem({
    state: sidebarStateFromWidth(root.getBoundingClientRect().width),
    itemWidth: nav.item.getBoundingClientRect().width,
    scroller: scrollerOf(nav.item, root),
  });
  const holdsContent = visibleNavEls(nav.item).some(isBoundary);
  if (problem || holdsContent) {
    publish(root);
    return { kind: 'invalid', note: problem ?? 'anchor contains the chat list' };
  }
  return { kind: 'found', anchor: nav };
}

/**
 * Places `el` (the shadow host for our row) right after Claude's main navigation and measures a
 * real nav item. Idempotent: called on every registry check while the anchor is there.
 */
export function placeSidebarHost(el: HTMLElement, nav: MainNav, onLayoutChange: () => void) {
  requestCheck = onLayoutChange;
  if (host !== el) {
    host?.remove();
    host = el;
    lastMeasureKey = '';
  }
  el.setAttribute(MARK, '');
  el.style.display = 'block';
  if (!stopThemeWatch) {
    window.addEventListener('resize', remeasure);
    stopThemeWatch = watchClaudeTheme(() => window.setTimeout(remeasure, 50));
  }
  watchSizes(nav.root, nav.last);
  try {
    if (nav.after.nextElementSibling !== el) {
      // Re-attach the same element (idempotent), so the React root inside it survives Claude's re-renders.
      for (const stale of document.querySelectorAll(`[${MARK}]`)) if (stale !== el) stale.remove();
      nav.after.after(el);
      lastMeasureKey = '';
    }
    const key = `${Math.round(nav.root.getBoundingClientRect().width)}:${Math.round(nav.last.getBoundingClientRect().width)}:${nav.item.getBoundingClientRect().bottom}`;
    if (key !== lastMeasureKey) {
      lastMeasureKey = key;
      measure(nav);
    }
  } catch {
    /* sidebar mid-render — the next check tries again */
  }
  publish(nav.root);
}

/** Removes our row (setting off, or no valid anchor) and stops its watchers. */
export function removeSidebarHost() {
  // Only our own host: a newer copy of the content script may have its own row in place
  // (stale copies are removed when a row is placed).
  host?.remove();
  sizes?.disconnect();
  rootAttrs?.disconnect();
  observed = null;
  window.removeEventListener('resize', remeasure);
  stopThemeWatch?.();
  stopThemeWatch = null;
  lastMeasureKey = '';
  publish(sidebarRoot());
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
  const editor = document.querySelector<HTMLElement>(
    'div[contenteditable="true"].ProseMirror, [contenteditable="true"][role="textbox"], fieldset [contenteditable="true"], fieldset textarea',
  );
  if (!editor || editor.offsetParent === null) return null;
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
