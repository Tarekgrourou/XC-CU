/* A tiny fake of the claude.ai endpoints the extension reads, installed as
 * window.fetch before the real interceptor wraps it — so the harness exercises
 * the same code paths as the live site (org, usage, chat list, transcripts,
 * and a streaming completion endpoint). */

import { SNAPSHOT_HEADING } from '../src/features/compression/snapshot';
import { LONG_CHAT_ID } from './seed';

export const ORG = '00000000-0000-4000-8000-000000000000';
const nowIso = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString();

interface Msg {
  uuid: string;
  parent_message_uuid: string;
  sender: 'human' | 'assistant';
  text: string;
  created_at: string;
  attachments?: Array<{ file_name: string; extracted_content: string }>;
  /** assistant replies: null while streaming, "end_turn" when finished (like claude.ai) */
  stop_reason?: string | null;
}
interface Conv {
  uuid: string;
  name: string;
  created_at: string;
  updated_at: string;
  project?: { uuid: string; name: string };
  /** like claude.ai: the conversation's model */
  model?: string;
  chat_messages: Msg[];
}

let seq = 0;
const uid = (i: number) => `aaaaaaaa-0000-4000-8000-${String(i).padStart(12, '0')}`;

function conv(id: string, name: string, turns: Array<[string, string, Msg['attachments']?]>, daysAgo: number, project?: string): Conv {
  const msgs: Msg[] = [];
  turns.forEach(([human, assistant, attachments]) => {
    // Seeded history is at least an hour old and finished, like any real chat you open.
    const at = nowIso(-daysAgo * 86_400_000 - 3_600_000);
    const h: Msg = { uuid: `msg-${++seq}`, parent_message_uuid: msgs[msgs.length - 1]?.uuid ?? 'root', sender: 'human', text: human, created_at: at, attachments };
    msgs.push(h);
    msgs.push({ uuid: `msg-${++seq}`, parent_message_uuid: h.uuid, sender: 'assistant', text: assistant, created_at: at, stop_reason: 'end_turn' });
  });
  return {
    uuid: id,
    name,
    created_at: nowIso(-daysAgo * 86_400_000 - 3_600_000),
    updated_at: nowIso(-daysAgo * 86_400_000),
    project: project ? { uuid: `proj-${project}`, name: project } : undefined,
    model: 'claude-sonnet-4-5-20250929',
    chat_messages: msgs,
  };
}

// Topic-only filler, so unrelated sections really share no vocabulary.
const para = (topic: string, n = 6) => Array.from({ length: n }, () => `${topic}.`).join(' ');

// A large product master file, discussed later — pushes this chat to ~71% of a 200K context.
const masterCsv = 'sku,department,category,item,reorder_point\n' + 'TL-0001,Tools,Hand tools,Claw hammer 16oz,12\n'.repeat(12_600);

const pasted = 'Store policy: every item must carry a SKU, a department, a category and a reorder point. '.repeat(5);

const inventory = conv(
  LONG_CHAT_ID,
  'Inventory organization',
  [
    ['I run a small hardware store and need to organize our inventory taxonomy. Answer professionally. We are moving from paper records to a spreadsheet.', `Let's design a category taxonomy for the inventory. ${para('inventory taxonomy', 10)}`, [{ file_name: 'stock-list.csv', extracted_content: 'sku,name,qty\n' + 'A1,hammer,10\n'.repeat(60) }]],
    [`Here are our store rules. ${pasted}`, `We decided to use three levels: department, category and item. ${para('inventory levels', 10)}`],
    ['Here is the full product master file.', `The product-master file has the SKU, department and category columns we need. ${para('inventory master columns', 8)}`, [{ file_name: 'product-master.csv', extracted_content: masterCsv }]],
    ['Also attaching the old competitor pricing file for reference. Answer professionally.', `Noted. ${para('inventory pricing columns', 6)}`, [{ file_name: 'competitor-pricing.xlsx', extracted_content: 'Competitor pricing survey with regional price points and seasonal promotions. '.repeat(30) }]],
    ['Unrelated: tell me about the medieval guild system in Florence and how merchants kept ledgers.', `The guilds of Florence regulated trades and apprentices. ${para('medieval guild ledgers florence', 14)}`],
    [`Back to the inventory. Answer professionally. Never use abbreviations in category names. ${pasted}`, `Understood — let's go with full names for every inventory category. ${para('inventory naming', 10)}`],
    ['Answer professionally. What about seasonal inventory items in the taxonomy?', `Seasonal inventory items get a tag rather than a category. ${para('inventory seasonal tags', 10)}`],
    ['Answer professionally. Can you write the documentation for the inventory taxonomy workflow?', `Here is the inventory taxonomy workflow documentation.\n\n- [ ] Review category names with staff\n- [ ] Import stock-list.csv into the new spreadsheet\n\nNext step: map every SKU to a category. ${para('inventory workflow documentation', 10)}`],
  ],
  0,
);

const store = new Map<string, Conv>([
  [inventory.uuid, inventory],
  ...[
    conv(uid(2), 'Inventory spreadsheet import', [['How do I import my inventory spreadsheet with SKU columns into the new taxonomy?', 'Map each inventory SKU column to the taxonomy fields.']], 1),
    conv(uid(3), 'Logo color palette', [['Suggest a color palette for our logo and brand identity refresh.', 'For the logo palette, consider warm terracotta with neutrals for the brand.']], 2, 'Brand Identity'),
    conv(uid(4), 'Brand voice guidelines', [['Help me write brand voice guidelines for our marketing copy.', 'Here is a brand voice guide: confident, warm, precise.']], 5, 'Brand Identity'),
    conv(uid(5), 'Fix TypeScript build error', [['My TypeScript build fails with an error in a React component: ```ts\nconst x: string = 1\n```', 'The function returns a number; change the type or the value.']], 3),
    conv(uid(6), 'React hooks refactor', [['Refactor this React component to use hooks and fix the useEffect bug.', '```tsx\nuseEffect(() => {...}, [dep])\n```']], 6),
    conv(uid(7), 'Coffee subscription market research', [['Research the market for coffee subscriptions: competitors, pricing and growth.', 'Key competitors and market growth trends for coffee subscriptions.']], 9),
    conv(uid(8), 'Q3 pricing strategy', [['Plan our Q3 pricing strategy and positioning against competitors.', 'A pricing strategy with three tiers and clear positioning.']], 12),
    conv(uid(9), 'Remote work blog post draft', [['Draft a blog post about remote work; rewrite the intro in a friendlier tone.', 'Here is a draft blog article with a friendlier tone.']], 15),
    conv(uid(10), 'Kyoto trip itinerary', [['Plan a 5 day itinerary schedule for Kyoto with a timeline.', 'Day 1: Fushimi Inari. Day 2: Arashiyama…']], 20),
    // claude.ai's own placeholder names. The first has no messages at all (stays unreadable); the
    // second is listed without a summary but its transcript reads fine (a Re-index retry fixes it).
    conv(uid(11), 'Incomplete conversation', [], 22),
    conv(uid(12), 'Incomplete message', [['Plan the Kyoto itinerary timeline for day 3 and the Kyoto temple schedule.', 'Kyoto day 3: temples in the morning, itinerary timeline below.']], 23),
  ].map((c) => [c.uuid, c] as [string, Conv]),
]);

/** claude.ai lists most chats with a short summary; placeholder-named ones here have none. */
const summaryOf = (c: Conv) => (c.name.startsWith('Incomplete') ? null : c.chat_messages.find((m) => m.sender === 'human')?.text.slice(0, 200) ?? null);

const snapshotReply = `${SNAPSHOT_HEADING}

## Objective
Organize a small hardware store's inventory into a three-level taxonomy (department → category → item) in a spreadsheet.

## Important Context
- Moving from paper records to a spreadsheet; source data in **stock-list.csv**.
- Store policy: every item carries a SKU, department, category and reorder point.

## Decisions Made
- Three levels: department, category, item.
- Full names for categories — no abbreviations.
- Seasonal items are tagged, not categorized.

## Rules / Constraints
- Answer professionally.
- Never use abbreviations in category names.

## Files / Resources Mentioned
- stock-list.csv

## Pending Tasks
- [ ] Review category names with staff
- [ ] Import stock-list.csv into the new spreadsheet
- [ ] Map every SKU to a category

## Next Recommended Prompt
Using the snapshot above, help me map the SKUs in stock-list.csv to the three-level taxonomy, starting with the Tools department.`;

function sse(events: unknown[], delayMs: number): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream({
    async start(ctrl) {
      for (const e of events) {
        await new Promise((r) => setTimeout(r, delayMs));
        ctrl.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`));
      }
      ctrl.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });

const original = window.fetch.bind(window);

// ---- RPC transport (what claude.ai uses since late Oct 2026) ------------------------------
// Sends go to …/PerformAction; replies stream over a long-lived …/StreamTimeline as Connect
// envelopes of binary protobuf (gzip for big frames). Field layout mimics what was observed.

const RPC = '/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/';
let useRpc = true;
export function toggleTransport(): string {
  useRpc = !useRpc;
  return useRpc ? 'RPC' : 'REST';
}

const pv = (n: number): number[] => {
  const out: number[] = [];
  while (n > 127) {
    out.push((n & 127) | 128);
    n = Math.floor(n / 128);
  }
  out.push(n);
  return out;
};
const pnum = (no: number, v: number) => [...pv(no * 8), ...pv(v)];
const pbytes = (no: number, b: number[]) => [...pv(no * 8 + 2), ...pv(b.length), ...b];
const pstr = (no: number, x: string) => pbytes(no, [...new TextEncoder().encode(x)]);
const pmsg = (no: number, ...parts: number[][]) => pbytes(no, parts.flat());
const envelope = (flags: number, body: number[] | Uint8Array) => {
  const b = [...body];
  return Uint8Array.from([flags, (b.length >>> 24) & 255, (b.length >>> 16) & 255, (b.length >>> 8) & 255, b.length & 255, ...b]);
};
async function gzip(parts: number[]): Promise<Uint8Array> {
  const stream = new Blob([Uint8Array.from(parts)]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
const meta = [...pmsg(10, pstr(1, 'm'.repeat(15))), ...pnum(11, 1)];
const snapshotFrame = (c: Conv, leaf: string, busy: boolean) =>
  pmsg(1, meta, pmsg(1, pmsg(2, pstr(1, c.uuid), pstr(2, c.name), pnum(3, busy ? 2 : 1), pmsg(6, pstr(2, c.model ?? 'claude-sonnet-5-5')), pstr(7, leaf))));
const deltaFrame = (text: string) => pmsg(1, meta, pmsg(2, pstr(1, 'b'.repeat(29)), pstr(2, text)));
const heartbeatFrame = (n: number) => pmsg(1, pmsg(6, pnum(1, n)));

/** Open timeline streams per conversation (claude.ai keeps one open while you're in the chat). */
const timelines = new Map<string, Set<ReadableStreamDefaultController<Uint8Array>>>();
let beat = 0;
function push(convId: string, bytes: Uint8Array) {
  for (const ctl of timelines.get(convId) ?? []) {
    try {
      ctl.enqueue(bytes);
    } catch {
      timelines.get(convId)!.delete(ctl);
    }
  }
}
const uuidsIn = (b: Uint8Array) => [...new TextDecoder('latin1').decode(b).matchAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g)].map((m) => m[0]);
const bodyBytes = async (input: RequestInfo | URL, init?: RequestInit) =>
  init?.body instanceof Uint8Array ? init.body : input instanceof Request ? new Uint8Array(await input.clone().arrayBuffer()) : new Uint8Array(0);

function openTimeline(convId: string): Response {
  let ctl!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      ctl = c;
      timelines.set(convId, (timelines.get(convId) ?? new Set()).add(c));
      c.enqueue(envelope(0, heartbeatFrame(++beat)));
    },
    cancel() {
      timelines.get(convId)?.delete(ctl);
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'application/connect+proto' } });
}

async function performSend(convId: string, humanId: string, assistantId: string, prompt: string) {
  const c = store.get(convId);
  if (!c) return;
  const last = c.chat_messages[c.chat_messages.length - 1]?.uuid ?? 'root';
  const human: Msg = { uuid: humanId, parent_message_uuid: last, sender: 'human', text: prompt, created_at: nowIso() };
  const reply: Msg = { uuid: assistantId, parent_message_uuid: humanId, sender: 'assistant', text: '', created_at: nowIso(), stop_reason: null };
  c.chat_messages.push(human, reply);
  const full = `Here is a thoughtful answer about ${c.name.toLowerCase()}. ${para('follow-up', 4)}`;
  const chunks = full.match(/[\s\S]{1,60}/g) ?? [];
  push(convId, envelope(1, await gzip(snapshotFrame(c, assistantId, true))));
  for (const [i, chunk] of chunks.entries()) {
    await new Promise((r) => setTimeout(r, 120));
    reply.text += chunk;
    push(convId, envelope(0, deltaFrame(chunk)));
    if (i % 4 === 0) push(convId, envelope(0, heartbeatFrame(++beat)));
  }
  reply.stop_reason = 'end_turn';
  c.updated_at = nowIso();
  const chars = c.chat_messages.reduce((n, x) => n + x.text.length + (x.attachments ?? []).reduce((a, f) => a + (f.extracted_content?.length ?? 0), 0), 0);
  sessionUsed += 0.3 + chars / 4 / 100_000;
  push(convId, envelope(1, await gzip(snapshotFrame(c, assistantId, false))));
}

/** Changes the open chat's model, like picking another model in claude.ai's selector. */
export function switchModel(): string {
  const chat = /^\/chat\/([^/]+)/.exec(location.pathname)?.[1];
  const c = chat ? store.get(chat) : undefined;
  if (!c) return '—';
  c.model = c.model === 'claude-opus-5-5' ? 'claude-sonnet-5-5' : 'claude-opus-5-5';
  return c.model;
}

/** Session usage grows with each simulated reply (≈ 0.3% + 1% per 100K tokens re-read), like the real meter. */
let sessionUsed = 58;
const sessionResetsAt = Date.now() + 40 * 60_000;

window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.origin);
  const p = url.pathname;
  if (p === '/api/organizations') return json([{ uuid: ORG, capabilities: ['chat'] }]);
  if (p === `/api/organizations/${ORG}/usage`) {
    return json({
      five_hour: { utilization: Math.min(100, Math.round(sessionUsed)), resets_at: new Date(sessionResetsAt).toISOString() },
      seven_day: { utilization: 72, resets_at: nowIso(Math.round(0.6 * 7 * 86_400_000)) },
      seven_day_opus: { utilization: 31, resets_at: nowIso(Math.round(0.6 * 7 * 86_400_000)) },
    });
  }
  if (p === `/api/organizations/${ORG}/chat_conversations`) {
    return json(
      [...store.values()].map((c) => ({ uuid: c.uuid, name: c.name, summary: summaryOf(c), created_at: c.created_at, updated_at: c.updated_at, project: c.project ?? null })),
    );
  }
  if (p === `${RPC}StreamTimeline`) {
    const conv = uuidsIn(await bodyBytes(input, init))[0];
    return conv ? openTimeline(conv) : new Response(null, { status: 400 });
  }
  if (p === `${RPC}PerformAction`) {
    const [conv, humanId, assistantId] = uuidsIn(await bodyBytes(input, init));
    if (conv && humanId && assistantId) void performSend(conv, humanId, assistantId, 'Harness message');
    return new Response(new Uint8Array(0), { status: 200, headers: { 'content-type': 'application/proto' } });
  }
  const m = /^\/api\/organizations\/[^/]+\/chat_conversations\/([^/]+)(\/completion)?$/.exec(p);
  if (m && !m[2]) {
    const c = store.get(m[1]);
    return c ? json({ ...c, current_leaf_message_uuid: c.chat_messages[c.chat_messages.length - 1]?.uuid }) : new Response('{}', { status: 404 });
  }
  if (m && m[2]) {
    const c = store.get(m[1]) ?? conv(m[1], 'New chat', [], 0);
    store.set(c.uuid, c);
    const prompt = JSON.parse(String(init?.body ?? '{}')).prompt ?? '';
    const reply = String(prompt).includes(SNAPSHOT_HEADING)
      ? snapshotReply
      : String(prompt).includes('organize request')
        ? organizeReply(String(prompt))
        : `Here is a thoughtful answer about ${c.name.toLowerCase()}. ${para('follow-up', 4)}`;
    const last = c.chat_messages[c.chat_messages.length - 1]?.uuid ?? 'root';
    const h: Msg = { uuid: `msg-${++seq}`, parent_message_uuid: last, sender: 'human', text: prompt, created_at: nowIso() };
    c.chat_messages.push(h, { uuid: `msg-${++seq}`, parent_message_uuid: h.uuid, sender: 'assistant', text: reply, created_at: nowIso(), stop_reason: 'end_turn' });
    const chars = c.chat_messages.reduce((n, x) => n + x.text.length + (x.attachments ?? []).reduce((a, f) => a + (f.extracted_content?.length ?? 0), 0), 0);
    sessionUsed += 0.3 + chars / 4 / 100_000;
    c.updated_at = nowIso();
    const chunks = reply.match(/[\s\S]{1,120}/g) ?? [];
    return sse(
      [
        { type: 'message_start', message: { model: 'claude-sonnet-4-5-20250929' } },
        ...chunks.map((text) => ({ type: 'content_block_delta', delta: { type: 'text_delta', text } })),
        { type: 'message_stop' },
      ],
      Math.max(40, Math.floor(2_400 / Math.max(1, chunks.length))),
    );
  }
  return original(input, init);
};

/**
 * Claude's answer to an "Organize with Claude" request: one JSON block grouping the listed chats
 * by the first word of their title. Add "invalid" to the request before sending to get a reply
 * the extension must reject (a comment inside the JSON).
 */
function organizeReply(prompt: string): string {
  const items = prompt
    .split('\n')
    .filter((l) => l.startsWith('{"id"'))
    .map((l) => JSON.parse(l) as { id: string; title: string; project?: string });
  const word = (t: string) => (t.split(/\s+/)[0] ?? 'Misc').replace(/[^A-Za-z]/g, '') || 'Misc';
  const rows = items.map((i) => ({
    id: i.id,
    collection: i.project ? '' : word(i.title),
    tags: i.title.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 4).slice(0, 2),
  }));
  const body = JSON.stringify(rows, null, 2);
  const block = prompt.includes('invalid') ? body.replace('[', '[ // grouped by title') : body;
  const fence = '`'.repeat(3);
  return `Here are my suggestions:\n\n${fence}json\n${block}\n${fence}\n\nLet me know if you want changes.`;
}

/** "Sends" whatever is in the harness composer to the open chat, like pressing Send on claude.ai. */
export async function sendFromComposer() {
  const editor = document.querySelector<HTMLElement>('.composer [contenteditable]');
  let chat = /^\/chat\/([^/]+)/.exec(location.pathname)?.[1];
  const text = editor?.innerText.trim() ?? '';
  if (!chat && text) {
    // Like claude.ai: sending from a new chat creates the conversation and opens it.
    chat = crypto.randomUUID();
    history.pushState({}, '', `/chat/${chat}`);
  }
  if (!chat) return alert('Open a chat first (the "Long chat" button).');
  if (editor) editor.textContent = '';
  if (useRpc) {
    // Like claude.ai today: keep a timeline stream open for the chat, then send via PerformAction.
    if (!timelines.get(chat)?.size) {
      void fetch(`${RPC}StreamTimeline`, { method: 'POST', body: Uint8Array.from(pmsg(1, pstr(1, chat))) }).then(async (r) => {
        const reader = r.body?.getReader();
        for (;;) if (!reader || (await reader.read()).done) break; // the page consumes it
      });
      await new Promise((r) => setTimeout(r, 200));
    }
    const id = () => crypto.randomUUID();
    const body = Uint8Array.from([...pmsg(1, pstr(2, chat), pnum(3, 3)), ...pmsg(2, pstr(1, id()), pstr(2, id()), pstr(3, text || 'Continue'))]);
    await fetch(`${RPC}PerformAction`, { method: 'POST', body });
    return;
  }
  const res = await fetch(`/api/organizations/${ORG}/chat_conversations/${chat}/completion`, {
    method: 'POST',
    body: JSON.stringify({ prompt: text || 'Continue', model: 'claude-sonnet-4-5-20250929' }),
  });
  await res.text(); // the page consumes the stream like Claude's UI would
}
