/* Runs in the page's own JS world (manifest `world: "MAIN"`, document_start) so it
 * can observe claude.ai's fetch calls. It never modifies requests or responses:
 * it reads a *clone* of each completion stream and posts a summary (sizes and
 * model name — never message text) to the isolated content script. */

import { isCompressed, isEndOfStream, readEnvelopes, RPC_RE, sendSignals, streamConversation, timelineSignals } from '../claude/rpc';
import { PAGE_CHANNEL } from '../shared/constants';
import { estimateTokens } from '../shared/estimate';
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
  promptTokens: number;
  attachmentTokens: number;
  unmeasuredFiles: number;
}

async function summarizeRequest(input: RequestInfo | URL, init?: RequestInit): Promise<RequestSummary> {
  const summary: RequestSummary = { model: '', promptChars: 0, attachmentChars: 0, promptTokens: 0, attachmentTokens: 0, unmeasuredFiles: 0 };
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
    const prompt = typeof body.prompt === 'string' ? body.prompt : '';
    summary.promptChars = prompt.length;
    summary.promptTokens = estimateTokens(prompt);
    for (const a of Array.isArray(body.attachments) ? body.attachments : []) {
      if (typeof a?.extracted_content === 'string' && a.extracted_content) {
        summary.attachmentChars += a.extracted_content.length;
        summary.attachmentTokens += estimateTokens(a.extracted_content);
      } else {
        summary.unmeasuredFiles += 1;
      }
    }
    // Images/PDFs travel as file references; the page never sees their tokenized size.
    if (Array.isArray(body.files)) summary.unmeasuredFiles += body.files.length;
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
  /** text pieces, kept only until the stream ends so tokens can be estimated by script */
  response: string[];
  thinking: string[];
  tool: string[];
}

function handleEvent(data: Record<string, any>, out: StreamSummary) {
  switch (data.type) {
    case 'message_start':
      if (typeof data.message?.model === 'string') out.model = data.message.model;
      break;
    case 'content_block_start': {
      const block = data.content_block;
      if (block?.type === 'tool_result' && block.content) {
        const json = JSON.stringify(block.content);
        out.toolChars += json.length;
        out.tool.push(json);
      }
      if (typeof block?.text === 'string') {
        out.responseChars += block.text.length;
        out.response.push(block.text);
      }
      break;
    }
    case 'content_block_delta': {
      const d = data.delta ?? {};
      if (typeof d.text === 'string') {
        out.responseChars += d.text.length;
        out.response.push(d.text);
      } else if (typeof d.thinking === 'string') {
        out.thinkingChars += d.thinking.length;
        out.thinking.push(d.thinking);
      } else if (typeof d.partial_json === 'string') {
        out.responseChars += d.partial_json.length;
        out.response.push(d.partial_json);
      }
      break;
    }
    case 'completion':
      // Legacy streaming shape.
      if (typeof data.completion === 'string') {
        out.responseChars += data.completion.length;
        out.response.push(data.completion);
      }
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
  const stream: StreamSummary = { model: '', responseChars: 0, thinkingChars: 0, toolChars: 0, response: [], thinking: [], tool: [] };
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
    promptTokens: request.promptTokens,
    attachmentTokens: request.attachmentTokens,
    responseTokens: estimateTokens(stream.response.join('')),
    thinkingTokens: estimateTokens(stream.thinking.join('')),
    toolTokens: estimateTokens(stream.tool.join('')),
    unmeasuredFiles: request.unmeasuredFiles,
    startedAt,
    finishedAt: Date.now(),
  };
  post('completion', report);
}

/** Reports same-document navigations at once, so per-chat state never lags the URL. */
function watchNavigation() {
  const notify = () => post('navigate', location.pathname);
  for (const method of ['pushState', 'replaceState'] as const) {
    const native = history[method];
    history[method] = function (this: History, ...args: Parameters<History['pushState']>) {
      const result = native.apply(this, args);
      notify();
      return result;
    } as History['pushState'];
  }
  window.addEventListener('popstate', notify);
}

// ---- RPC transport (claude.ai since late Oct 2026; see claude/rpc.ts) ------------------

/** A turn has settled when its timeline has been quiet this long (heartbeats don't count). */
const QUIET_MS = 2_500;
/** After a send, settle even if the timeline shows nothing (so the reply is still checked). */
const SEND_FALLBACK_MS = 15_000;

interface TurnState {
  /** a message was sent from this tab and its reply hasn't settled yet (drives the 'stream' signal) */
  sending: boolean;
  timer: number;
  model: string;
}
const turns = new Map<string, TurnState>();

function turn(conversationId: string): TurnState {
  let t = turns.get(conversationId);
  if (!t) turns.set(conversationId, (t = { sending: false, timer: 0, model: '' }));
  return t;
}

function settleLater(conversationId: string, ms: number) {
  const t = turn(conversationId);
  window.clearTimeout(t.timer);
  t.timer = window.setTimeout(() => {
    if (t.sending) post('stream', { state: 'end', conversationId });
    t.sending = false;
    post('turn-settled', { conversationId });
  }, ms);
}

const pageConversation = () => /\/chat\/([0-9a-f-]{36})/i.exec(location.pathname)?.[1]?.toLowerCase() ?? null;

/** The request body as bytes, read before the real fetch consumes it. */
function requestBytes(input: RequestInfo | URL, init?: RequestInit): Promise<Uint8Array | null> {
  const body = init?.body;
  if (body instanceof Uint8Array) return Promise.resolve(body);
  if (body instanceof ArrayBuffer) return Promise.resolve(new Uint8Array(body));
  if (typeof body === 'string') return Promise.resolve(new TextEncoder().encode(body));
  if (input instanceof Request && !body) return input.clone().arrayBuffer().then((b) => new Uint8Array(b), () => null);
  return Promise.resolve(null);
}

async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([new Uint8Array(bytes)]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function watchRpc(method: string, bodyPromise: Promise<Uint8Array | null>, response: Response) {
  const body = await bodyPromise;
  const fallback = pageConversation();

  if (method === 'PerformAction') {
    if (!body) return;
    const send = sendSignals(body, fallback);
    if (!send.isSend || !send.conversationId) return;
    const t = turn(send.conversationId);
    if (!t.sending) post('stream', { state: 'start', conversationId: send.conversationId });
    t.sending = true;
    settleLater(send.conversationId, SEND_FALLBACK_MS);
    return;
  }

  // StreamTimeline: a long-lived stream of the conversation's events; it stays open after a reply.
  const conversationId = streamConversation(body, fallback);
  if (!conversationId || !response.ok || !response.body) return;
  const reader = response.body.getReader();
  let buffer = new Uint8Array(0);
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const joined = new Uint8Array(buffer.length + value.length);
      joined.set(buffer);
      joined.set(value, buffer.length);
      const { frames, rest } = readEnvelopes(joined);
      buffer = rest.slice();
      for (const frame of frames) {
        if (isEndOfStream(frame)) continue;
        const bytes = isCompressed(frame) ? await gunzip(frame.body).catch(() => null) : frame.body;
        if (!bytes) continue;
        const signals = timelineSignals(bytes, conversationId);
        const conv = signals.snapshot?.conversationId ?? conversationId;
        if (signals.snapshot && signals.snapshot.model !== turn(conv).model) {
          turn(conv).model = signals.snapshot.model;
          post('turn-model', { conversationId: conv, model: signals.snapshot.model });
        }
        if (signals.activity) settleLater(conv, QUIET_MS);
      }
    }
  } catch {
    /* the page closed the stream (navigation) — a pending settle still fires */
  }
}

function install() {
  if (window.__claudeUsageInterceptor) return;
  window.__claudeUsageInterceptor = true;
  watchNavigation();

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
    const rpc = url ? RPC_RE.exec(url) : null;
    // Read the request body before it's consumed by the real fetch.
    const requestSummary = completion ? summarizeRequest(input, init) : null;
    const rpcBody = rpc ? requestBytes(input, init) : null;
    const startedAt = Date.now();
    // Tell the extension a reply is streaming (and, below, when it ends): the sidebar row's pulse.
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
      if (rpc && rpcBody) {
        // Read a clone: the page keeps its own stream untouched.
        void watchRpc(rpc[1], rpcBody, rpc[1] === 'StreamTimeline' ? response.clone() : response).catch(() => undefined);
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
