import type { LimitsState } from './limits-state';
import { ringIcon } from './usage-planning';

export function toolbarState(state: LimitsState, now: number, spendingCredits = false, failure: string | null = null) {
  const hero = state.hero;
  if (failure || !hero || hero.justReset || state.head.level === 'reset' || hero.pct === null) {
    return { title: failure ?? (hero ? state.head.text : 'Waiting for claude.ai'), ring: ringIcon('calm', null, null, false) };
  }
  const minutes = hero.resetsAt === null ? null : (hero.resetsAt - now) / 60000;
  const ring = ringIcon(hero.level, hero.pct, minutes, spendingCredits);
  const title = ring.dashed ? `Using credits · ${hero.name.toLowerCase()} out` : state.head.text;
  return { title, ring };
}
