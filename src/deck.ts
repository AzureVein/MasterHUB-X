import { hasMenu, type DialState } from './dialMenu.ts';
import { globalOf, localOf, toGlobal, type Hub } from './hubs.ts';
import type { NameLookup } from './model.ts';
import { turnOf } from './orientation.ts';
import type { Profile } from './types.ts';
import { controlsIn, isDial, KINDS, kindOfModule, moduleName, moduleWith, numberOfModule, onFirst } from './units.ts';

/** One base with the page that is open on it. */
export interface Deck {
  hub: Hub;
  /** With the names of controls as if this were the only base. */
  view: Profile;
  pageId: string;
  names: NameLookup;
}

const RESTING: DialState = { index: 0, active: false };
/** What each dial shows, by its name. */
export type DialStates = Record<string, DialState>;
export const stateOf = (states: DialStates, control: string): DialState => states[control] ?? RESTING;

const isPlain = ({ seats }: Hub) => KINDS.every((kind) => seats[kind].every((seat, module) => seat === module));

/** All bases as one profile, with every control under the name that the hardware uses. */
export function deskOf(decks: Deck[]): Profile {
  const [{ hub: main, view: first }] = decks;
  if (decks.length === 1 && isPlain(main)) return first;
  const bindings: Profile['bindings'] = {};
  const looks: Profile['looks'] = {};
  const turns: Record<string, number> = {};
  const menus: string[] = [];
  for (const { hub, view } of decks) {
    Object.assign(bindings, toGlobal(hub, view.bindings));
    for (const [key, look] of Object.entries(view.looks)) {
      const [control, slot] = key.split(':');
      const name = globalOf(hub, control);
      if (name) looks[slot ? `${name}:${slot}` : name] = look;
    }
    for (const kind of KINDS) hub.seats[kind].forEach((seat, module) => { if (seat !== null) turns[moduleName(kind, seat)] = turnOf(view, moduleName(kind, module)); });
    for (const module of dialsOf(hub)) if (hasMenu(view, module.control)) menus.push(module.name);
  }
  return { ...first, bindings, looks, turns, dialMenu: menus.includes('dial'), dialMenus: menus.filter((name) => name !== 'dial') };
}

/** Dials that are on this base now. */
export const dialsOf = (hub: Hub): { control: string; name: string }[] => hub.seats.dial.flatMap((seat, module) => seat === null ? [] : [{ control: controlsIn(moduleName('dial', module))[0], name: controlsIn(moduleName('dial', seat))[0] }]);
/** All screens of a base: its own names. */
export const screensOf = (hub: Hub): string[] => (['dial', 'keys'] as const).flatMap((kind) => hub.seats[kind].flatMap((seat, module) => seat === null ? [] : controlsIn(moduleName(kind, module))));

/** Something that is drawn for one module of keys and one dial, on all modules of a base. Each may be turned in its own way. */
export function onEveryScreen<T>(hub: Hub, view: Profile, draw: (profile: Profile) => Record<string, T>): Record<string, T> {
  const drawn = new Map<number, Record<string, T>>();
  return Object.fromEntries(screensOf(hub).map((control) => {
    const module = numberOfModule(moduleWith(control));
    if (!drawn.has(module)) drawn.set(module, draw({ ...view, turns: { keys: turnOf(view, moduleName('keys', module)), dial: turnOf(view, moduleName('dial', module)) } }));
    return [control, drawn.get(module)![onFirst(control)]];
  }));
}

/** Where a control of the hardware belongs. */
export interface Spot { deck: number; view: Profile; pageId: string; control: string }
export function spotOf(decks: Deck[], control: string): Spot | undefined {
  const place = localOf(decks.map(({ hub }) => hub), control);
  return place && { deck: place.hub, view: decks[place.hub].view, pageId: decks[place.hub].pageId, control: place.control };
}

/** The dial that tells the news: on the base of `wanted`, or on the first base that has one. */
export function newsDial(hubs: Hub[], wanted: number): { hub: number; control: string; name: string } {
  for (const hub of [wanted, ...hubs.keys()]) {
    const dial = hubs[hub] && dialsOf(hubs[hub])[0];
    if (dial) return { hub, ...dial };
  }
  return { hub: 0, control: 'dial', name: 'dial' };
}
export const isKeys = (name: string) => kindOfModule(name) === 'keys';
export { isDial };
