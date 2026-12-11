/* Fixed local Monday view for comparing the popup against R3Adds. */
import { KEYS } from '../src/shared/constants';
import type { BackgroundMessage } from '../src/shared/messaging';
import type { LimitSample, UsageEvent } from '../src/shared/types';

if (new URLSearchParams(location.search).get('recap') === '1') {
  const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
  const now = at(14, 9);
  const samples: LimitSample[] = [
    { ts: at(6, 18), session: 58, weekly: 78 },
    { ts: at(10, 16), session: 78, weekly: 73 },
    { ts: at(12, 14, 10), session: 55, weekly: 100 },
  ];
  const events: UsageEvent[] = Array.from({ length: 30 }, (_, day) =>
    Array.from({ length: day === 24 ? 20 : day % 12 + 1 }, (_, reply) => ({
      id: `recap-${day}-${reply}`,
      ts: at(day - 14, 11, reply),
      model: reply % 3 === 0 ? 'claude-opus-4-5' : 'claude-sonnet-4-5',
      family: reply % 3 === 0 ? 'opus' : 'sonnet',
      conversationId: day === 24 ? 'heavy' : `chat-${day}`,
      inputTokens: day === 24 ? 7_100 : 1_200,
      outputTokens: 500,
      kind: 'message' as const,
      durationMs: 0,
    })),
  ).flat();

  window.Date = new Proxy(Date, {
    construct(target, args) { return Reflect.construct(target, args.length ? args : [now]); },
    get(target, key, receiver) { return key === 'now' ? () => now : Reflect.get(target, key, receiver); },
  });
  const read = chrome.storage.local.get.bind(chrome.storage.local);
  const send = chrome.runtime.sendMessage.bind(chrome.runtime);
  Object.assign(chrome.storage.local, {
    async get(keys: string | string[]) {
      const raw = await read(keys);
      return Array.isArray(keys) && keys.includes(KEYS.limitHistory) ? {
        ...raw, [KEYS.limitHistory]: samples, [KEYS.replyCosts]: [{ cost: 2, ts: at(12, 14) }],
      } : raw;
    },
  });
  Object.assign(chrome.runtime, {
    sendMessage: (message: BackgroundMessage) => message.type === 'cu/events/query' ? Promise.resolve(events) : send(message),
  });
}
