/* claude.ai's RPC transport (since late Oct 2026): replies no longer stream from
 * `/api/…/chat_conversations/{id}/completion` but over Connect RPC with binary protobuf:
 *
 *   POST /claudeai-rpc/…ConversationService/PerformAction   send (conversation, human + assistant message ids, prompt)
 *   POST /claudeai-rpc/…ConversationService/StreamTimeline  long-lived server stream of the conversation's timeline
 *
 * The schema isn't public, so nothing here depends on field numbers: signals are found by
 * the *shape* of values — UUIDs and `claude-*` model ids — which survives renumbering.
 * Pure functions only (unit-tested); the page-world wiring lives in injected/interceptor.ts. */

export const RPC_RE = /\/claudeai-rpc\/[\w.]+\.ConversationService\/(PerformAction|StreamTimeline)(?:[?#]|$)/;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODEL_RE = /^claude-[a-z0-9][a-z0-9.-]*$/i;
/** Frames this small carry no content (heartbeats / sequence counters). */
const HEARTBEAT_MAX_BYTES = 16;

// ---- Connect envelopes ----------------------------------------------------------

export interface Envelope {
  /** bit 0: compressed (gzip), bit 1: end of stream */
  flags: number;
  body: Uint8Array;
}

/** Splits a byte buffer into complete Connect envelopes (1 flag byte + 4-byte big-endian length). */
export function readEnvelopes(buf: Uint8Array): { frames: Envelope[]; rest: Uint8Array } {
  const frames: Envelope[] = [];
  let o = 0;
  while (o + 5 <= buf.length) {
    const len = ((buf[o + 1] << 24) | (buf[o + 2] << 16) | (buf[o + 3] << 8) | buf[o + 4]) >>> 0;
    if (o + 5 + len > buf.length) break;
    frames.push({ flags: buf[o], body: buf.subarray(o + 5, o + 5 + len) });
    o += 5 + len;
  }
  return { frames, rest: buf.subarray(o) };
}

export const isCompressed = (e: Envelope) => (e.flags & 1) === 1;
export const isEndOfStream = (e: Envelope) => (e.flags & 2) === 2;

// ---- generic protobuf ---------------------------------------------------------------

export interface ProtoField {
  no: number;
  /** varint / fixed numbers */
  num?: number;
  /** printable text, when the bytes are UTF-8 */
  str?: string;
  /** nested message, when the bytes also parse as one */
  msg?: ProtoField[];
}

const utf8 = new TextDecoder('utf-8', { fatal: true });

function readVarint(b: Uint8Array, i: number): [number, number] {
  let result = 0;
  let shift = 0;
  for (;;) {
    if (i >= b.length) throw new RangeError('truncated varint');
    const x = b[i++];
    result += (x & 0x7f) * 2 ** shift;
    if (!(x & 0x80)) return [result, i];
    shift += 7;
    if (shift > 63) throw new RangeError('varint too long');
  }
}

function asText(bytes: Uint8Array): string | undefined {
  try {
    const s = utf8.decode(bytes);
    // Printable text only (allow whitespace); binary that happens to be valid UTF-8 is not text.
    return /^[^\x00-\x08\x0e-\x1f]*$/.test(s) ? s : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Decodes protobuf without a schema. Length-delimited values keep both readings when they
 * fit (text *and* nested message), since the wire format can't tell them apart.
 * Returns null when the bytes aren't a well-formed message.
 */
export function decodeProto(b: Uint8Array, depth = 0): ProtoField[] | null {
  const out: ProtoField[] = [];
  let i = 0;
  try {
    while (i < b.length) {
      let key: number;
      [key, i] = readVarint(b, i);
      const no = Math.floor(key / 8);
      const wire = key & 7;
      if (no === 0) return null;
      if (wire === 0) {
        let v: number;
        [v, i] = readVarint(b, i);
        out.push({ no, num: v });
      } else if (wire === 2) {
        let len: number;
        [len, i] = readVarint(b, i);
        if (i + len > b.length) return null;
        const sub = b.subarray(i, i + len);
        i += len;
        const field: ProtoField = { no };
        const text = asText(sub);
        if (text !== undefined) field.str = text;
        if (depth < 12 && len > 0 && !(text !== undefined && (UUID_RE.test(text) || MODEL_RE.test(text)))) {
          const nested = decodeProto(sub, depth + 1);
          if (nested && nested.length) field.msg = nested;
        }
        out.push(field);
      } else if (wire === 5) {
        if (i + 4 > b.length) return null;
        i += 4;
        out.push({ no, num: 0 });
      } else if (wire === 1) {
        if (i + 8 > b.length) return null;
        i += 8;
        out.push({ no, num: 0 });
      } else {
        return null;
      }
    }
  } catch {
    return null;
  }
  return out;
}

/** Every string value in the tree (both readings of ambiguous fields). */
export function collectStrings(fields: ProtoField[] | null, out: string[] = []): string[] {
  for (const f of fields ?? []) {
    if (f.str !== undefined) out.push(f.str);
    if (f.msg) collectStrings(f.msg, out);
  }
  return out;
}

export function collectUuids(fields: ProtoField[] | null): string[] {
  return [...new Set(collectStrings(fields).filter((s) => UUID_RE.test(s)).map((s) => s.toLowerCase()))];
}

// ---- timeline signals ---------------------------------------------------------------

export interface ConversationSnapshot {
  conversationId: string;
  /** the model the conversation is using right now, e.g. "claude-sonnet-5-5" */
  model: string;
  /** current leaf message (the reply being written, once it exists) */
  leafId: string | null;
}

/**
 * A message that has a model id somewhere inside it and UUIDs of its own is a conversation
 * snapshot. The deepest such message wins, so an outer wrapper that happens to carry a UUID
 * is never mistaken for it.
 */
function findSnapshot(fields: ProtoField[], conversationId: string | null): ConversationSnapshot | null {
  for (const f of fields) {
    if (!f.msg) continue;
    const deeper = findSnapshot(f.msg, conversationId);
    if (deeper) return deeper;
    const direct = f.msg.map((x) => x.str).filter((s): s is string => s !== undefined && UUID_RE.test(s)).map((s) => s.toLowerCase());
    const model = collectStrings(f.msg).find((s) => MODEL_RE.test(s));
    if (model && direct.length) {
      const conv = conversationId && direct.includes(conversationId) ? conversationId : direct[0];
      const leafId = direct.find((u) => u !== conv) ?? null;
      return { conversationId: conv, model: model.toLowerCase(), leafId };
    }
  }
  return null;
}

export interface TimelineSignals {
  snapshot: ConversationSnapshot | null;
  /** the frame carries content (message records, text deltas, tool events) — not a heartbeat */
  activity: boolean;
}

export function timelineSignals(body: Uint8Array, conversationId: string | null): TimelineSignals {
  const activity = body.length > HEARTBEAT_MAX_BYTES;
  const fields = decodeProto(body);
  return { snapshot: fields ? findSnapshot(fields, conversationId) : null, activity };
}

/**
 * A PerformAction request that sends a message names the conversation plus the new human
 * and assistant messages (3+ distinct UUIDs); other actions name only the conversation.
 */
export function sendSignals(body: Uint8Array, conversationId: string | null): { isSend: boolean; conversationId: string | null } {
  const uuids = collectUuids(decodeProto(body));
  const conv = conversationId && uuids.includes(conversationId) ? conversationId : (uuids[0] ?? null);
  return { isSend: uuids.length >= 3, conversationId: conv };
}

/** The conversation a StreamTimeline subscription is for (its request names it). */
export function streamConversation(body: Uint8Array | null, fallback: string | null): string | null {
  if (!body) return fallback;
  const uuids = collectUuids(decodeProto(body));
  return fallback && uuids.includes(fallback) ? fallback : (uuids[0] ?? fallback);
}
