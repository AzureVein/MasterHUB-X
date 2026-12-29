import type { Action, ActionType } from './types.ts';

/** Actions that show something from the internet. */
const FEEDS: ActionType[] = ['weather', 'calendar', 'webValue', 'scriptValue'];
export const isFeed = (action?: Action): action is Action => action !== undefined && FEEDS.includes(action.type);

/** One address that is read again and again. */
export interface Source { address: string; /** Minutes between two readings. */ every: number }
export interface Feed { /** Time of the last good answer. */ at: number; text: string }
export type Feeds = Record<string, Feed>;

/** Marks a source that is a command of the user and not an address. */
export const COMMAND = 'command:';

/** After an error the next try comes sooner than usual. */
const RETRY = 2;
const MINUTE = 60_000;

/** Which addresses should be read now. `tried` has the time of the last try. */
export function dueSources(sources: Source[], feeds: Feeds, tried: Readonly<Record<string, number>>, now: number): string[] {
  return sources.filter(({ address, every }) => {
    const last = tried[address];
    if (last === undefined) return true;
    const answered = (feeds[address]?.at ?? -1) >= last;
    return now - last >= (answered ? every : Math.min(every, RETRY)) * MINUTE;
  }).map(({ address }) => address);
}

/** `webcal://` is how calendars mark their addresses. The same content is under `https://`. */
export const plainAddress = (address: string) => address.trim().replace(/^webcal:\/\//i, 'https://');

/** One address for each source, with the shortest pause that somebody wants. */
export function mergeSources(sources: Source[]): Source[] {
  const all = new Map<string, number>();
  for (const { address, every } of sources) all.set(address, Math.min(every, all.get(address) ?? Infinity));
  return [...all].map(([address, every]) => ({ address, every })).sort((a, b) => a.address < b.address ? -1 : 1);
}
