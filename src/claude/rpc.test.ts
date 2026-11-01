import { describe, expect, it } from 'vitest';
import { decodeProto, isCompressed, readEnvelopes, RPC_RE, sendSignals, streamConversation, timelineSignals } from './rpc';

// Tiny protobuf writer for synthetic fixtures, shaped like the frames claude.ai sends (no real data).
const varint = (n: number): number[] => {
  const out: number[] = [];
  while (n > 127) {
    out.push((n & 127) | 128);
    n = Math.floor(n / 128);
  }
  out.push(n);
  return out;
};
const num = (no: number, v: number) => [...varint(no * 8), ...varint(v)];
const bytes = (no: number, b: number[]) => [...varint(no * 8 + 2), ...varint(b.length), ...b];
const str = (no: number, s: string) => bytes(no, [...new TextEncoder().encode(s)]);
const msg = (no: number, ...parts: number[][]) => bytes(no, parts.flat());
const envelope = (flags: number, body: number[]) => [flags, (body.length >>> 24) & 255, (body.length >>> 16) & 255, (body.length >>> 8) & 255, body.length & 255, ...body];

async function pipe(b: Uint8Array, t: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([new Uint8Array(b)]).stream().pipeThrough(t)).arrayBuffer());
}
const gzip = (parts: number[]) => pipe(Uint8Array.from(parts), new CompressionStream('gzip'));
const gunzip = (b: Uint8Array) => pipe(b, new DecompressionStream('gzip'));

const CONV = '172dd95f-73f9-4a60-b283-7954d337b280';
const HUMAN = 'eb4ffad2-f450-4c09-9b7a-dd8a3f1fe61c';
const REPLY = 'a2170516-b296-48ac-9121-53b762397d68';

const meta = [...msg(10, str(1, 'x'.repeat(15))), ...num(11, 1)];
const snapshot = (model: string, leaf: string) =>
  msg(1, meta, msg(1, msg(2, str(1, CONV), str(2, 'A chat title here'), num(3, 2), msg(6, str(2, model)), str(7, leaf))));
const heartbeat = (n: number) => msg(1, msg(6, num(1, n)));
const delta = (text: string) => msg(1, meta, msg(2, str(1, 'b'.repeat(29)), str(2, text)));
const record = (id: string, parent: string) => msg(1, meta, msg(1, msg(3, str(1, id), str(2, CONV), num(3, 2), str(11, parent))));
const toolEvent = (name: string) => msg(1, meta, msg(1, msg(5, str(1, 'c'.repeat(29)), str(9, `{"tool":"${name}","query":"weather"}`), num(24, 3))));

describe('claude.ai RPC transport', () => {
  it('recognizes the send and timeline endpoints', () => {
    expect(RPC_RE.exec('https://claude.ai/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/StreamTimeline')?.[1]).toBe('StreamTimeline');
    expect(RPC_RE.exec('/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/PerformAction')?.[1]).toBe('PerformAction');
    expect(RPC_RE.test('/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/ReportViewing')).toBe(false);
  });

  it('splits Connect envelopes and keeps a partial frame for the next chunk', async () => {
    const a = envelope(0, heartbeat(3));
    const b = envelope(1, [...(await gzip(snapshot('claude-sonnet-5-5', REPLY)))]);
    const all = Uint8Array.from([...a, ...b]);
    const first = readEnvelopes(all.subarray(0, a.length + 7));
    expect(first.frames).toHaveLength(1);
    expect(first.rest.length).toBe(7);
    const both = readEnvelopes(all);
    expect(both.frames.map(isCompressed)).toEqual([false, true]);
    expect(both.rest.length).toBe(0);
  });

  it('reads the model and current reply from a compressed snapshot', async () => {
    const frame = readEnvelopes(Uint8Array.from(envelope(1, [...(await gzip(snapshot('claude-sonnet-5-5', REPLY)))]))).frames[0];
    const s = timelineSignals(await gunzip(frame.body), CONV);
    expect(s.snapshot).toEqual({ conversationId: CONV, model: 'claude-sonnet-5-5', leafId: REPLY });
    expect(s.activity).toBe(true);
  });

  it('treats heartbeats as no activity and content frames as activity', () => {
    expect(timelineSignals(Uint8Array.from(heartbeat(29)), CONV)).toEqual({ snapshot: null, activity: false });
    expect(timelineSignals(Uint8Array.from(delta('Hello! How can I help today?')), CONV)).toEqual({ snapshot: null, activity: true });
  });

  it('keeps following a tool-using turn: tool frames count as activity, the model stays known', () => {
    const turn = [snapshot('claude-opus-5-5', REPLY), record(REPLY, HUMAN), delta('Let me search.'), toolEvent('web_search'), delta('It is sunny.')];
    const signals = turn.map((f) => timelineSignals(Uint8Array.from(f), CONV));
    expect(signals.every((s) => s.activity)).toBe(true);
    expect(signals.filter((s) => s.snapshot).map((s) => s.snapshot!.model)).toEqual(['claude-opus-5-5']);
  });

  it('tells a send from other actions, and finds the conversation of a timeline stream', () => {
    const send = Uint8Array.from([...msg(1, str(2, CONV), num(3, 3)), ...msg(2, str(1, HUMAN), str(2, REPLY), str(3, 'Hello there?'))]);
    const other = Uint8Array.from(msg(1, str(2, CONV), num(3, 3)));
    expect(sendSignals(send, null)).toEqual({ isSend: true, conversationId: CONV });
    expect(sendSignals(other, CONV).isSend).toBe(false);
    expect(streamConversation(Uint8Array.from(msg(1, str(1, CONV))), null)).toBe(CONV);
    expect(streamConversation(null, CONV)).toBe(CONV);
  });

  it('rejects bytes that are not protobuf', () => {
    expect(decodeProto(Uint8Array.from([0x00, 0x01]))).toBeNull(); // field number 0
    expect(decodeProto(Uint8Array.from([0x0a, 0x09, 0x61]))).toBeNull(); // length past the end
    expect(timelineSignals(Uint8Array.from([0x0a, 0x09, 0x61]), CONV).snapshot).toBeNull();
  });
});
