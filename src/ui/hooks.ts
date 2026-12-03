import { useEffect, useMemo, useRef, useState } from 'react';
import { computeStats, type Stats } from '../shared/stats';
import { DAY, PANEL_EVENT_DAYS } from '../shared/constants';
import { fetchEvents, FIELD_BY_KEY, normalizeHealth, normalizeSettings, normalizeUi, readStore } from '../shared/storage';
import { limitsUnreadable } from '../shared/health';
import { computeLimitsState, type LimitsState, type LimitsStateInput } from '../shared/limits-state';
import type { EventsQuery, StoreState, ThemePref } from '../shared/types';

function normalize(field: keyof StoreState, value: unknown): StoreState[keyof StoreState] {
  switch (field) {
    case 'events':
    case 'limitHistory':
    case 'replyCosts':
      return (value as never[]) ?? [];
    case 'conversations':
      return (value as StoreState['conversations']) ?? {};
    case 'surfaceHealth':
      return (value as StoreState['surfaceHealth']) ?? {};
    case 'limits':
      return (value as StoreState['limits']) ?? null;
    case 'settings':
      return normalizeSettings(value);
    case 'ui':
      return normalizeUi(value);
    case 'health':
      return normalizeHealth(value);
    case 'eventsInfo':
    case 'migration':
      return (value as never) ?? null;
  }
}

/**
 * Which tracked replies a view needs: none, all of them (popup, export), or the claude.ai panel's
 * share — the last PANEL_EVENT_DAYS days plus every reply of the open chat.
 */
export type EventsScope = null | 'all' | { conversationId: string | null };

function toQuery(scope: EventsScope): EventsQuery | null {
  if (scope === null) return null;
  if (scope === 'all') return {};
  return { since: Date.now() - PANEL_EVENT_DAYS * DAY, conversationId: scope.conversationId };
}

const scopeKey = (scope: EventsScope) => (scope === null ? '' : scope === 'all' ? 'all' : `chat:${scope.conversationId ?? ''}`);

/** Live view of chrome.storage.local, plus the tracked replies `scope` asks for (fetched from the
 * background again whenever `cu.eventsInfo` changes or the scope does). */
export function useStore(scope: EventsScope = null): StoreState | null {
  const [state, setState] = useState<StoreState | null>(null);
  const key = scopeKey(scope);
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  /** scope + eventsInfo.rev of the events in `state` */
  const fetched = useRef<string | null>(null);

  useEffect(() => {
    let alive = true;
    let loaded = false;
    let stale = false;
    const load = (): Promise<void> => {
      const want = `${scopeKey(scopeRef.current)}@`;
      return readStore(toQuery(scopeRef.current))
        .then((s): Promise<void> | void => {
          if (!alive) return;
          // A change landed while this read was in flight: read again rather than keep an older value.
          if (stale) {
            stale = false;
            return load();
          }
          loaded = true;
          fetched.current = `${want}${s.eventsInfo?.rev ?? ''}`;
          setState(s);
        })
        .catch(() => undefined);
    };
    void load();

    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local') return;
      if (!loaded) {
        stale = true;
        return;
      }
      setState((prev) => {
        if (!prev) return prev;
        let next: StoreState | null = null;
        for (const [key, change] of Object.entries(changes)) {
          const field = FIELD_BY_KEY[key];
          if (!field) continue;
          next ??= { ...prev };
          (next as unknown as Record<string, unknown>)[field] = normalize(field, change.newValue);
        }
        return next ?? prev;
      });
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => {
      alive = false;
      try {
        chrome.storage.onChanged.removeListener(onChange);
      } catch {
        /* extension context gone */
      }
    };
  }, []);

  // Replies changed (cu.eventsInfo) or the scope did (another chat): read them again.
  const rev = state?.eventsInfo?.rev ?? '';
  const hasState = state !== null;
  useEffect(() => {
    if (!hasState) return;
    const want = `${key}@${rev}`;
    if (fetched.current === want) return;
    fetched.current = want;
    const query = toQuery(scopeRef.current);
    if (!query) {
      setState((prev) => (prev && prev.events.length ? { ...prev, events: [] } : prev));
      return;
    }
    let alive = true;
    void fetchEvents(query).then((events) => {
      if (alive && events) setState((prev) => (prev ? { ...prev, events } : prev));
    });
    return () => {
      alive = false;
    };
  }, [hasState, key, rev]);

  return state;
}

/** What the limits mean now (shared/limits-state.ts): urgency, hero, levels, strings, reply cost. */
export function useLimitsState(
  state: StoreState | null,
  now: number,
  extra: Pick<LimitsStateInput, 'sessionOverride' | 'activeModel'> = {},
): LimitsState | null {
  const { sessionOverride = null, activeModel = null } = extra;
  return useMemo(
    () =>
      state
        ? computeLimitsState({
            limits: state.limits,
            now,
            nearLimitPct: state.settings.nearLimitPct,
            recentFamilies: state.eventsInfo?.recentFamilies,
            replyCosts: state.replyCosts,
            unreadable: limitsUnreadable(state.health),
            sessionOverride,
            activeModel,
          })
        : null,
    [state, now, sessionOverride, activeModel],
  );
}

/** Current time, re-rendered every `intervalMs` (drives countdowns). */
export function useNow(intervalMs = 15_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    const onVisible = () => document.visibilityState === 'visible' && setNow(Date.now());
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [intervalMs]);
  return now;
}

/** Stats recompute when data changes, and at most once a minute otherwise. */
export function useStats(state: StoreState | null, now: number): Stats | null {
  const minute = Math.floor(now / 60_000);
  return useMemo(
    () => (state ? computeStats(state.events, state.conversations, minute * 60_000 + 59_999) : null),
    [state?.events, state?.conversations, minute],
  );
}

/** Extension pages (popup, options): follow the setting, else the OS theme. */
export function useDocumentTheme(pref: ThemePref | undefined) {
  const [osDark, setOsDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const on = () => setOsDark(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const dark = pref === 'dark' || (pref !== 'light' && osDark);
  // design/tokens.css and base.css switch on data-theme (Auto is resolved here, from the OS).
  useEffect(() => {
    document.body.setAttribute('data-theme', dark ? 'dark' : 'light');
  }, [dark]);
}

/** navigator.onLine, live. */
export function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}
