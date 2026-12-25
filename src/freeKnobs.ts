import { EFFECT } from './light.ts';
import { DEFAULT_LIGHT } from './moduleLights.ts';
import type { Profile } from './types.ts';

/** Paths of the programs by the free knobs that have taken them. */
export type CaughtPrograms = Record<string, string>;

/** The page with the programs on their knobs. The light of such a knob shows the volume. */
export function withCaught(view: Profile, caught: CaughtPrograms): Profile {
  const knobs = Object.entries(caught).filter(([knob]) => !view.bindings[knob]?.turn);
  if (!knobs.length) return view;
  const bindings = Object.fromEntries(knobs.map(([knob, param]) => [knob, { ...view.bindings[knob], turn: { type: 'appVolume' as const, param } }]));
  const lights = Object.fromEntries(knobs.map(([knob]) => [knob, { ...DEFAULT_LIGHT, ...view.lights[knob], effect: EFFECT.level }]));
  return { ...view, bindings: { ...view.bindings, ...bindings }, lights: { ...view.lights, ...lights } };
}
