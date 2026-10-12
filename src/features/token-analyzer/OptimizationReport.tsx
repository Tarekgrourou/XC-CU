import { useEffect, useState } from 'react';
import { formatCompact } from '../../shared/format';
import type { Transcript } from '../../shared/transcript';
import { copyText } from '../../ui/clipboard';
import { CheckCircleIcon, CompressIcon, CopyIcon } from '../../ui/Icons';
import { cx, SectionLabel } from '../../ui/primitives';
import { analyzeTranscript, type WasteKind, type WasteReport } from './analyze';

/** Runs the analyzer off the render path; recomputes when the transcript changes. */
export function useWasteReport(transcript: Transcript | null, enabled: boolean, charsPerToken: number): WasteReport | null {
  const [report, setReport] = useState<{ source: Transcript; value: WasteReport } | null>(null);
  useEffect(() => {
    if (!enabled || !transcript) return;
    const t = window.setTimeout(() => setReport({ source: transcript, value: analyzeTranscript(transcript, charsPerToken) }), 0);
    return () => window.clearTimeout(t);
  }, [transcript, enabled, charsPerToken]);
  return enabled && transcript && report?.source === transcript ? report.value : null;
}

const KIND_DOT: Record<WasteKind, string> = {
  repetition: 'bg-caution',
  duplicate: 'bg-accent',
  stale: 'bg-line/40',
  'unused-file': 'bg-sonnet',
};

export function standingInstructionsBlock(report: WasteReport): string {
  return ['Standing instructions (apply to every reply):', ...report.standingInstructions.map((s) => `- ${s}`)].join('\n');
}

export function OptimizationReport({
  report,
  onCheckpoint,
  onToast,
}: {
  report: WasteReport | null;
  /** omitted when the compression feature is off */
  onCheckpoint?: () => void;
  onToast: (msg: string) => void;
}) {
  if (!report) {
    return (
      <section>
        <SectionLabel>Token optimization</SectionLabel>
        <p className="text-2xs text-ink-3">Analyzing this chat…</p>
      </section>
    );
  }
  const { suggestions } = report;
  return (
    <section aria-label="Token optimization report" className="space-y-3">
      <SectionLabel right={`${suggestions.length} suggestion${suggestions.length === 1 ? '' : 's'}`}>Token optimization</SectionLabel>

      <dl className="cu-num grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg bg-surface-2 px-2 py-2">
          <dt className="text-2xs text-ink-3">Context</dt>
          <dd className="text-sm font-semibold text-ink">{formatCompact(report.contextTokens)}</dd>
        </div>
        <div className="rounded-lg bg-surface-2 px-2 py-2">
          <dt className="text-2xs text-ink-3">Could save</dt>
          <dd className="text-sm font-semibold text-ink">{formatCompact(report.potentialTokens)}</dd>
        </div>
        <div className="rounded-lg bg-surface-2 px-2 py-2">
          <dt className="text-2xs text-ink-3">Improvement</dt>
          <dd className="text-sm font-semibold text-ink">{Math.round(report.percent)}%</dd>
        </div>
      </dl>

      {suggestions.length === 0 ? (
        <p className="flex items-center gap-1.5 text-xs text-ink-2">
          <CheckCircleIcon size={14} className="text-good" /> No waste found — this chat is lean.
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
                <span className="cu-num shrink-0 text-2xs text-ink-2">~{formatCompact(s.tokens)} tokens</span>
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
        <div className="space-y-1.5">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!report.standingInstructions.length}
              onClick={() =>
                copyText(standingInstructionsBlock(report)).then((ok) =>
                  onToast(ok ? 'Copied — paste it once at the start of your next chat' : 'Copy failed'),
                )
              }
              className="flex items-center justify-center gap-1.5 rounded-lg border border-line/15 px-2 py-1.5 text-xs font-medium text-ink hover:bg-line/5 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <CopyIcon size={13} /> Compress repetition
            </button>
            {onCheckpoint && (
              <button
                type="button"
                onClick={onCheckpoint}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-accent px-2 py-1.5 text-xs font-medium text-white hover:bg-accent/90"
              >
                <CompressIcon size={13} /> Create checkpoint
              </button>
            )}
          </div>
          <p className="text-2xs text-ink-3">
            Claude can't delete parts of a chat. A checkpoint leaves unnecessary sections out when you continue in a new chat.
          </p>
        </div>
      )}
    </section>
  );
}
