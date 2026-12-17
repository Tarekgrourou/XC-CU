import { useEffect, useState } from 'react';
import { resolveTheme } from '../shared/theme';
import type { ThemePref } from '../shared/types';
import { detectClaudeDark, watchClaudeTheme } from './claudeDom';

/** Dark mode for UI injected into claude.ai: the user's setting, else Claude's own theme. */
export function useClaudeDark(pref: ThemePref | undefined): boolean {
  const [pageDark, setPageDark] = useState(detectClaudeDark);
  useEffect(() => watchClaudeTheme(setPageDark), []);
  return resolveTheme(pref, pageDark) === 'dark';
}
