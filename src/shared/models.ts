import type { ModelFamily } from './types';

export const FAMILIES: ModelFamily[] = ['opus', 'sonnet', 'haiku', 'other'];

export const FAMILY_LABEL: Record<ModelFamily, string> = {
  opus: 'Opus',
  sonnet: 'Sonnet',
  haiku: 'Haiku',
  other: 'Other',
};

/** Tailwind background class per family (colors live in tokens.css, validated for CVD). */
export const FAMILY_BG: Record<ModelFamily, string> = {
  opus: 'bg-opus',
  sonnet: 'bg-sonnet',
  haiku: 'bg-haiku',
  other: 'bg-other',
};

/** CSS color per family for SVG fills. */
export const FAMILY_COLOR: Record<ModelFamily, string> = {
  opus: 'rgb(var(--cu-opus))',
  sonnet: 'rgb(var(--cu-sonnet))',
  haiku: 'rgb(var(--cu-haiku))',
  other: 'rgb(var(--cu-other))',
};

export function familyOf(model: string | undefined | null): ModelFamily {
  const m = (model ?? '').toLowerCase();
  if (m.includes('opus')) return 'opus';
  if (m.includes('sonnet')) return 'sonnet';
  if (m.includes('haiku')) return 'haiku';
  return 'other';
}

/** "claude-sonnet-4-5-20250929" → "Sonnet 4.5" */
export function prettyModel(model: string): string {
  const m = model.toLowerCase();
  const family = familyOf(m);
  if (family === 'other') return model || 'Unknown';
  const version = m
    .replace(/^claude-/, '')
    .replace(family, '')
    .replace(/-?\d{8}$/, '')
    .split('-')
    .filter((p) => /^\d+$/.test(p))
    .join('.');
  return version ? `${FAMILY_LABEL[family]} ${version}` : FAMILY_LABEL[family];
}
