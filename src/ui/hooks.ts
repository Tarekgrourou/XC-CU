import { useEffect, useMemo, useState } from 'react';
import { computeStats, type Stats } from '../shared/stats';
import { FIELD_BY_KEY, normalizeHealth, normalizeSettings, normalizeUi, readStore } from '../shared/storage';
import type { StoreState, ThemePref } from '../shared/types';

function normalize(field: keyof StoreState, value: unknown): StoreState[keyof StoreState] {
  switch (field) {
    case 'events':
    case 'limitHistory':
      return (value as never[]) ?? [];
    case 'conversations':
      return (value as StoreState['conversations']) ?? {};
    case 'calibration':
      return (value as StoreState['calibration']) ?? {};
    case 'limits':
      return (value as StoreState['limits']) ?? null;
    case 'settings':
      return normalizeSettings(value);
    case 'ui':
      return normalizeUi(value);
    case 'health':
      return normalizeHealth(value);
  }
}

/** Live view of chrome.storage.local. */
export function useStore(): StoreState | null {
  const [state, setState] = useState<StoreState | null>(null);

  useEffect(() => {
    let alive = true;
    let loaded = false;
    let stale = false;
    const load = (): Promise<void> =>
      readStore()
        .then((s): Promise<void> | void => {
          if (!alive) return;
          // A change landed while this read was in flight: read again rather than keep an older value.
          if (stale) {
            stale = false;
            return load();
          }
          loaded = true;
          setState(s);
        })
        .catch(() => undefined);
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

  return state;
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
  useEffect(() => {
    document.body.classList.toggle('cu-dark', dark);
  }, [dark]);
}
