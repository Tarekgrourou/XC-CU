/* Every surface on claude.ai, registered with the one registry (surfaceStore). Each controller
 * says how it finds its anchor and how it mounts; the registry's shared rules do the rest
 * (render nothing without a valid anchor, throttled re-checks, idempotent mounts, failures
 * reported by name). The toolbar badge lives in the background and is only listed here. */

import { createRoot } from 'react-dom/client';
import css from '../styles/content.css?inline';
import { largestGap } from '../shared/surfaces';
import type { Settings } from '../shared/types';
import { composerRowOccupied, OWN_HOST_ATTR, findComposerFooterAnchor, findSidebarAnchor, placeSidebarHost, removeSidebarHost, type ComposerFooter, type SidebarAnchorFound } from './claudeDom';
import { ComposerLine } from './ComposerLine';
import { extensionAlive } from '../shared/messaging';
import { SidebarRows } from './SidebarRows';
import { setSurfaceSettings, surfaces } from './surfaceStore';
import { attachHost, startSurfaceObserver } from './surfaces';
import { Widget } from './Widget';

const WIDGET_HOST_ID = 'claude-usage-ext-root';
const COMPOSER_MARK = 'data-cu-composer';

function applyStyles(shadow: ShadowRoot) {
  try {
    // Constructable sheets aren't subject to the page's style-src CSP.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    shadow.adoptedStyleSheets = [sheet];
  } catch {
    const style = document.createElement('style');
    style.textContent = css;
    shadow.appendChild(style);
  }
}

/** A shadow host with a React root rendering `render(host)`; created once per surface. */
function shadowHost(render: (host: HTMLElement) => JSX.Element): HTMLElement {
  const el = document.createElement('div');
  // Marks every host of ours (panel, row, composer line), so a click in one doesn't fold the panel.
  el.setAttribute(OWN_HOST_ATTR, '');
  const shadow = el.attachShadow({ mode: 'open' });
  applyStyles(shadow);
  const mount = document.createElement('div');
  mount.style.height = '100%';
  shadow.appendChild(mount);
  createRoot(mount).render(render(el));
  return el;
}

// ---- panel + pill: one body-level host -------------------------------------------------------

let widgetHost: HTMLElement | null = null;

function mountWidget() {
  if (widgetHost?.isConnected) return;
  if (!widgetHost) {
    document.getElementById(WIDGET_HOST_ID)?.remove(); // left by an earlier copy of the content script
    widgetHost = shadowHost(() => <Widget />);
    widgetHost.id = WIDGET_HOST_ID;
    // Lets page-geometry checks (claudeDom.watchRightPanel) ignore our own floating UI.
    widgetHost.setAttribute('data-cu-root', '');
  }
  document.body.appendChild(widgetHost);
}

// ---- sidebar row -----------------------------------------------------------------------------

let sidebarHost: HTMLElement | null = null;
const getSidebarHost = () => (sidebarHost ??= shadowHost((host) => <SidebarRows host={host} />));

// ---- composer line ---------------------------------------------------------------------------

let composerHost: HTMLElement | null = null;
let composerRow: HTMLElement | null = null;
let rowSize: ResizeObserver | null = null;

function getComposerHost(): HTMLElement {
  if (!composerHost) {
    composerHost = shadowHost((host) => <ComposerLine host={host} />);
    composerHost.setAttribute(COMPOSER_MARK, '');
    // Out of the row's flow: it never pushes, wraps or overlaps Claude's own items.
    Object.assign(composerHost.style, { position: 'absolute', zIndex: '1', overflow: 'hidden', display: 'block' });
  }
  return composerHost;
}

/** Sizes the host to the widest free gap in the footer row (between Claude's items). */
function layoutComposerHost() {
  const host = composerHost;
  const row = composerRow;
  if (!host || !row || !host.isConnected) return;
  const r = row.getBoundingClientRect();
  const gap = largestGap({ left: r.left, right: r.right }, composerRowOccupied(row, host), 12);
  const origin = (host.offsetParent ?? row).getBoundingClientRect();
  const width = gap ? Math.floor(gap.right - gap.left) : 0;
  Object.assign(host.style, {
    left: `${Math.round((gap?.left ?? r.left) - origin.left)}px`,
    top: `${Math.round(r.top - origin.top)}px`,
    height: `${Math.round(r.height)}px`,
    width: `${width}px`,
  });
  if (host.getAttribute('data-width') !== String(width)) host.setAttribute('data-width', String(width));
  const rowWidth = String(Math.round(r.width));
  if (host.getAttribute('data-row-width') !== rowWidth) host.setAttribute('data-row-width', rowWidth);
}

function mountComposerLine({ row }: ComposerFooter) {
  const host = getComposerHost();
  attachHost<HTMLElement>(document, row, host, COMPOSER_MARK);
  if (composerRow !== row) {
    composerRow = row;
    rowSize?.disconnect();
    rowSize = new ResizeObserver(layoutComposerHost);
    rowSize.observe(row);
  }
  layoutComposerHost();
}

function unmountComposerLine() {
  rowSize?.disconnect();
  rowSize = null;
  composerRow = null;
  // Only our own host (stale copies from an earlier content script are removed on mount).
  composerHost?.remove();
}

// ---- registration ----------------------------------------------------------------------------

export function startSurfaces(settings: Settings): (next: Settings) => void {
  setSurfaceSettings(settings);
  surfaces.setStatic('badge', settings.showBadge ? 'mounted' : 'disabled', 'in the browser toolbar');

  for (const id of ['panel', 'pill'] as const) {
    surfaces.register<HTMLElement>({
      id,
      enabled: () => true,
      find: () => (document.body ? { kind: 'found', anchor: document.body } : { kind: 'not-here' }),
      mount: () => mountWidget(),
      unmount: () => undefined, // always on; the Widget decides what's visible
    });
  }

  surfaces.register<SidebarAnchorFound>({
    id: 'sidebarRow',
    enabled: (s) => s.showSidebarItem,
    find: findSidebarAnchor,
    mount: (found) => placeSidebarHost(getSidebarHost(), found, () => surfaces.check('sidebarRow')),
    unmount: removeSidebarHost,
  });

  surfaces.register<ComposerFooter>({
    id: 'composerLine',
    enabled: (s) => s.composerLine,
    find: findComposerFooterAnchor,
    mount: mountComposerLine,
    unmount: unmountComposerLine,
  });

  // If the app ever re-renders <body>'s children, put the widget host back.
  const reattach = new MutationObserver(() => {
    if (widgetHost && !widgetHost.isConnected && extensionAlive()) document.body.appendChild(widgetHost);
  });
  reattach.observe(document.body, { childList: true });
  // Orphaned by an extension reload/update: remove the panel and pill too.
  startSurfaceObserver(surfaces, 250, () => {
    reattach.disconnect();
    widgetHost?.remove();
  });

  return (next) => {
    setSurfaceSettings(next);
    surfaces.setStatic('badge', next.showBadge ? 'mounted' : 'disabled', 'in the browser toolbar');
    surfaces.check();
  };
}
