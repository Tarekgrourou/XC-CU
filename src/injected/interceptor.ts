/* Runs in the page's own JS world (manifest `world: "MAIN"`, document_start) so it
 * can observe claude.ai's fetch calls. It never modifies requests or responses:
 * it reads a *clone* of each completion stream and posts a summary (sizes and
 * model name — never message text) to the isolated content script. */

import { PAGE_CHANNEL } from '../shared/constants';
import type { CompletionReport } from '../shared/types';

declare global {
  interface Window {
    __claudeUsageInterceptor?: boolean;
  }
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const COMPLETION_RE = new RegExp(
  `/api/organizations/(${UUID})/chat_conversations/(${UUID})/(completion|retry_completion)(?:[?#]|$)`,
  'i',
);
const ORG_RE = new RegExp(`/api/organizations/(${UUID})`, 'i');

function post(type: string, payload: unknown) {
  window.postMessage({ channel: PAGE_CHANNEL, type, payload }, window.location.origin);
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

interface RequestSummary {
  model: string;
  promptChars: number;
  attachmentChars: number;
}

async function summarizeRequest(input: RequestInfo | URL, init?: RequestInit): Promise<RequestSummary> {
  const summary: RequestSummary = { model: '', promptChars: 0, attachmentChars: 0 };
  let text: string | null = null;
  try {
    if (typeof init?.body === 'string') text = init.body;
    else if (input instanceof Request && !init?.body) text = await input.clone().text();
  } catch {
    /* unreadable body — sizes stay 0 */
  }
  if (!text) return summary;
  try {
    const body = JSON.parse(text);
    summary.model = typeof body.model === 'string' ? body.model : '';
    summary.promptChars = typeof body.prompt === 'string' ? body.prompt.length : 0;
    for (const a of Array.isArray(body.attachments) ? body.attachments : []) {
      if (typeof a?.extracted_content === 'string') summary.attachmentChars += a.extracted_content.length;
    }
  } catch {
    /* not JSON */
  }
  return summary;
}

interface StreamSummary {
  model: string;
  responseChars: number;
  thinkingChars: number;
  toolChars: number;
}

function handleEvent(data: Record<string, any>, out: StreamSummary) {
  switch (data.type) {
    case 'message_start':
      if (typeof data.message?.model === 'string') out.model = data.message.model;
      break;
    case 'content_block_start': {
      const block = data.content_block;
      if (block?.type === 'tool_result' && block.content) out.toolChars += JSON.stringify(block.content).length;
      if (typeof block?.text === 'string') out.responseChars += block.text.length;
      break;
    }
    case 'content_block_delta': {
      const d = data.delta ?? {};
      if (typeof d.text === 'string') out.responseChars += d.text.length;
      else if (typeof d.thinking === 'string') out.thinkingChars += d.thinking.length;
      else if (typeof d.partial_json === 'string') out.responseChars += d.partial_json.length;
      break;
    }
    case 'completion':
      // Legacy streaming shape.
      if (typeof data.completion === 'string') out.responseChars += data.completion.length;
      if (typeof data.model === 'string') out.model = data.model;
      break;
    case 'message_limit':
      post('limits', data.message_limit ?? data);
      break;
  }
}

async function readStream(response: Response, out: StreamSummary) {
  const reader = response.body?.getReader();
  if (!reader) return;
  const decoder = new TextDecoder();
  let buffer = '';
  const flushLine = (line: string) => {
    if (!line.startsWith('data:')) return;
    const json = line.slice(5).trim();
    if (!json || json === '[DONE]') return;
    try {
      handleEvent(JSON.parse(json), out);
    } catch {
      /* partial or non-JSON line */
    }
  };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      lines.forEach(flushLine);
    }
    buffer += decoder.decode();
    if (buffer) flushLine(buffer);
  } catch {
    /* user stopped generation or the network dropped — report what arrived */
  }
}

async function track(
  match: RegExpExecArray,
  requestPromise: Promise<RequestSummary>,
  response: Response,
  startedAt: number,
) {
  const [, orgId, conversationId, endpoint] = match;
  const request = await requestPromise;
  const stream: StreamSummary = { model: '', responseChars: 0, thinkingChars: 0, toolChars: 0 };
  await readStream(response, stream);
  const report: CompletionReport = {
    orgId,
    conversationId,
    kind: endpoint === 'retry_completion' ? 'retry' : 'message',
    model: stream.model || request.model,
    promptChars: request.promptChars,
    attachmentChars: request.attachmentChars,
    responseChars: stream.responseChars,
    thinkingChars: stream.thinkingChars,
    toolChars: stream.toolChars,
    startedAt,
    finishedAt: Date.now(),
  };
  post('completion', report);
}

function install() {
  if (window.__claudeUsageInterceptor) return;
  window.__claudeUsageInterceptor = true;

  const nativeFetch = window.fetch;
  let lastOrg = '';

  const patched = async function fetch(this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    let url = '';
    try {
      url = requestUrl(input);
    } catch {
      /* ignore */
    }
    const completion = url ? COMPLETION_RE.exec(url) : null;
    // Read the request body before it's consumed by the real fetch.
    const requestSummary = completion ? summarizeRequest(input, init) : null;
    const startedAt = Date.now();
    // Focus Mode: tell the extension a reply is streaming (and, below, when it ends).
    const streamEnd = () => completion && post('stream', { state: 'end', conversationId: completion[2] });
    if (completion) post('stream', { state: 'start', conversationId: completion[2] });

    let response: Response;
    try {
      response = await nativeFetch.call(this ?? window, input, init);
    } catch (err) {
      streamEnd();
      throw err;
    }

    try {
      const org = url ? ORG_RE.exec(url)?.[1] : undefined;
      if (org && org !== lastOrg) {
        lastOrg = org;
        post('org', org);
      }
      if (completion && requestSummary && response.ok && response.body) {
        void track(completion, requestSummary, response.clone(), startedAt).finally(streamEnd);
      } else {
        streamEnd();
      }
    } catch {
      streamEnd(); // never break the page
    }
    return response;
  };

  window.fetch = patched as typeof window.fetch;
}

install();
