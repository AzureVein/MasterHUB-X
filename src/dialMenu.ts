import { isTimer } from './model.ts';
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
/** Every function of the dial has a look of its own. */
export const lookKey = (control: string, slot: Gesture) => isMenuSlot(slot) ? `${control}:${slot}` : control;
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
  return profile.bindings.dial?.[dialSlot(profile, state)];
}

export function dialSlot(profile: Profile, state: DialState): Gesture {
  const dial = profile.bindings.dial ?? {};
  if (profile.dialMenu) {
    const slots = menuSlots(dial);
    return slots[Math.min(state.index, slots.length - 1)] ?? nextSlot(dial);
  }
  // A timer on the screen does not stop the dial from changing the volume.
  return dial.press && (dial.press.type === 'song' || isTimer(dial.press) || !dial.turn) ? 'press' : 'turn';
}

/** The first list starts with what the dial did before. Both sets are kept, so switching back loses nothing. */
export function setDialMenu(profile: Profile, on: boolean): Profile {
  const dial = profile.bindings.dial ?? {};
  const first = on && !menuSlots(dial).length ? [dial.turn, dial.press].filter((action) => action !== undefined) : [];
  const looks = { ...profile.looks };
  // A gauge on the screen becomes a function, so that it does not disappear.
  const show = looks.dial?.show?.type;
  if (on && !menuSlots(dial).length && (show === 'gauge' || show === 'clock' || (show === 'song' && dial.press?.type !== 'song'))) {
    first.push({ type: show === 'song' ? 'song' : 'screen' });
    looks[lookKey('dial', `menu-${first.length}`)] = looks.dial;
  }
  const added = Object.fromEntries(first.map((action, index) => [`menu-${index + 1}`, { ...action }]));
  return { ...profile, looks, dialMenu: on, bindings: { ...profile.bindings, dial: { ...dial, ...added } } };
}

export function moveSlot(profile: Profile, slot: MenuSlot, by: 1 | -1): { profile: Profile; slot: Gesture } {
  const bindings = profile.bindings.dial ?? {};
  const slots = menuSlots(bindings);
  const other = slots[slots.indexOf(slot) + by];
  if (!other) return { profile, slot };
  const { [lookKey('dial', slot)]: look, [lookKey('dial', other)]: otherLook, ...looks } = profile.looks;
  if (look) looks[lookKey('dial', other)] = look;
  if (otherLook) looks[lookKey('dial', slot)] = otherLook;
  return { profile: { ...profile, looks, bindings: { ...profile.bindings, dial: { ...bindings, [slot]: bindings[other], [other]: bindings[slot] } } }, slot: other };
}
