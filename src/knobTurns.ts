import type { Bindings, Gesture, Profile, TurnSlot } from './types.ts';

/** A knob may turn several things. The first one is the usual `turn`. */
export const TURN_SLOTS = ['turn', 'turn-2', 'turn-3', 'turn-4'] as const satisfies Gesture[];
export const isTurnSlot = (gesture: string): gesture is TurnSlot => /^turn-[2-4]$/.test(gesture);

export const turnSlots = (bindings: Bindings = {}) => TURN_SLOTS.filter((slot) => bindings[slot]);
export const freeTurnSlot = (bindings: Bindings = {}) => TURN_SLOTS.find((slot) => !bindings[slot]);
/** Some press changes what the knob turns. */
export const changesTurn = (bindings: Bindings = {}) => [bindings.press, bindings.double, bindings.hold].some((action) => action?.type === 'nextTurn' || action?.second?.type === 'nextTurn');

/** How many times each knob has changed its function, by the profile and the control. */
export type Turned = Record<string, number>;
export const turnKey = (profile: Profile, control: string) => `${profile.id}/${control}`;

export function currentTurn(profile: Profile, control: string, turned: Turned): { index: number; count: number; slot?: typeof TURN_SLOTS[number] } {
  const slots = turnSlots(profile.bindings[control]);
  const index = slots.length ? (turned[turnKey(profile, control)] ?? 0) % slots.length : 0;
  return { index, count: slots.length, slot: slots[index] };
}

/** The profile in which every knob has only the function that it turns now. */
export function withTurns(profile: Profile, turned: Turned): Profile {
  const changed = Object.entries(profile.bindings).flatMap(([control, own]) => {
    const { slot } = currentTurn(profile, control, turned);
    if (!slot || !Object.keys(own).some(isTurnSlot)) return [];
    const rest = Object.fromEntries(Object.entries(own).filter(([gesture]) => !isTurnSlot(gesture)));
    return [[control, { ...rest, turn: own[slot] }] as const];
  });
  return changed.length ? { ...profile, bindings: { ...profile.bindings, ...Object.fromEntries(changed) } } : profile;
}
