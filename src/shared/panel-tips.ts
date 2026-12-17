import { DAY } from './constants';

export const PANEL_TIPS = [
  { id: 'edit-message', text: 'Edit your last message to correct it. This replaces the reply instead of adding one.' },
  { id: 'new-topic', text: 'Start a new chat when you change topics so replies use less of the previous conversation.' },
  { id: 'model-menu', text: 'Use Haiku for simpler tasks to save your weekly limit. Switch in the model menu.' },
] as const;

export type TipId = typeof PANEL_TIPS[number]['id'];

export function isTipId(value: unknown): value is TipId {
  return PANEL_TIPS.some(tip => tip.id === value);
}

export function tipForDay(date: Date, hidden: readonly TipId[], offset: number) {
  const available = PANEL_TIPS.filter(tip => !hidden.includes(tip.id));
  if (!available.length) return null;
  const day = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY);
  const start = (day % available.length + available.length) % available.length;
  return available[(start + offset) % available.length];
}
