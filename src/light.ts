import type { Light } from './types.ts';

/** Every separately lit element and its place in the module, from 0 (left) to 1 (right). */
export const LIGHTS: Record<string, number> = {
  base: 0.5, 'knob-1': 0.5, 'knob-2': 0, 'knob-3': 1, 'fader-1': 0, 'fader-2': 0.25, 'fader-3': 0.5, 'fader-4': 0.75, 'fader-5': 1,
};
export const LIGHT_IDS = Object.keys(LIGHTS);

export const EFFECT = { off: 0, solid: 1, breathing: 2, strobe: 3, cycle: 5, random: 6, shimmer: 8, rainbow: 9, gradient: 10, position: 11, level: 12, music: 13 } as const;

/** Seconds of one full cycle at the lowest and the highest speed. Strobe stays below three flashes a second. */
const PERIODS: Record<number, [slow: number, fast: number]> = {
  [EFFECT.gradient]: [60, 3], [EFFECT.rainbow]: [60, 3], [EFFECT.cycle]: [60, 3],
  [EFFECT.breathing]: [10, 1.2], [EFFECT.strobe]: [2, 0.35], [EFFECT.random]: [6, 0.5],
};
export const hasSpeed = (effect: number) => effect in PERIODS;
export const isDirected = (effect: number) => effect === EFFECT.gradient || effect === EFFECT.rainbow;
export const usesColor = (effect: number) => ([EFFECT.solid, EFFECT.breathing, EFFECT.strobe, EFFECT.gradient, EFFECT.position, EFFECT.level, EFFECT.music] as number[]).includes(effect);

/** Effects that need something only some controls have. */
const ONLY_FOR: Record<number, string> = { [EFFECT.position]: 'fader', [EFFECT.level]: 'knob' };
/** `target` is an element such as `knob-1`, or a group such as `knob`. */
export const fits = (effect: number, target: string) => !(effect in ONLY_FOR) || target.split('-')[0] === ONLY_FOR[effect];

export type Rgb = [number, number, number];
export const toRgb = (hex: string): Rgb => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb;

const fraction = (value: number) => value - Math.floor(value);
const wave = (turns: number) => (1 - Math.cos(2 * Math.PI * turns)) / 2;

function hue(turns: number): Rgb {
  return [0, 2 / 3, 1 / 3].map((shift) => Math.round(255 * Math.min(1, Math.max(0, Math.abs(fraction(turns + shift) * 6 - 3) - 1)))) as Rgb;
}

/** The module lights the three LEDs of a fader, from the bottom, when the cap reaches these positions. */
export const FADER_LEDS = [0.25, 0.5, 0.75];
/** From one color to the other. A plain mix of two strong colors would be dark in the middle. */
function brightMix(from: Rgb, to: Rgb, part: number): Rgb {
  const mix = (start: number, end: number) => start + (end - start) * part;
  const mixed = from.map((start, index) => mix(start, to[index]));
  const scale = mix(Math.max(...from), Math.max(...to)) / Math.max(1, ...mixed);
  return mixed.map((value) => Math.round(value * scale)) as Rgb;
}

/** Faders report nothing until one of them moves. This is the middle of the visible range. */
const UNKNOWN_POSITION = 0.625;
/** Seconds of one color cycle of the firmware effect, estimated from a video. */
const SHIMMER_PERIOD = 10;

/**
 * Color of an element at a moment. `position` is the place of the fader cap, the volume of a knob or the pulse of the music, from 0 to 1. `color_at` in crates/hardware-transport-windows/src/lights.rs does the same
 * for the real modules, and tests/light-colors.json checks both.
 */
export function colorAt(light: Light, x: number, seconds: number, position?: number): Rgb {
  const [slow, fast] = PERIODS[light.effect] ?? [1, 1];
  const turns = seconds / (slow * (fast / slow) ** (light.speed / 100));
  const moved = light.reverse ? turns : -turns;
  const color = toRgb(light.color);
  switch (light.effect) {
    case EFFECT.off: return [0, 0, 0];
    case EFFECT.breathing: return color.map((part) => Math.round(part * wave(turns))) as Rgb;
    case EFFECT.strobe: return fraction(turns) < 0.5 ? color : [0, 0, 0];
    case EFFECT.cycle: return hue(turns);
    case EFFECT.shimmer: return hue(seconds / SHIMMER_PERIOD);
    case EFFECT.random: return hue(Math.floor(turns) * 0.618 + x * 1.7);
    case EFFECT.rainbow: return hue(x * 0.8 + moved);
    case EFFECT.gradient: {
      const part = wave(x / 2 + moved);
      return color.map((from, index) => Math.round(from + (toRgb(light.color2)[index] - from) * part)) as Rgb;
    }
    case EFFECT.position: return brightMix(color, toRgb(light.color2), Math.max(0, ((position ?? UNKNOWN_POSITION) - FADER_LEDS[0]) / (1 - FADER_LEDS[0])));
    // Dark when the knob controls no volume or its program is closed.
    case EFFECT.level: return position == null ? [0, 0, 0] : brightMix(color, toRgb(light.color2), position);
    // The light never goes out between the beats.
    case EFFECT.music: { const pulse = position ?? 0; return brightMix(color, toRgb(light.color2), pulse).map((part) => Math.round(part * (0.12 + 0.88 * pulse))) as Rgb; }
    default: return color;
  }
}
