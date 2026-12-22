import type { Action, Bindings, Gesture, MenuSlot, Profile } from './types.ts';

/** What the dial shows now. The action engine decides, because it works also without the window. */
export interface DialState {
  index: number;
  /** Turning controls the chosen function. Otherwise it chooses one. */
  active: boolean;
}

/** More would be hard to find by turning. */
export const MENU_LIMIT = 12;

export const isMenuSlot = (gesture: string): gesture is MenuSlot => /^menu-\d+$/.test(gesture);
const numberOf = (slot: MenuSlot) => Number(slot.slice(5));

/** Functions of the dial in the order in which turning shows them. */
export function menuSlots(bindings: Bindings = {}): MenuSlot[] {
  return Object.keys(bindings).filter(isMenuSlot).sort((a, b) => numberOf(a) - numberOf(b));
}

export function nextSlot(bindings: Bindings = {}): MenuSlot {
  const last = menuSlots(bindings).at(-1);
  return `menu-${last ? numberOf(last) + 1 : 1}`;
}

export const dialFunctions = (profile: Profile): Action[] => profile.dialMenu ? menuSlots(profile.bindings.dial).map((slot) => profile.bindings.dial[slot]!) : [];

/** What the screen of the dial shows. */
export function dialAction(profile: Profile, state: DialState): Action | undefined {
  const functions = dialFunctions(profile);
  if (profile.dialMenu) return functions[Math.min(state.index, functions.length - 1)];
  return profile.bindings.dial?.turn ?? profile.bindings.dial?.press;
}

/** The first list starts with what the dial did before. Both sets are kept, so switching back loses nothing. */
export function setDialMenu(profile: Profile, on: boolean): Profile {
  const dial = profile.bindings.dial ?? {};
  const first = on && !menuSlots(dial).length ? [dial.turn, dial.press].filter((action) => action !== undefined) : [];
  const added = Object.fromEntries(first.map((action, index) => [`menu-${index + 1}`, { ...action }]));
  return { ...profile, dialMenu: on, bindings: { ...profile.bindings, dial: { ...dial, ...added } } };
}

export function moveSlot(bindings: Bindings, slot: MenuSlot, by: 1 | -1): { bindings: Bindings; slot: Gesture } {
  const slots = menuSlots(bindings);
  const other = slots[slots.indexOf(slot) + by];
  if (!other) return { bindings, slot };
  return { bindings: { ...bindings, [slot]: bindings[other], [other]: bindings[slot] }, slot: other };
}
