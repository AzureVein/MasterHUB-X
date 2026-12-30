import type { Action } from './types.ts';

/**
 * Learns by counting which key the user presses after something has happened. No model and nothing outside this computer.
 * The way of counting is based on `next.rs` of HubDeck (https://github.com/Przemotar/hubdeck, MIT license, see THIRD_PARTY_NOTICES.md).
 */

/** A key pressed this soon after something has happened belongs to it. */
export const AFTER = 30_000;
/** The key is lit for this long, or until any key is pressed. */
export const LIT = 20_000;
/** Offered when it was so this often, and at least every second time. */
const SURE = 3;
/** Then everything is halved, so a new habit wins over an old one. */
const FULL = 24;
/** Things that happen in one profile. The rarest go first. */
const MOST = 200;
const PLACES = 40;

/** How often it happened, and which keys came next: how many times, and what each of them did then. */
interface Seen { times: number; then: Record<string, { count: number; does: string }> }
/** Profile, then what happened. */
export type Habits = Record<string, Record<string, Seen>>;
export interface Open { profile: string; name: string; at: number }

/** Keys that can be seen now, with what they do. */
export type Shown = Record<string, string>;

/** A short mark of an action, so that no text, address or name is kept. */
export function markOf({ type, param = '', second }: Action): string {
  let hash = 0x811c9dc5;
  for (const char of `${param}|${second ? `${second.type}|${second.param ?? ''}` : ''}`) hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193);
  return `${type}#${(hash >>> 0).toString(16)}`;
}

/** The key that mostly followed. A key that does something else now has no habit yet. */
export function likely(seen: Seen | undefined, shown: Shown, times = seen?.times ?? 0): string | undefined {
  const best = Object.entries(seen?.then ?? {}).filter(([key, { does }]) => shown[key] === does).sort(([, a], [, b]) => b.count - a.count)[0];
  return best && best[1].count >= SURE && best[1].count * 2 >= times ? best[0] : undefined;
}

export function happened(habits: Habits, profile: string, name: string): Habits {
  const own = habits[profile] ?? {};
  let { times, then } = own[name] ?? { times: 0, then: {} };
  times += 1;
  if (times > FULL) {
    times = Math.floor(times / 2);
    then = Object.fromEntries(Object.entries(then).map(([key, item]) => [key, { ...item, count: Math.floor(item.count / 2) }] as const).filter(([, { count }]) => count > 0));
  }
  const next = Object.entries({ ...own, [name]: { times, then } });
  const kept = next.length > MOST ? next.filter(([id]) => id === name || id !== next.reduce((rare, item) => item[0] !== name && item[1].times < rare[1].times ? item : rare, next[0][0] === name ? next[1] : next[0])[0]) : next;
  return { ...habits, [profile]: Object.fromEntries(kept) };
}

/** The key answers everything that has happened just before. The same key again is no next step. */
export function answered(habits: Habits, open: Open[], profile: string, control: string, does: string, now: number): Habits {
  let next = habits;
  for (const { profile: owner, name, at } of open) {
    const seen = next[owner]?.[name];
    if (owner !== profile || now - at >= AFTER || name === `key:${control}` || !seen) continue;
    const old = seen.then[control];
    next = { ...next, [owner]: { ...next[owner], [name]: { ...seen, then: { ...seen.then, [control]: { count: (old?.does === does ? old.count : 0) + 1, does } } } } };
  }
  return next;
}

/** Only what could have been written by this file. */
export function readHabits(raw: unknown): Habits {
  const items = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value as Record<string, unknown>) : [];
  const count = (value: unknown) => typeof value === 'number' && value > 0 ? Math.min(FULL, Math.floor(value)) : 0;
  return Object.fromEntries(items(raw).map(([profile, all]) => [profile, Object.fromEntries(items(all).slice(0, MOST).map(([name, seen]) => {
    const { times, then } = (seen ?? {}) as { times?: unknown; then?: unknown };
    return [name, { times: count(times), then: Object.fromEntries(items(then).slice(0, PLACES).flatMap(([key, item]) => {
      const { count: number, does } = (item ?? {}) as { count?: unknown; does?: unknown };
      return count(number) && typeof does === 'string' ? [[key, { count: count(number), does }]] : [];
    })) }];
  }))]));
}
