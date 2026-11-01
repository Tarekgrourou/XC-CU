import { useEffect, useState } from 'react';
import { formatEstimatePct, formatTokens } from '../../shared/format';
import { isCurrentScope } from '../../shared/scope';
import type { Transcript } from '../../shared/transcript';
import { CheckCircleIcon } from '../../ui/Icons';
import { cx, SectionLabel } from '../../ui/primitives';
import { analyzeTranscript, type WasteKind, type WasteReport } from './analyze';

/** Runs the analyzer off the render path; recomputes when the transcript changes. */
/** Runs off the render path; results are tagged with their chat id and dropped if the chat changed meanwhile. */
export function useWasteReport(transcript: Transcript | null, enabled: boolean, conversationId: string | null): WasteReport | null {
  const [report, setReport] = useState<{ source: Transcript; value: WasteReport } | null>(null);
  useEffect(() => {
    if (!enabled || !transcript) return;
    const t = window.setTimeout(() => setReport({ source: transcript, value: analyzeTranscript(transcript) }), 0);
    return () => window.clearTimeout(t);
  }, [transcript, enabled]);
  if (!enabled || !transcript || report?.source !== transcript) return null;
  return isCurrentScope(transcript.id, conversationId) ? report.value : null;
}

/** Kinds are told apart by their label; the dots are neutral (these are suggestions, not warnings). */
const KIND_DOT: Record<WasteKind, string> = {
  repetition: 'bg-ink-3',
  duplicate: 'bg-ink-3',
  stale: 'bg-line/40',
  'unused-file': 'bg-line/40',
};

/**
 * What the open chat re-reads for nothing on every reply. Display only: acting on it happens
 * in "Continue in new chat", whose checklist is built from the same report.
 */
export function OptimizationReport({
  report,
  bare = false,
}: {
  report: WasteReport | null;
  /** no section title (the panel's disclosure already has one) */
  bare?: boolean;
}) {
  if (!report) {
    return (
      <section>
        {!bare && <SectionLabel>Token optimization</SectionLabel>}
        <p className="text-2xs text-ink-3">Analyzing this chat…</p>
      </section>
    );
  }
  const { suggestions } = report;
  return (
    <section aria-label="Token optimization report" className="space-y-3">
      {!bare && (
        <SectionLabel right={`${suggestions.length} suggestion${suggestions.length === 1 ? '' : 's'}`}>Token optimization</SectionLabel>
      )}

      <dl className="cu-num grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg bg-surface-2 px-2 py-2">
          <dt className="text-2xs text-ink-3">Context</dt>
          <dd className="text-sm font-semibold text-ink">{formatTokens(report.contextTokens)}</dd>
        </div>
        <div className="rounded-lg bg-surface-2 px-2 py-2">
          <dt className="text-2xs text-ink-3">Could save</dt>
          <dd className="text-sm font-semibold text-ink">{formatTokens(report.potentialTokens)}</dd>
        </div>
        <div className="rounded-lg bg-surface-2 px-2 py-2">
          <dt className="text-2xs text-ink-3">Improvement</dt>
          <dd className="text-sm font-semibold text-ink">{formatEstimatePct(report.percent)}</dd>
        </div>
      </dl>

      {suggestions.length === 0 ? (
        <p className="flex items-center gap-1.5 text-xs text-ink-2">
          <CheckCircleIcon size={14} className="text-ink-3" /> No waste found — this chat is lean.
        </p>
      ) : (
        <ul className="space-y-2.5">
          {suggestions.map((s) => (
            <li key={s.kind} className="space-y-0.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-medium text-ink">
                  <span className={cx('h-1.5 w-1.5 shrink-0 rounded-full', KIND_DOT[s.kind])} />
                  {s.title}
                </span>
                <span className="cu-num shrink-0 text-2xs text-ink-2">{formatTokens(s.tokens)} tokens</span>
              </div>
              <p className="text-2xs text-ink-2">{s.detail}</p>
              {s.examples.length > 0 && (
                <ul className="space-y-0.5 pl-3">
                  {s.examples.map((ex) => (
                    <li key={ex} className="truncate text-2xs text-ink-3">
                      {ex}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}

      {suggestions.length > 0 && (
        <p className="text-2xs text-ink-3">
          Claude can't delete parts of a chat. In “Continue in new chat” you choose which of these to leave out of the new one.
        </p>
      )}
    </section>
  );
}
