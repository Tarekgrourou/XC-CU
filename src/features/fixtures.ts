/* Shared test fixtures (imported by *.test.ts only). */

import { parseTranscript, type Transcript } from '../shared/transcript';

let n = 0;
const msg = (sender: 'human' | 'assistant', text: string, extra: Record<string, unknown> = {}) => ({
  uuid: `m${++n}`,
  sender,
  text,
  created_at: new Date(Date.UTC(2026, 8, 1, 10, n)).toISOString(),
  ...extra,
});

/** Linear conversation JSON in claude.ai's shape (parent links added). */
export function conversationJson(name: string, messages: Array<ReturnType<typeof msg>>, extra: Record<string, unknown> = {}) {
  messages.forEach((m, i) => Object.assign(m, { parent_message_uuid: i ? messages[i - 1].uuid : '00000000-0000-4000-8000-000000000000' }));
  return { uuid: 'conv-1', name, chat_messages: messages, current_leaf_message_uuid: messages[messages.length - 1]?.uuid, ...extra };
}

// Topic words only, so messages about different topics really share no vocabulary.
const filler = (topic: string, i: number) => `${topic} ${i}. `.repeat(20);

export function inventoryTranscript(): Transcript {
  n = 0;
  const pricing = 'Competitor pricing survey spreadsheet with regional price points, discounts and seasonal promotions. '.repeat(6);
  const json = conversationJson('Inventory organization', [
    msg('human', 'I run a small hardware store and need to organize our inventory taxonomy. Answer professionally. We are moving from paper records to a spreadsheet.', {
      attachments: [{ file_name: 'stock-list.csv', extracted_content: 'sku,name,qty\n'.concat('A1,hammer,10\n'.repeat(40)) }],
    }),
    msg('assistant', 'Great — let us design a category taxonomy for the inventory. ' + filler('taxonomy', 1)),
    msg('human', 'Also, here is an old pricing file for reference. Answer professionally.', {
      attachments: [{ file_name: 'competitor-pricing.xlsx', extracted_content: pricing }],
    }),
    msg('assistant', 'We decided to use three levels: department, category and item. ' + filler('levels', 2)),
    msg('human', 'Tell me about the history of the medieval guild system in Florence and how merchants kept ledgers. ' + filler('guild history', 3)),
    msg('assistant', 'The medieval guilds of Florence regulated trades, apprentices and ledgers extensively. ' + filler('guild history', 4)),
    msg('human', 'Back to the inventory. Answer professionally. Never use abbreviations in category names.'),
    msg('assistant', 'Understood. Let us go with full names for every inventory category. ' + filler('inventory naming', 5)),
    msg('human', 'Answer professionally. What about seasonal inventory items in the taxonomy?'),
    msg('assistant', 'Seasonal inventory items get a tag rather than a category in the taxonomy. ' + filler('inventory seasonal', 6)),
    msg('human', 'Answer professionally. Can you write the documentation for the inventory taxonomy workflow?'),
    msg('assistant', 'Here is the inventory taxonomy workflow documentation.\n\n- [ ] Review category names with staff\n- [ ] Import stock-list.csv into the new spreadsheet\n\nNext step: map every SKU to a category. ' + filler('inventory workflow', 7)),
  ]);
  return parseTranscript(json)!;
}
