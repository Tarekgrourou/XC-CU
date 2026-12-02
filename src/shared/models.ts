/* Model identifiers, parsed generically: any "claude-<family>-<version>" id
 * yields its own family and version, so new families (and versions) show up on
 * their own without code changes. Nothing is ever folded into another family. */

import type { ModelFamily } from './types';

export interface ParsedModel {
  /** lowercase family, e.g. "sonnet"; "unknown" when the id can't be parsed */
  family: ModelFamily;
  /** dotted version, e.g. "4.5"; "" when absent */
  version: string;
  /** display label, e.g. "Sonnet 4.5" */
  label: string;
}

export const UNKNOWN_FAMILY = 'unknown';

const titleCase = (s: string) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());

/**
 * "claude-sonnet-4-5-20250929" → sonnet 4.5 · "claude-3-5-haiku-20241022" → haiku 3.5 ·
 * "claude-opus-4-1" → opus 4.1 · "claude-fable-5-1" → fable 5.1 · "claude-mythos" → mythos.
 * Dates, "latest", provider prefixes and suffixes like "@20250929" / "-v1:0" are ignored.
 */
export function parseModel(id: string | null | undefined): ParsedModel {
  const raw = (id ?? '').toLowerCase().trim();
  const body = raw
    .replace(/^.*?claude-/, '') // provider prefixes such as "anthropic.claude-"
    .replace(/[@:].*$/, '') // "@20250929", ":0"
    .replace(/-v\d+$/, '')
    .replace(/-latest$/, '');
  const parts = body.split(/[-_.\s]+/).filter(Boolean);
  const words: string[] = [];
  const numbers: string[] = [];
  for (const p of parts) {
    if (/^\d{8}$/.test(p)) continue; // release date
    if (/^\d+$/.test(p)) numbers.push(String(Number(p)));
    else if (/^[a-z][a-z0-9]*$/.test(p)) words.push(p);
  }
  // Nothing reported at all: the only case that is "unknown".
  if (!raw || raw === UNKNOWN_FAMILY) return { family: UNKNOWN_FAMILY, version: '', label: 'Unknown model' };
  // Any other id is kept as its own family — never dropped or merged with other models.
  if (!raw.includes('claude') || words.length === 0) {
    const family = raw.replace(/[@:].*$/, '').replace(/-\d{8}$/, '');
    return { family, version: numbers.join('.'), label: id!.trim() };
  }
  const family = words.join(' ');
  const version = numbers.join('.');
  return { family, version, label: version ? `${titleCase(family)} ${version}` : titleCase(family) };
}

export function familyOf(model: string | null | undefined): ModelFamily {
  return parseModel(model).family;
}

export function familyLabel(family: ModelFamily): string {
  if (family === UNKNOWN_FAMILY) return 'Unknown';
  // Claude families are words ("sonnet", "opus"); anything else is a raw id, shown as is.
  return /^[a-z ]+$/.test(family) ? titleCase(family) : family;
}

export function prettyModel(model: string): string {
  return parseModel(model).label;
}

// ---- colors (validated for CVD separation and contrast in both themes; see tokens.css) ----

const KNOWN_COLOR: Record<string, string> = {
  opus: 'rgb(var(--cu-opus))',
  sonnet: 'rgb(var(--cu-sonnet))',
  haiku: 'rgb(var(--cu-haiku))',
  [UNKNOWN_FAMILY]: 'rgb(var(--cu-other))',
};
const EXTRA_COLORS = ['rgb(var(--cu-fam-1))', 'rgb(var(--cu-fam-2))', 'rgb(var(--cu-fam-3))'];

/** Stable color per family: fixed for known families, a hash-chosen extra slot for new ones. */
export function familyColor(family: ModelFamily): string {
  if (KNOWN_COLOR[family]) return KNOWN_COLOR[family];
  let h = 0;
  for (const c of family) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return EXTRA_COLORS[h % EXTRA_COLORS.length];
}

/** Display order: the three long-standing families first, then others alphabetically, unknown last. */
export function compareFamilies(a: ModelFamily, b: ModelFamily): number {
  const rank = (f: string) => (f === UNKNOWN_FAMILY ? 99 : ['opus', 'sonnet', 'haiku'].indexOf(f) + 1 || 50);
  return rank(a) - rank(b) || a.localeCompare(b);
}

// ---- context windows ----

/**
 * Context window per family/version, first match wins. claude.ai's windows are
 * not published per plan in a machine-readable way, so this table holds defaults.
 * `verified: false` means nobody has confirmed the figure on claude.ai for current
 * models: it is shown as assumed (v2 step 3: no guessing; still open in HANDOFF §11).
 * Set `verified: true` only for a figure checked against claude.ai.
 */
export const CONTEXT_WINDOWS: Array<{ family?: string; minVersion?: number; tokens: number; verified: boolean }> = [
  { family: 'opus', tokens: 200_000, verified: false },
  { family: 'sonnet', tokens: 200_000, verified: false },
  { family: 'haiku', tokens: 200_000, verified: false },
];
export const DEFAULT_CONTEXT_WINDOW = 200_000;

export interface ContextWindow {
  tokens: number;
  /** true only for a verified table entry; false (assumed) when unverified, unknown or not in the table */
  known: boolean;
  model: ParsedModel | null;
}

export function contextWindowFor(model: string | null | undefined): ContextWindow {
  if (!model) return { tokens: DEFAULT_CONTEXT_WINDOW, known: false, model: null };
  const parsed = parseModel(model);
  const v = parseFloat(parsed.version) || 0;
  const hit = CONTEXT_WINDOWS.find((e) => (!e.family || e.family === parsed.family) && (e.minVersion === undefined || v >= e.minVersion));
  return hit ? { tokens: hit.tokens, known: hit.verified, model: parsed } : { tokens: DEFAULT_CONTEXT_WINDOW, known: false, model: parsed };
}
