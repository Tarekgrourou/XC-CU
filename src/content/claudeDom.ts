import { ICON_ONLY_BELOW_PX, insertionGroup, rightPanelOffset, sidebarStateFromWidth, type Box, type SidebarState } from './placement';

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
/** Links into the content lists (projects, chats) — the main navigation ended before them. */
const CONTENT_LINK = /\/(chat|project)\//;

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

/** A section header (Pinned, Starred, Recents…) or a project/chat link. */
function isBoundary(el: Element): boolean {
  if (el.matches('[data-group-toggle]') || el.closest('h2, h3, [data-group-toggle]')) return true;
  return CONTENT_LINK.test(el.getAttribute('href') ?? '');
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

interface MainNav {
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
  const after = group && group !== root && visibleNavEls(group).some((a) => !item.contains(a)) ? group : item;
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
let observer: MutationObserver | null = null;
let scheduled = 0;
/** Re-measure when the last item's or the sidebar's width changes (collapse, overlay, resize). */
let sizes: ResizeObserver | null = null;
/** Backup for the ResizeObserver: collapsing flips a class/style on the sidebar itself. */
let rootAttrs: MutationObserver | null = null;
let observed: { root: Element; link: Element } | null = null;
let stopThemeWatch: (() => void) | null = null;
let lastMeasureKey = '';

function remeasure() {
  lastMeasureKey = '';
  schedule();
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
  // Icon-only only when Claude's own items are (mirrors the neighbours, never the aside's width:
  // the temporary overlay shows full labels inside a narrow aside).
  host.toggleAttribute('data-compact', linkRect.width > 0 && linkRect.width < ICON_ONLY_BELOW_PX);

  // Sit one native gap below the last item (absorbs the group's trailing spacer).
  const prev = nav.item.previousElementSibling;
  const gap = prev ? Math.max(0, Math.round(nav.item.getBoundingClientRect().top - prev.getBoundingClientRect().bottom)) : 2;
  const shift = Math.round(nav.item.getBoundingClientRect().bottom + gap - host.getBoundingClientRect().top);
  host.style.marginTop = `${Math.max(-12, Math.min(0, shift))}px`;
}

// ---- sidebar state (for the floating pill) ----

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

/** Hosts left behind by an earlier copy of the content script (e.g. after an extension reload). */
function removeStaleHosts() {
  for (const el of document.querySelectorAll(`[${MARK}]`)) if (el !== host) el.remove();
}

function ensureHost() {
  scheduled = 0;
  removeStaleHosts();
  const nav = host ? findMainNav() : null;
  if (!host || !nav) return publish(sidebarRoot());
  watchSizes(nav.root, nav.last);
  try {
    if (nav.after.nextElementSibling !== host) {
      // Re-attach the same element (idempotent), so the React root inside it survives Claude's re-renders.
      nav.after.after(host);
      lastMeasureKey = '';
    }
    const key = `${Math.round(nav.root.getBoundingClientRect().width)}:${Math.round(nav.last.getBoundingClientRect().width)}:${nav.item.getBoundingClientRect().bottom}`;
    if (key !== lastMeasureKey) {
      lastMeasureKey = key;
      measure(nav);
    }
  } catch {
    /* sidebar mid-render — the observer will try again */
  }
  publish(nav.root);
}

function schedule() {
  if (!scheduled) scheduled = window.setTimeout(ensureHost, 250);
}

/**
 * Places `el` (the shadow host for our row) in Claude's sidebar and keeps it there as Claude
 * re-renders; `null` removes it.
 */
export function setSidebarHost(el: HTMLElement | null) {
  if (host && host !== el) host.remove();
  host = el;
  if (host) {
    host.setAttribute(MARK, '');
    host.style.display = 'block';
    if (!observer) {
      // Claude is a SPA: the sidebar re-renders on navigation and collapse, so keep re-checking.
      observer = new MutationObserver(schedule);
      observer.observe(document.body, { childList: true, subtree: true });
      window.addEventListener('resize', remeasure);
      stopThemeWatch = watchClaudeTheme(() => window.setTimeout(remeasure, 50));
    }
    lastMeasureKey = '';
    ensureHost();
  } else {
    publish(sidebarRoot());
    if (observer) {
      observer.disconnect();
      observer = null;
      sizes?.disconnect();
      rootAttrs?.disconnect();
      observed = null;
      window.removeEventListener('resize', remeasure);
      stopThemeWatch?.();
      stopThemeWatch = null;
    }
  }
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

/** Claude's message box, for positioning the long-chat hint. Null when not on screen. */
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

/**
 * On-screen boxes of the page's headings (the new-chat greeting, the chat title bar),
 * which overlays such as the context hint must never cover. Our own UI lives in shadow
 * roots, so it's never matched here.
 */
export function pageHeadingRects(): DOMRect[] {
  return [...document.querySelectorAll<HTMLElement>('main h1, main h2, h1, header, [data-testid="chat-title"]')]
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight);
}

/** Use Claude's own "New chat" link so navigation stays in-app. */
export function startNewChat() {
  const link = document.querySelector<HTMLAnchorElement>('a[href="/new"]');
  if (link) link.click();
  else location.assign('/new');
}

/** Opens a chat, via Claude's own sidebar link when there is one (keeps navigation in-app). */
export function openChat(id: string) {
  const link = document.querySelector<HTMLAnchorElement>(`a[href="/chat/${id}"]`);
  if (link) link.click();
  else location.assign(`/chat/${id}`);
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
