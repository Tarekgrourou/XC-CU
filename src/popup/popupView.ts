/* What the toolbar popup shows, as plain data (HANDOFF §6.3; boards Toolbar popup + Popup warning).
 * "How has it gone over time?" The head pill uses the panel's words and colours (no action;
 * calm reads "Session 22% · Weekly 41%"), one sentence under the chart when a limit needs
 * attention, and History / Models over the chosen range (7D | 30D | 90D). Pure: tested in
 * popupView.test.ts; popup/App.tsx only draws it. */

import { formatAgo, formatDay, formatEstimatePct, formatNumber, formatTokens } from '../shared/format';
import { formatClock, type LimitsState, type LimitState } from '../shared/limits-state';
import { compareFamilies, familyOf, prettyModel } from '../shared/models';
import { addDays, dayKey, limitHitsSince, startOfDay } from '../shared/stats';
import type { LimitSample, ModelFamily, UsageEvent } from '../shared/types';
import type { PanelView, Tone } from '../content/panelView';

export type Range = 7 | 30 | 90;
export const RANGES: Range[] = [7, 30, 90];

// ---- head and sentence -------------------------------------------------------------------

export interface PopupHead {
  text: string;
  tone: Tone | 'hollow';
  /** sync age next to a calm head ("2m ago"); null otherwise */
  ago: string | null;
}

/** The panel's head, except calm reads the two main limits: "Session 22% · Weekly 41%" (+ sync age). */
export function popupHead(view: PanelView, ls: LimitsState | null, fetchedAt: number | null, now: number): PopupHead {
  const calm = view.head.tone === 'calm' && ls?.head.level === 'calm';
  if (!calm || !ls) return { text: view.head.text, tone: view.head.tone, ago: null };
  const parts = ls.limits
    .filter((l) => (l.key === 'session' || l.key === 'weekly') && l.pct !== null)
    .sort((a, b) => (a.key === 'session' ? -1 : 1) - (b.key === 'session' ? -1 : 1))
    .map((l) => `${l.name} ${Math.round(l.pct!)}%`);
  return { text: parts.join(' · ') || view.head.text, tone: 'calm', ago: fetchedAt ? formatAgo(fetchedAt, now) : null };
}

/**
 * One sentence under the chart while a limit needs attention; '' when calm.
 *   warning  "Weekly is at 84% with 47% of the week passed. Open the panel on claude.ai to switch models."
 *   reached  "Full again at 17:40. Weekly still has 29% left."
 */
export function popupSentence(ls: LimitsState | null, now: number): string {
  const hero = ls?.hero;
  if (!ls || !hero || hero.pct === null || ls.head.level === 'reset') return '';
  if (hero.level === 'reached') {
    const back = hero.resetsAt === null ? '' : `Full again ${hero.resetsAt - now < 86_400_000 ? 'at ' : ''}${formatClock(hero.resetsAt, now)}.`;
    const other = ls.limits.find((l) => l !== hero && (l.key === 'session' || l.key === 'weekly') && l.pct !== null && l.level !== 'reached');
    const left = other ? `${other.name} still has ${Math.max(0, 100 - Math.round(other.pct!))}% left.` : '';
    return [back, left].filter(Boolean).join(' ');
  }
  if (hero.level === 'calm') return '';
  const passed = hero.elapsedFrac === null ? '' : ` with ${Math.round(hero.elapsedFrac * 100)}% of the ${windowWord(hero)} passed`;
  // The popup knows no open chat, so it can't offer the switch itself; a weekly limit is the one a
  // lighter model eases (the session limit is shared across models: SPEC "One primary action").
  const action = hero.key !== 'session' ? ' Open the panel on claude.ai to switch models.' : '';
  return `${hero.name} is at ${Math.round(hero.pct)}%${passed}.${action}`;
}

const windowWord = (l: LimitState) => (l.key === 'session' ? 'window' : 'week');

// ---- history -----------------------------------------------------------------------------

export type PeakTone = 'none' | 'calm' | 'warn' | 'crit';

export interface HistoryView {
  /** the four figures above the charts, for the range */
  stats: { messages: string; activeDays: string; limitHits: string; busiest: string };
  /** first and last day of the range: "1 Nov", "29 Nov" */
  from: string;
  to: string;
  /** peak session % per day (from the sampled limit history); null = no reading that day */
  peaks: Array<{ key: string; pct: number | null; tone: PeakTone }>;
  /** "5 days hit 100%" | "no day hit 100%" | "builds up as limits sync" */
  peakCaption: string;
  /** messages per day, per family in display order (bottom first) */
  days: Array<{ key: string; total: number; byFamily: Array<[ModelFamily, number]> }>;
  families: ModelFamily[];
  /** "260 messages" */
  messagesCaption: string;
  /** messages per local hour, 0–23 */
  hours: number[];
  busiestHour: number | null;
  /** "busiest 01:00" | "" */
  hoursCaption: string;
}

const hourText = (h: number) => `${String(h).padStart(2, '0')}:00`;

/** Events newer than `since` (events are in time order). */
function eventsSince(events: UsageEvent[], since: number): UsageEvent[] {
  let i = events.length;
  while (i > 0 && events[i - 1].ts >= since) i--;
  return events.slice(i);
}

export function rangeStart(range: Range, now: number): number {
  return addDays(startOfDay(now), -(range - 1));
}

export function historyView(events: UsageEvent[], samples: LimitSample[], range: Range, now: number, nearLimitPct: number): HistoryView {
  const start = rangeStart(range, now);
  const inRange = eventsSince(events, start);
  const keys = Array.from({ length: range }, (_, i) => dayKey(addDays(start, i)));

  const perDay = new Map<string, Map<ModelFamily, number>>();
  const hours = new Array<number>(24).fill(0);
  for (const e of inRange) {
    const k = dayKey(e.ts);
    const fam = familyOf(e.model);
    const m = perDay.get(k) ?? new Map<ModelFamily, number>();
    m.set(fam, (m.get(fam) ?? 0) + 1);
    perDay.set(k, m);
    hours[new Date(e.ts).getHours()] += 1;
  }
  const families = [...new Set(inRange.map((e) => familyOf(e.model)))].sort(compareFamilies);
  const days = keys.map((key) => {
    const m = perDay.get(key);
    const byFamily = families.flatMap((f): Array<[ModelFamily, number]> => (m?.get(f) ? [[f, m.get(f)!]] : []));
    return { key, total: byFamily.reduce((s, [, n]) => s + n, 0), byFamily };
  });

  const peakByDay = new Map<string, number>();
  for (const s of samples) {
    if (s.ts < start || s.session === null) continue;
    const k = dayKey(s.ts);
    peakByDay.set(k, Math.max(peakByDay.get(k) ?? 0, s.session));
  }
  const peaks = keys.map((key) => {
    const pct = peakByDay.has(key) ? Math.min(100, Math.round(peakByDay.get(key)!)) : null;
    const tone: PeakTone = pct === null || pct === 0 ? 'none' : pct >= 100 ? 'crit' : pct >= nearLimitPct ? 'warn' : 'calm';
    return { key, pct, tone };
  });
  const full = peaks.filter((p) => p.pct === 100).length;

  const max = Math.max(...hours);
  const busiestHour = max > 0 ? hours.indexOf(max) : null;

  return {
    stats: {
      messages: formatNumber(inRange.length),
      activeDays: String(perDay.size),
      limitHits: String(limitHitsSince(samples, start)),
      busiest: busiestHour === null ? '—' : hourText(busiestHour),
    },
    from: formatDay(start),
    to: formatDay(now),
    peaks,
    peakCaption: peakByDay.size === 0 ? 'builds up as limits sync' : full === 0 ? 'no day hit 100%' : `${full} ${full === 1 ? 'day' : 'days'} hit 100%`,
    days,
    families,
    messagesCaption: `${formatNumber(inRange.length)} ${inRange.length === 1 ? 'message' : 'messages'}`,
    hours,
    busiestHour,
    hoursCaption: busiestHour === null ? '' : `busiest ${hourText(busiestHour)}`,
  };
}

// ---- models ------------------------------------------------------------------------------

export interface ModelsView {
  /** share of messages per family, display order; pct rounded, sums may differ from 100 by rounding */
  share: Array<{ family: ModelFamily; pct: number }>;
  /** one row per model version, most messages first */
  rows: Array<{ label: string; family: ModelFamily; msgs: string; input: string; output: string; share: number; note: string }>;
  total: number;
}

export function modelsView(events: UsageEvent[], range: Range, now: number): ModelsView {
  const inRange = eventsSince(events, rangeStart(range, now));
  const total = inRange.length;
  const fam = new Map<ModelFamily, number>();
  const ver = new Map<string, { family: ModelFamily; msgs: number; input: number; output: number }>();
  let tokens = 0;
  for (const e of inRange) {
    const family = familyOf(e.model);
    fam.set(family, (fam.get(family) ?? 0) + 1);
    const label = prettyModel(e.model);
    const r = ver.get(label) ?? { family, msgs: 0, input: 0, output: 0 };
    r.msgs += 1;
    r.input += e.inputTokens;
    r.output += e.outputTokens;
    ver.set(label, r);
    tokens += e.inputTokens + e.outputTokens;
  }
  const pct = (n: number, of: number) => (of ? (n / of) * 100 : 0);
  return {
    total,
    share: [...fam.entries()].sort(([a], [b]) => compareFamilies(a, b)).map(([family, n]) => ({ family, pct: Math.round(pct(n, total)) })),
    rows: [...ver.entries()]
      .sort((a, b) => b[1].msgs - a[1].msgs || a[0].localeCompare(b[0]))
      .map(([label, r]) => ({
        label,
        family: r.family,
        msgs: formatNumber(r.msgs),
        input: formatTokens(r.input),
        output: formatTokens(r.output),
        share: pct(r.msgs, total),
        note: `${Math.round(pct(r.msgs, total))}% of messages · ${formatEstimatePct(pct(r.input + r.output, tokens))} of tokens`,
      })),
  };
}
