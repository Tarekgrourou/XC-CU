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

// ---- sidebar rows ---------------------------------------------------------------

/* Our sidebar rows live in their own shadow root (see content/SidebarRows.tsx), so
 * Claude's CSS never touches them. This module only anchors that host inside
 * Claude's nav and measures a real nav row, so our rows line up with Claude's:
 * icon column, text column, height, radius, font and text color. (Cloning
 * Claude's own rows proved fragile — they depend on parent structure and state.) */

const MARK = 'data-cu-sidebar';
/** Claude nav rows to anchor after, in order of preference. */
const ANCHOR_HREFS = ['/artifacts', '/projects', '/recents', '/code'];
/** A nav narrower than this is Claude's collapsed, icon-only sidebar. */
const COMPACT_NAV_WIDTH = 90;

function findAnchor(): HTMLAnchorElement | null {
  for (const href of ANCHOR_HREFS) {
    const link = [...document.querySelectorAll<HTMLAnchorElement>(`nav a[href="${href}"], aside a[href="${href}"]`)].find(
      (a) => a.offsetParent !== null,
    );
    if (link) return link;
  }
  return null;
}

/** Climb single-child wrappers (e.g. <li><a/></li>) to the element that is one row of the list. */
function rowOf(link: HTMLElement): HTMLElement {
  let row: HTMLElement = link;
  while (row.parentElement && row.parentElement.children.length === 1 && !/^(NAV|ASIDE|UL|OL)$/.test(row.parentElement.tagName)) {
    row = row.parentElement;
  }
  return row;
}

/** Text color of a nav row that isn't the current page (active rows are highlighted). */
function restingColor(fallback: HTMLElement): string {
  const idle = [...document.querySelectorAll<HTMLAnchorElement>('nav a[href], aside a[href]')].find(
    (a) => a.offsetParent !== null && a.getAttribute('aria-current') !== 'page' && ANCHOR_HREFS.includes(a.getAttribute('href') ?? '') && !location.pathname.startsWith(a.getAttribute('href') ?? '\u0000'),
  );
  return getComputedStyle(idle ?? fallback).color;
}

let host: HTMLElement | null = null;
let observer: MutationObserver | null = null;
let scheduled = 0;
let lastNavWidth = -1;
/**
 * Collapsing Claude's sidebar may change only a class and a width — no child nodes —
 * so watch the nav's size and its own attributes too.
 */
let navResize: ResizeObserver | null = null;
/** The nav's text color changes with Claude's theme, so measurements must follow it. */
let stopThemeWatch: (() => void) | null = null;
let navAttrs: MutationObserver | null = null;
let observedNav: Element | null = null;

function remeasure() {
  lastNavWidth = -1;
  schedule();
}

function watchNav(nav: Element | null) {
  if (nav === observedNav) return;
  navResize?.disconnect();
  navAttrs?.disconnect();
  observedNav = nav;
  if (!nav) return;
  navResize ??= new ResizeObserver(remeasure);
  navAttrs ??= new MutationObserver(remeasure);
  navResize.observe(nav);
  navAttrs.observe(nav, { attributes: true, attributeFilter: ['class', 'style', 'data-state', 'data-collapsed', 'aria-expanded'] });
}

function measure(link: HTMLAnchorElement) {
  if (!host) return;
  const row = rowOf(link);
  const rowRect = row.getBoundingClientRect();
  const linkRect = link.getBoundingClientRect();
  const icon = link.querySelector('svg, img');
  const iconRect = icon?.getBoundingClientRect();
  const nav = link.closest('nav, aside') as HTMLElement | null;
  const navWidth = nav?.getBoundingClientRect().width ?? rowRect.width;
  lastNavWidth = navWidth;

  // Only geometry that is robust to Claude's markup is copied: the row box and the
  // icon position. Type comes from Claude's UI font (body), text sits a fixed gap
  // after the icon — label-level measurements proved unreliable on the live site.
  const iconLeft = iconRect && iconRect.width > 0 ? Math.max(4, Math.round(iconRect.left - linkRect.left)) : 10;
  const iconSize = iconRect && iconRect.width >= 12 && iconRect.width <= 24 ? Math.round(iconRect.width) : 16;
  const vars: Record<string, string> = {
    '--cu-sb-inset': `${Math.max(0, Math.round(linkRect.left - rowRect.left))}px`,
    '--cu-sb-width': `${Math.round(linkRect.width)}px`,
    '--cu-sb-h': `${Math.max(32, Math.round(linkRect.height))}px`,
    '--cu-sb-radius': getComputedStyle(link).borderTopLeftRadius || '8px',
    '--cu-sb-icon-left': `${iconLeft}px`,
    '--cu-sb-icon-size': `${iconSize}px`,
    '--cu-sb-text-left': `${iconLeft + iconSize + 10}px`,
    '--cu-sb-color': restingColor(link),
    '--cu-font': claudeFont(),
  };
  for (const [k, v] of Object.entries(vars)) host.style.setProperty(k, v);
  host.toggleAttribute('data-compact', navWidth < COMPACT_NAV_WIDTH);
}

function ensureHost() {
  scheduled = 0;
  if (!host) return;
  const link = findAnchor();
  if (!link) return;
  const row = rowOf(link);
  watchNav(link.closest('nav, aside'));
  try {
    if (row.nextElementSibling !== host) {
      // Re-attach the same element, so the React root inside it survives Claude's re-renders.
      row.after(host);
      measure(link);
      return;
    }
    const navWidth = (link.closest('nav, aside') as HTMLElement | null)?.getBoundingClientRect().width ?? -1;
    if (navWidth !== lastNavWidth) measure(link);
  } catch {
    /* sidebar mid-render — the observer will try again */
  }
}

function schedule() {
  if (!scheduled) scheduled = window.setTimeout(ensureHost, 250);
}


/**
 * Places `el` (the shadow host for our rows) in Claude's sidebar and keeps it
 * there as Claude re-renders; `null` removes it.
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
    lastNavWidth = -1;
    ensureHost();
  } else if (observer) {
    observer.disconnect();
    observer = null;
    watchNav(null);
    window.removeEventListener('resize', remeasure);
    stopThemeWatch?.();
    stopThemeWatch = null;
  }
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
