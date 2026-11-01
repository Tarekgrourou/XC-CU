/* "What to include" in a new chat started from a snapshot.
 *
 * Built from the waste detector's per-item detail. Rules, so token figures stay honest:
 *   - stale sections never feed the summary; ticking one carries it over word for word
 *   - repeated instructions become one "Standing instructions" line under Rules (unticked: left out)
 *   - duplicate pastes: one row per copy, only the latest ticked; ticked copies are carried verbatim
 *   - unreferenced files: ticking one carries its content over
 * The new chat's size is estimated from the exact text that goes into the composer. */

import { estimateTokens } from '../../shared/estimate';
import type { WasteReport } from '../token-analyzer/analyze';

export type IncludeKind = 'stale' | 'repetition' | 'duplicate' | 'unused-file';

export interface IncludeItem {
  id: string;
  kind: IncludeKind;
  label: string;
  /** second line, e.g. "copy 2 of 3 · latest" */
  note?: string;
  /** what including it adds to the new chat */
  tokens: number;
  defaultChecked: boolean;
  /** carried over word for word when checked (stale, duplicate, file); absent for repetition */
  carry?: { title: string; text: string };
}

export const INCLUDE_GROUPS: Array<{ kind: IncludeKind; title: string; hint: string }> = [
  { kind: 'repetition', title: 'Repeated instructions', hint: 'Merged into one Rules line' },
  { kind: 'duplicate', title: 'Duplicate pastes', hint: 'Only the latest copy is kept by default' },
  { kind: 'stale', title: 'Old sections that look unrelated', hint: 'Left out of the summary; tick to carry one over as is' },
  { kind: 'unused-file', title: 'Files never referenced', hint: 'Tick to carry a file’s text over' },
];

/** "Standing instructions: Answer professionally; Never use abbreviations." */
export function standingLine(instructions: string[]): string {
  const parts = instructions.map((s) => s.trim().replace(/[.;:\s]+$/, '')).filter(Boolean);
  return parts.length ? `Standing instructions: ${parts.join('; ')}.` : '';
}

export function includeItems(report: WasteReport | null): IncludeItem[] {
  if (!report) return [];
  const d = report.details;
  const items: IncludeItem[] = [];

  if (d.repeats.length) {
    const line = standingLine(d.repeats.map((r) => r.text));
    items.push({
      id: 'repetition',
      kind: 'repetition',
      label: d.repeats.length === 1 ? `“${d.repeats[0].text}”` : `${d.repeats.length} instructions you repeated`,
      note: `repeated ${d.repeats.reduce((s, r) => s + r.count, 0)} times → one Rules line`,
      tokens: estimateTokens(line),
      defaultChecked: true,
    });
  }

  d.duplicates.forEach((dup, i) => {
    dup.messageIds.forEach((messageId, copy) => {
      const latest = copy === dup.messageIds.length - 1;
      items.push({
        id: `duplicate:${i}:${messageId}`,
        kind: 'duplicate',
        label: dup.label,
        note: `copy ${copy + 1} of ${dup.messageIds.length}${latest ? ' · latest' : ''}`,
        tokens: estimateTokens(dup.text),
        defaultChecked: latest,
        carry: { title: `Pasted content${dup.messageIds.length > 1 ? ` (copy ${copy + 1})` : ''}`, text: dup.text },
      });
    });
  });

  for (const s of d.stale) {
    items.push({
      id: `stale:${s.messageId}`,
      kind: 'stale',
      label: `${s.role === 'user' ? 'You' : 'Claude'}: ${s.preview}`,
      // measured from what is carried, so ticking it moves the running total by this much
      tokens: estimateTokens(s.text),
      defaultChecked: false,
      carry: { title: `Earlier message (${s.role === 'user' ? 'you' : 'Claude'})`, text: s.text },
    });
  }

  for (const f of d.unusedFiles) {
    items.push({
      id: `file:${f.messageId}:${f.name}`,
      kind: 'unused-file',
      label: f.name,
      tokens: estimateTokens(f.text),
      defaultChecked: false,
      carry: { title: `File: ${f.name}`, text: f.text },
    });
  }
  return items;
}

export function defaultSelection(items: IncludeItem[]): Set<string> {
  return new Set(items.filter((i) => i.defaultChecked).map((i) => i.id));
}

/** What the snapshot builder needs from the checklist. */
export interface DraftSelection {
  /** messages the summary never draws from (all stale sections — ticked ones are carried verbatim instead) */
  excludeMessageIds: string[];
  /** the merged rules line, or null when repeated instructions are unticked */
  standingInstructions: string | null;
  /** repeated instructions, so the summary doesn't also route them individually */
  repeatedInstructions: string[];
  /** verbatim content appended under "Carried over" */
  carried: Array<{ title: string; text: string }>;
  /** unreferenced files left unticked: not listed under Files, so the new chat doesn't expect them */
  omitFiles: string[];
}

export function selectionFor(report: WasteReport | null, items: IncludeItem[], checked: Set<string>): DraftSelection {
  const repeats = report?.details.repeats.map((r) => r.text) ?? [];
  return {
    excludeMessageIds: report?.details.stale.map((s) => s.messageId) ?? [],
    standingInstructions: checked.has('repetition') && repeats.length ? standingLine(repeats) : null,
    repeatedInstructions: repeats,
    carried: items.filter((i) => i.carry && checked.has(i.id)).map((i) => i.carry!),
    omitFiles: items.filter((i) => i.kind === 'unused-file' && !checked.has(i.id)).map((i) => i.label),
  };
}

/** "New chat starts at ~X tokens (saves ~Y)": X from the exact text, Y against today's context. */
export function newChatEstimate(text: string, contextTokens: number): { starts: number; saves: number } {
  const starts = estimateTokens(text);
  return { starts, saves: Math.max(0, contextTokens - starts) };
}
