import { EFFECT, LIGHT_IDS } from './light.ts';
import type { Light, Profile } from './types.ts';

/** Percent of what the profile sets. Changed by actions, so it stays the same after a change of the profile. */
export interface ModuleLevels { screens: number; lights: number; lightsOn: boolean }
export const FULL_LEVELS: ModuleLevels = { screens: 100, lights: 100, lightsOn: true };
/** The modules do not show their screens any darker. */
const LOWEST_SCREEN = 5;
export const DEFAULT_SCREEN = 80;

/** Percent points to add, or a level. */
export interface LevelChange { screens: boolean; lights: boolean; by: number | null; to: number | null }

export function changeLevels(levels: ModuleLevels, { screens, lights, by, to }: LevelChange): ModuleLevels {
  const next = (level: number, lowest: number) => Math.min(100, Math.max(lowest, to ?? level + (by ?? 0)));
  return { ...levels, ...(screens ? { screens: next(levels.screens, LOWEST_SCREEN) } : {}), ...(lights ? { lights: next(levels.lights, 0) } : {}) };
}

/** Undefined when the profile leaves the screen as it is. */
export const screenLevel = (percent: number | undefined, { screens }: ModuleLevels): number | undefined =>
  percent === undefined && screens === 100 ? undefined : Math.max(LOWEST_SCREEN, Math.round((percent ?? DEFAULT_SCREEN) * screens / 100));

/** Effects for every element, in the order in which an action goes through them. */
export const COMMON_EFFECTS: [number, string][] = [
  [EFFECT.solid, 'Stały kolor'], [EFFECT.gradient, 'Gradient'], [EFFECT.rainbow, 'Tęcza'], [EFFECT.breathing, 'Oddychanie'], [EFFECT.strobe, 'Miganie'],
  [EFFECT.cycle, 'Zmiana kolorów'], [EFFECT.random, 'Losowe kolory'], [EFFECT.shimmer, 'Woda'], [EFFECT.music, 'W rytm muzyki'],
];
export const LIGHT_COLORS: [string, string][] = [
  ['#8c40ff', 'Fioletowy'], ['#2060ff', 'Niebieski'], ['#00d0ff', 'Błękitny'], ['#00ff00', 'Zielony'], ['#ffb000', 'Żółty'], ['#ff0000', 'Czerwony'], ['#ff40a0', 'Różowy'], ['#ffffff', 'Biały'],
];
/** For a light that has not been set yet, also after a warning. */
export const DEFAULT_LIGHT: Light = { effect: EFFECT.solid, color: '#8c40ff', color2: '#ff40a0', reverse: false, brightness: 80, speed: 50 };

export const LIGHT_SWITCH = 'Włącz lub wyłącz';
const [NEXT_EFFECT, NEXT_COLOR] = ['Następny efekt', 'Następny kolor'];
export const LIGHT_CHANGES = [LIGHT_SWITCH, NEXT_EFFECT, NEXT_COLOR, ...COMMON_EFFECTS.map(([, name]) => name)];

const after = <T>(list: T[], found: (item: T) => boolean) => list[(list.findIndex(found) + 1) % list.length];

/** All lights of a profile after an action. Each keeps its other settings. */
export function changeLights(lights: Profile['lights'], change: string): Profile['lights'] {
  const first = lights[LIGHT_IDS.find((id) => lights[id]) ?? ''];
  const effect = change === NEXT_EFFECT ? after(COMMON_EFFECTS, ([id]) => id === first?.effect) : COMMON_EFFECTS.find(([, name]) => name === change);
  const part: Partial<Light> | undefined = change === NEXT_COLOR ? { color: after(LIGHT_COLORS, ([hex]) => hex === first?.color)[0] } : effect && { effect: effect[0] };
  if (!part) return lights;
  return Object.fromEntries(LIGHT_IDS.map((id) => [id, { ...DEFAULT_LIGHT, ...first, ...lights[id], ...part }]));
}

/** What the light of the base warns about, the most urgent first. */
export const WARNINGS = {
  timer: { name: 'Skończył się minutnik', detail: 'Baza miga na żółto, aż zatrzymasz minutnik.', light: { ...DEFAULT_LIGHT, effect: EFFECT.strobe, color: '#ffb000', brightness: 100, speed: 60 } },
  claudeAsks: { name: 'Claude o coś pyta', detail: 'Baza miga na pomarańczowo, najdłużej przez minutę.', light: { ...DEFAULT_LIGHT, effect: EFFECT.strobe, color: '#ff5a00', brightness: 100, speed: 40 } },
  claudeDone: { name: 'Claude skończył', detail: 'Baza świeci na niebiesko przez 20 sekund.', light: { ...DEFAULT_LIGHT, color: '#0066ff', brightness: 100 } },
  losing: { name: 'OBS gubi klatki', detail: 'Baza miga na czerwono, gdy nagranie lub stream traci klatki.', light: { ...DEFAULT_LIGHT, effect: EFFECT.strobe, color: '#ff0000', brightness: 100, speed: 60 } },
  recording: { name: 'OBS nagrywa lub nadaje', detail: 'Baza świeci na czerwono.', light: { ...DEFAULT_LIGHT, color: '#ff0000' } },
  microphone: { name: 'Mikrofon jest wyciszony', detail: 'Baza świeci na pomarańczowo.', light: { ...DEFAULT_LIGHT, color: '#ff6a00' } },
  call: { name: 'Trwa rozmowa', detail: 'Baza świeci na zielono, gdy program do rozmów używa mikrofonu.', light: { ...DEFAULT_LIGHT, color: '#00ff00' } },
} satisfies Record<string, { name: string; detail: string; light: Light }>;
export type Warning = keyof typeof WARNINGS;
export const WARNING_IDS = Object.keys(WARNINGS) as Warning[];

/** What the modules show now. `dark` means that nobody is there. */
export function lightsNow(lights: Profile['lights'], levels: ModuleLevels, warning?: Warning, dark = false): Profile['lights'] {
  const off = dark || !levels.lightsOn;
  const own = !off && levels.lights === 100 ? lights
    : Object.fromEntries(Object.entries(lights).map(([id, light]) => [id, off ? { ...light, effect: EFFECT.off } : { ...light, brightness: Math.round(light.brightness * levels.lights / 100) }]));
  return warning && !dark ? { ...own, base: WARNINGS[warning].light } : own;
}

/** A light that was on before and that the open page does not set gets the usual one, as dark as all the others. */
export const lightsAfter = (before: Iterable<string>, now: Profile['lights'], { levels, dark }: { levels: ModuleLevels; dark: boolean }): Profile['lights'] =>
  ({ ...lightsNow(Object.fromEntries([...before].map((id) => [id, DEFAULT_LIGHT])), levels, undefined, dark), ...now });
