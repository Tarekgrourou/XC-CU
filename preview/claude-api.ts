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
}
interface Conv {
  uuid: string;
  name: string;
  created_at: string;
  updated_at: string;
  project?: { uuid: string; name: string };
  chat_messages: Msg[];
}

let seq = 0;
const uid = (i: number) => `aaaaaaaa-0000-4000-8000-${String(i).padStart(12, '0')}`;

function conv(id: string, name: string, turns: Array<[string, string, Msg['attachments']?]>, daysAgo: number, project?: string): Conv {
  const msgs: Msg[] = [];
  turns.forEach(([human, assistant, attachments]) => {
    const h: Msg = { uuid: `msg-${++seq}`, parent_message_uuid: msgs[msgs.length - 1]?.uuid ?? 'root', sender: 'human', text: human, created_at: nowIso(-daysAgo * 86_400_000), attachments };
    msgs.push(h);
    msgs.push({ uuid: `msg-${++seq}`, parent_message_uuid: h.uuid, sender: 'assistant', text: assistant, created_at: nowIso(-daysAgo * 86_400_000) });
  });
  return {
    uuid: id,
    name,
    created_at: nowIso(-daysAgo * 86_400_000 - 3_600_000),
    updated_at: nowIso(-daysAgo * 86_400_000),
    project: project ? { uuid: `proj-${project}`, name: project } : undefined,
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
  ].map((c) => [c.uuid, c] as [string, Conv]),
]);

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

window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.origin);
  const p = url.pathname;
  if (p === '/api/organizations') return json([{ uuid: ORG, capabilities: ['chat'] }]);
  if (p === `/api/organizations/${ORG}/usage`) {
    return json({
      five_hour: { utilization: 58, resets_at: nowIso(40 * 60_000) },
      seven_day: { utilization: 72, resets_at: nowIso(Math.round(0.6 * 7 * 86_400_000)) },
      seven_day_opus: { utilization: 31, resets_at: nowIso(Math.round(0.6 * 7 * 86_400_000)) },
    });
  }
  if (p === `/api/organizations/${ORG}/chat_conversations`) {
    return json(
      [...store.values()].map((c) => ({ uuid: c.uuid, name: c.name, created_at: c.created_at, updated_at: c.updated_at, project: c.project ?? null })),
    );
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
      : `Here is a thoughtful answer about ${c.name.toLowerCase()}. ${para('follow-up', 4)}`;
    const last = c.chat_messages[c.chat_messages.length - 1]?.uuid ?? 'root';
    const h: Msg = { uuid: `msg-${++seq}`, parent_message_uuid: last, sender: 'human', text: prompt, created_at: nowIso() };
    c.chat_messages.push(h, { uuid: `msg-${++seq}`, parent_message_uuid: h.uuid, sender: 'assistant', text: reply, created_at: nowIso() });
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

/** "Sends" whatever is in the harness composer to the open chat, like pressing Send on claude.ai. */
export async function sendFromComposer() {
  const editor = document.querySelector<HTMLElement>('.composer [contenteditable]');
  const chat = /^\/chat\/([^/]+)/.exec(location.pathname)?.[1];
  const text = editor?.innerText.trim() ?? '';
  if (!chat) return alert('Open a chat first (the "Long chat" button).');
  if (editor) editor.textContent = '';
  const res = await fetch(`/api/organizations/${ORG}/chat_conversations/${chat}/completion`, {
    method: 'POST',
    body: JSON.stringify({ prompt: text || 'Continue', model: 'claude-sonnet-4-5-20250929' }),
  });
  await res.text(); // the page consumes the stream like Claude's UI would
}
