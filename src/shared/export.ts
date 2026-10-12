import { sendToBackground } from './messaging';
import { readStore } from './storage';
import type { ChatRecord } from './types';

function download(filename: string, type: string, body: string) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

const stamp = () => new Date().toISOString().slice(0, 10);

export async function exportJson(): Promise<void> {
  const { events, conversations, limits, limitHistory, settings } = await readStore();
  const chatIndex = (await sendToBackground<ChatRecord[]>({ type: 'cu/index/query' })) ?? [];
  const body = JSON.stringify(
    {
      format: 'claude-usage-export',
      version: 1,
      exportedAt: new Date().toISOString(),
      note: 'Token counts are client-side estimates (characters ÷ charsPerToken).',
      settings,
      limits,
      limitHistory,
      conversations: Object.values(conversations),
      chatIndex,
      events,
    },
    null,
    2,
  );
  download(`claude-usage-${stamp()}.json`, 'application/json', body);
}

const csvCell = (v: unknown) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function exportCsv(): Promise<void> {
  const { events } = await readStore();
  const header = ['timestamp', 'conversation_id', 'model', 'family', 'kind', 'input_tokens_est', 'output_tokens_est', 'duration_ms'];
  const rows = events.map((e) =>
    [new Date(e.ts).toISOString(), e.conversationId, e.model, e.family, e.kind, e.inputTokens, e.outputTokens, e.durationMs]
      .map(csvCell)
      .join(','),
  );
  download(`claude-usage-${stamp()}.csv`, 'text/csv', [header.join(','), ...rows].join('\n'));
}
