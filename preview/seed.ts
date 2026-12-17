/* Deterministic sample data for the preview harness. */

import { KEYS } from '../src/shared/constants';
import type { ConversationMeta, LimitSample, LimitsSnapshot, UsageEvent } from '../src/shared/types';

export const LONG_CHAT_ID = '33333333-3333-4333-8333-333333333333';

let s = 42;
const rand = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;

export function seedData(force = false) {
  // Seeded once (limits stay; cu.events is moved into IndexedDB by the v4 migration on load).
  if (!force && localStorage.getItem(`mockchrome:${KEYS.limits}`)) return;
  const now = Date.now();
  const events: UsageEvent[] = [];
  const conversations: Record<string, ConversationMeta> = {};
  const models = ['claude-sonnet-4-5-20250929', 'claude-opus-4-1-20250805', 'claude-haiku-4-5-20251001'];

  for (let d = 140; d >= 0; d--) {
    const day = new Date(now - d * 86_400_000);
    const weekend = day.getDay() === 0 || day.getDay() === 6;
    if (rand() < (weekend ? 0.55 : 0.12)) continue;
    const sessions = 1 + Math.floor(rand() * (weekend ? 2 : 4));
    for (let c = 0; c < sessions; c++) {
      const id = `${d}-${c}-${Math.floor(rand() * 1e9)}`;
      const model = models[rand() < 0.62 ? 0 : rand() < 0.7 ? 1 : 2];
      const hour = [9, 10, 11, 14, 15, 16, 20, 22][Math.floor(rand() * 8)];
      const start = new Date(day);
      start.setHours(hour, Math.floor(rand() * 60), 0, 0);
      if (start.getTime() > now) continue;
      const turns = 2 + Math.floor(rand() * 9);
      let ctx = 0;
      for (let t = 0; t < turns; t++) {
        const ts = start.getTime() + t * 150_000;
        if (ts > now) break;
        const prompt = 200 + rand() * 1500;
        const resp = 800 + rand() * 5000;
        events.push({
          id: `${id}-${t}`,
          ts,
          conversationId: id,
          model,
          family: model.includes('opus') ? 'opus' : model.includes('haiku') ? 'haiku' : 'sonnet',
          inputTokens: Math.round((ctx + prompt) / 4),
          outputTokens: Math.round(resp / 4),
          durationMs: 4_000 + rand() * 20_000,
          kind: 'message',
        });
        ctx += prompt + resp;
      }
      conversations[id] = {
        id,
        firstSeen: start.getTime(),
        lastSeen: start.getTime() + turns * 150_000,
        messages: turns,
        contextChars: ctx,
        lastResponseChars: 2000,
        family: 'sonnet',
      };
    }
  }
  events.sort((a, b) => a.ts - b.ts);

  const limits: LimitsSnapshot = {
    session: { utilization: 58, resetsAt: now + 42 * 60_000 },
    weekly: { utilization: 72, resetsAt: now + (41 * 60 + 12) * 60_000 },
    modelWeekly: [{ key: 'opus', label: 'Opus', utilization: 31, resetsAt: now + (41 * 60 + 12) * 60_000 }],
    source: 'api',
    fetchedAt: now - 70_000,
  };

  const limitHistory: LimitSample[] = [];
  let sess = 0;
  let week = 20;
  for (let t = now - 7 * 86_400_000; t <= now; t += 30 * 60_000) {
    const h = new Date(t).getHours();
    if (h === 4) sess = 0;
    if (h >= 9 && h <= 22 && rand() < 0.5) {
      sess = Math.min(100, sess + rand() * 9);
      week = Math.min(100, week + rand() * 0.9);
    }
    limitHistory.push({ ts: t, session: Math.round(sess), weekly: Math.round(week) });
  }
  limitHistory.push({ ts: now, session: 58, weekly: 72 });

  // A long chat for the context meter (~142K tokens of history → "Monitor", 71%).
  const longId = LONG_CHAT_ID;
  for (let t = 0; t < 14; t++) {
    events.push({
      id: `long-${t}`,
      ts: now - (14 - t) * 240_000,
      conversationId: longId,
      model: models[0],
      family: 'sonnet',
      inputTokens: Math.round((t * 18_500) / 4),
      outputTokens: 1_100,
      durationMs: 12_000,
      kind: 'message',
    });
  }
  conversations[longId] = {
    id: longId,
    firstSeen: now - 60 * 60_000,
    lastSeen: now - 240_000,
    messages: 14,
    contextChars: 570_000, // replaced by the real transcript size once the chat is opened
    lastResponseChars: 4_400,
    family: 'sonnet',
    seeded: true,
  };

  const put = (k: string, v: unknown) => localStorage.setItem(`mockchrome:${k}`, JSON.stringify(v));
  // Written as v1.x stored it, so every reseed runs the v4 migration (cu.events → IndexedDB).
  put(KEYS.legacyEvents, events);
  put(KEYS.conversations, conversations);
  put(KEYS.limits, limits);
  put(KEYS.limitHistory, limitHistory);
}
