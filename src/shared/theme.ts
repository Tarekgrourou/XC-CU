import type { ThemePref } from './types';

/** Auto uses the appearance of the surface's host. */
export function resolveTheme(pref: ThemePref | undefined, hostDark: boolean): 'light' | 'dark' {
  return pref === 'dark' || (pref !== 'light' && hostDark) ? 'dark' : 'light';
}
