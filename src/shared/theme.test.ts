import { expect, it } from 'vitest';
import { resolveTheme } from './theme';

it('uses the host theme for Auto and settings that have yet to load', () => {
  for (const pref of ['auto', undefined] as const) {
    expect(resolveTheme(pref, false)).toBe('light');
    expect(resolveTheme(pref, true)).toBe('dark');
  }
});

it('preserves explicit theme choices when the host disagrees', () => {
  expect(resolveTheme('light', true)).toBe('light');
  expect(resolveTheme('dark', false)).toBe('dark');
});
