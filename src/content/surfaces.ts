/* Surface registry runtime (content side). Each surface is a controller that finds its anchor,
 * mounts (idempotently) and unmounts. One throttled MutationObserver re-checks them all; a
 * surface whose anchor should exist but keeps failing is marked `failing` after
 * SURFACE_FAIL_AFTER_MS and shows up in the "Needs attention" notice. Declarations (names,
 * enabled state, fallback) live in shared/surfaces.ts. The DOM-free core is unit-tested. */

import { SURFACE_FAIL_AFTER_MS, type SurfaceId, type SurfaceState, type SurfaceStatus } from '../shared/surfaces';
import { extensionAlive } from '../shared/messaging';
import type { Settings } from '../shared/types';

export type AnchorResult<A> =
  | { kind: 'found'; anchor: A }
  /** this page has no place for the surface (no composer, no sidebar): not an error */
  | { kind: 'not-here' }
  /** the page should have the anchor, but it wasn't found */
  | { kind: 'missing'; note?: string }
  /** a candidate was found but failed validation: nothing is mounted */
  | { kind: 'invalid'; note: string };

export interface SurfaceController<A = unknown> {
  id: SurfaceId;
  enabled: (s: Settings) => boolean;
  find: () => AnchorResult<A>;
  /** must be idempotent: called on every check while the anchor is found */
  mount: (anchor: A) => void;
  unmount: () => void;
}

export interface SurfaceRegistry {
  register: <A>(c: SurfaceController<A>) => void;
  /** re-check every surface (or one) now */
  check: (only?: SurfaceId) => void;
  /** a mounted surface's own report, e.g. 'no-room' when nothing fits */
  report: (id: SurfaceId, state: 'mounted' | 'no-room', note?: string) => void;
  /** a surface managed elsewhere (the background badge, the body widget) */
  setStatic: (id: SurfaceId, state: SurfaceState, note?: string) => void;
  statuses: () => SurfaceStatus[];
  subscribe: (fn: (s: SurfaceStatus[]) => void) => () => void;
  /** unmounts every surface for good (the extension was reloaded or updated under this page) */
  teardown: () => void;
}

export function createSurfaceRegistry(opts: {
  settings: () => Settings;
  now?: () => number;
  failAfterMs?: number;
  /** asks for a later check (used so `failing` flips on even without DOM changes) */
  later?: (ms: number) => void;
}): SurfaceRegistry {
  const now = opts.now ?? Date.now;
  const failAfter = opts.failAfterMs ?? SURFACE_FAIL_AFTER_MS;
  const controllers: SurfaceController<unknown>[] = [];
  const statuses = new Map<SurfaceId, SurfaceStatus>();
  const mounted = new Set<SurfaceId>();
  const failingSince = new Map<SurfaceId, number>();
  const listeners = new Set<(s: SurfaceStatus[]) => void>();

  const list = () => [...statuses.values()];
  const set = (next: SurfaceStatus) => {
    const prev = statuses.get(next.id);
    if (prev && prev.state === next.state && prev.failing === next.failing && prev.note === next.note) return false;
    statuses.set(next.id, next);
    return true;
  };
  const emit = () => {
    const snapshot = list();
    listeners.forEach((fn) => fn(snapshot));
  };

  const unmount = (c: SurfaceController<unknown>) => {
    if (!mounted.delete(c.id)) return;
    try {
      c.unmount();
    } catch {
      /* already gone */
    }
  };

  function step(c: SurfaceController<unknown>): boolean {
    if (!c.enabled(opts.settings())) {
      unmount(c);
      failingSince.delete(c.id);
      return set({ id: c.id, state: 'disabled', failing: false });
    }
    let found: AnchorResult<unknown>;
    try {
      found = c.find();
    } catch (e) {
      found = { kind: 'invalid', note: String(e) };
    }
    if (found.kind === 'found') {
      failingSince.delete(c.id);
      try {
        c.mount(found.anchor);
        mounted.add(c.id);
      } catch (e) {
        // A first mount that throws may have placed something: always unmount.
        mounted.add(c.id);
        unmount(c);
        // Reported at once, and still reported while find() keeps returning this failure.
        if (!failingSince.has(c.id)) failingSince.set(c.id, now() - failAfter);
        return set({ id: c.id, state: 'invalid', failing: true, note: `mount failed: ${e instanceof Error ? e.message : String(e)}` });
      }
      // Keep a surface's own 'no-room' report until it says otherwise.
      const prev = statuses.get(c.id);
      return prev?.state === 'no-room' ? false : set({ id: c.id, state: 'mounted', failing: false });
    }
    // Never left in a wrong place: anything but a valid anchor unmounts.
    unmount(c);
    if (found.kind === 'not-here') {
      failingSince.delete(c.id);
      return set({ id: c.id, state: 'not-here', failing: false });
    }
    const since = failingSince.get(c.id) ?? now();
    if (!failingSince.has(c.id)) {
      failingSince.set(c.id, since);
      opts.later?.(failAfter + 50);
    }
    return set({
      id: c.id,
      state: found.kind === 'missing' ? 'anchor-missing' : 'invalid',
      failing: now() - since >= failAfter,
      note: found.note,
    });
  }

  return {
    register(c) {
      if (controllers.some((x) => x.id === c.id)) return;
      controllers.push(c as SurfaceController<unknown>);
    },
    check(only) {
      let changed = false;
      for (const c of controllers) if (!only || c.id === only) changed = step(c) || changed;
      if (changed) emit();
    },
    report(id, state, note) {
      if (!mounted.has(id)) return;
      if (set({ id, state, failing: false, note })) emit();
    },
    setStatic(id, state, note) {
      if (set({ id, state, failing: false, note })) emit();
    },
    statuses: list,
    subscribe(fn) {
      listeners.add(fn);
      fn(list());
      return () => listeners.delete(fn);
    },
    teardown() {
      for (const c of controllers) unmount(c);
      controllers.length = 0;
    },
  };
}

// ---- idempotent host placement ----------------------------------------------------------

interface NodeLike {
  parentNode: unknown;
  remove(): void;
}

/**
 * Puts `host` in `parent` exactly once: copies left behind by an earlier content script (same
 * marker attribute) are removed, and an already-placed host is not appended again.
 */
export function attachHost<N extends NodeLike>(
  doc: { querySelectorAll(sel: string): ArrayLike<NodeLike> },
  parent: { appendChild(n: N): unknown },
  host: N,
  mark: string,
): void {
  for (const el of Array.from(doc.querySelectorAll(`[${mark}]`))) if (el !== host) el.remove();
  if (host.parentNode !== parent) parent.appendChild(host);
}

// ---- the shared observer -------------------------------------------------------------------

/**
 * One throttled observer for every surface: DOM changes, resizes and route changes. When the
 * extension is reloaded or updated under an open page, this copy of the content script is
 * orphaned (its chrome.* APIs are gone): everything it mounted is removed rather than left
 * showing frozen numbers, and `onDead` runs once.
 */
export function startSurfaceObserver(registry: SurfaceRegistry, throttleMs = 250, onDead?: () => void): () => void {
  let timer = 0;
  const schedule = () => {
    if (!timer) timer = window.setTimeout(run, throttleMs);
  };
  const stop = () => {
    mo.disconnect();
    window.removeEventListener('resize', schedule);
    window.clearTimeout(timer);
  };
  function run() {
    timer = 0;
    if (!extensionAlive()) {
      stop();
      registry.teardown();
      onDead?.();
      return;
    }
    registry.check();
  }
  const mo = new MutationObserver(schedule);
  mo.observe(document.body, { childList: true, subtree: true });
  window.addEventListener('resize', schedule);
  registry.check();
  return stop;
}
