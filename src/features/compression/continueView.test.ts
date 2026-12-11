/* v2 step 5.7: "Continue in new chat" — reply detection, preview sections and the improve card (HANDOFF §6.4). */

import { describe, expect, it } from 'vitest';
import { parseTranscript } from '../../shared/transcript';
import { conversationJson } from '../fixtures';
import { continueSubtitle, IMPROVE_CARD, improveState } from './continueView';
import { buildLocalSnapshot, SNAPSHOT_HEADING, snapshotPrompt, snapshotReply, snapshotSections } from './snapshot';

const chat = (msgs: Array<[sender: 'human' | 'assistant', text: string]>) =>
  parseTranscript(conversationJson('x', msgs.map(([sender, text], i) => ({ uuid: `m${i}`, sender, text, created_at: '' })) as never))!;

const GOOD = `Here it is.\n\n${SNAPSHOT_HEADING}\n\n## Objective\nShip v2.\n\n## Decisions Made\n- Eight departments.\n\n## Pending Tasks\n1. Map plumbing.`;

describe('Claude’s reply to "Improve" (§6.4)', () => {
  it('found: heading and at least two known sections', () => {
    const t = chat([['human', 'hi'], ['assistant', 'hello'], ['human', snapshotPrompt()], ['assistant', GOOD]]);
    const r = snapshotReply(t, 2);
    expect(r.kind).toBe('found');
    expect(r.kind === 'found' && r.markdown.startsWith(SNAPSHOT_HEADING)).toBe(true);
  });
  it('unreadable: Claude answered without the format, or with the heading but no sections', () => {
    expect(snapshotReply(chat([['human', snapshotPrompt()], ['assistant', 'Sure, here is a summary: we built things.']])).kind).toBe('unreadable');
    expect(snapshotReply(chat([['human', snapshotPrompt()], ['assistant', `${SNAPSHOT_HEADING}\nJust prose.`]])).kind).toBe('unreadable');
  });
  it('none: no reply yet, or only replies from before the request was placed', () => {
    expect(snapshotReply(chat([['human', snapshotPrompt()]])).kind).toBe('none');
    // An older request and its good answer sit before this request's placement (4 messages then).
    const old = chat([['human', snapshotPrompt()], ['assistant', GOOD], ['human', 'more'], ['assistant', 'ok']]);
    expect(snapshotReply(old, 4).kind).toBe('none');
    expect(snapshotReply(old, 0).kind).toBe('found');
  });
});

describe('preview (§6.4)', () => {
  it('preserves the headings of the local draft as editable Markdown', () => {
    const t = chat([['human', 'I run a hardware store. Help me organise the inventory. Every item must have a SKU.'], ['assistant', 'Sure.']]);
    const titles = snapshotSections(buildLocalSnapshot(t)).map(section => section.title);
    expect(titles[0]).toBe('Objective');
    expect(titles).toContain('Rules / Constraints');
    expect(titles).toContain('Pending Tasks');
  });

  it('the draft leaves out our snapshot requests and Claude’s snapshot replies', () => {
    const t = chat([['human', 'I run a hardware store. Every item must have a SKU.'], ['assistant', 'Sure.'], ['human', snapshotPrompt()], ['assistant', GOOD]]);
    const draft = buildLocalSnapshot(t);
    expect(draft).not.toContain('Please create a Conversation Memory Snapshot');
    expect(draft).not.toContain('Eight departments');
    expect(draft).toContain('Every item must have a SKU');
  });
});

describe('header, size line and the improve card (§6.4)', () => {
  it('subtitle identifies the chat and the exact message count', () => {
    expect(continueSubtitle('Inventory organization', 16)).toBe('From "Inventory organization" · 16 messages');
  });
  it('one state at a time: no box > waiting > unreadable > improved > draft', () => {
    const base = { noBox: false, pending: false, unreadable: false, improved: false };
    expect(improveState(base)).toBe('idle');
    expect(improveState({ ...base, improved: true })).toBe('improved');
    expect(improveState({ ...base, improved: true, unreadable: true })).toBe('unreadable');
    expect(improveState({ ...base, unreadable: true, pending: true })).toBe('waiting');
    expect(improveState({ ...base, pending: true, noBox: true })).toBe('no-box');
  });
  it('board wording and buttons', () => {
    expect(IMPROVE_CARD.idle.button).toBe('Improve · 1 reply');
    expect(IMPROVE_CARD.waiting).toMatchObject({ button: 'Place again', icon: 'spinner' });
    expect(IMPROVE_CARD.improved.button).toBe('Improve again');
    expect(IMPROVE_CARD.unreadable).toMatchObject({ button: 'Try again', look: 'warn' });
    expect(IMPROVE_CARD['no-box']).toMatchObject({ button: 'Copy again', look: 'muted' });
  });
});
