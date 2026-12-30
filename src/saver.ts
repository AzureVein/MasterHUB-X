import { isDial } from './units.ts';
import type { Face } from './ScreenFace.tsx';
import { EFFECT, LIGHT_IDS } from './light.ts';
import { DEFAULT_LIGHT } from './moduleLights.ts';
import { locale } from './i18n.ts';
import { turnOf } from './orientation.ts';
import { isScene, newScene } from './scenes.ts';
import { NO_BACKDROP } from './themes.ts';
import type { Backdrop, Profile } from './types.ts';
import { placeOf, wallOf } from './wallpaper.ts';

/** What the modules show when nobody has used the computer for a while. */
export interface Saver {
  on: boolean;
  /** Minutes. */
  after: number;
  background: Backdrop;
  clock: boolean;
  date: boolean;
  /** Percent. */
  brightness: number;
  lights: 'scene' | 'same' | 'off';
  /** The first press does nothing more. */
  wakes: boolean;
  /** A call and the end of a timer bring the usual screens back. */
  call: boolean;
  /** It does not come over a game, a film or a recording. */
  busy: boolean;
}
export const SAVER_AFTER = [1, 3, 5, 8];
export const DEFAULT_SAVER: Saver = {
  on: false, after: 5, background: { ...NO_BACKDROP, kind: 'scene', shade: 0, scene: newScene('aurora') }, clock: true, date: true, brightness: 50, lights: 'scene', wakes: true, call: true, busy: true,
};

const KEYS = Array.from({ length: 15 }, (_, index) => index);

/** What each key says, by its number from 0. A module on its side has three columns, so the hours stand over the minutes. */
export function keyTexts({ clock, date }: Pick<Saver, 'clock' | 'date'>, now: Date, half: boolean, turn: number): Record<number, string> {
  const places = KEYS.map((key) => placeOf(key, turn));
  const line = (part: 'x' | 'y') => [...new Set(places.map((place) => place[part]))].sort((a, b) => a - b);
  const [columns, rows] = [line('x'), line('y')];
  const at = (column: number, row: number) => places.findIndex(({ x, y }) => x === columns[column] && y === rows[row]);
  const hours = half ? String(now.getHours() % 12 || 12) : String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const texts: Record<number, string> = {};
  if (!clock) return texts;
  const tall = columns.length === 3;
  if (tall) { texts[at(1, 1)] = hours; texts[at(1, 2)] = minutes; }
  else [...hours.padStart(2, ' '), ':', ...minutes].forEach((sign, column) => { if (sign !== ' ') texts[at(column, 1)] = sign; });
  if (date) [now.toLocaleDateString(locale(), { weekday: 'short' }), String(now.getDate()), now.toLocaleDateString(locale(), { month: 'short' })].forEach((text, index) => { texts[at(tall ? index : index + 1, tall ? 3 : 2)] = text; });
  return texts;
}

/** The scene is a clock itself. */
export const hasTime = ({ background }: Pick<Saver, 'background'>) => isScene(background) && background.scene.id === 'time';

/** All screens while the saver is on. `profile` tells how the modules are turned. */
export function saverFaces(set: Saver, profile: Profile, now: number, half: boolean): Record<string, Face> {
  const { background } = set;
  const saver = { ...set, clock: set.clock && !hasTime(set) };
  const [time, keysTurn] = [new Date(now), turnOf(profile, 'keys')];
  const texts = keyTexts(saver, time, half, keysTurn);
  const small = saver.date ? KEYS.filter((key) => texts[key] && !/^[\d:]+$/.test(texts[key])) : [];
  const day = small.length ? Object.entries(texts).find(([key]) => Number(key) > Math.min(...small) && Number(key) < Math.max(...small)) : undefined;
  const face = (control: string): Face => {
    const dial = isDial(control);
    const key = Number(control.split('-')[1]) - 1;
    const wall = background.kind === 'image' || isScene(background) ? wallOf(background, control, keysTurn) : undefined;
    const sign = dial ? undefined : texts[key];
    return {
      screen: dial ? 'dial' : 'key', turn: turnOf(profile, dial ? 'dial' : 'keys'), color: '#f1eff7', ...(wall ? { wall } : {}),
      ...(sign ? { sign: { text: sign, ...(small.includes(key) || String(key) === day?.[0] ? { small: true as const } : {}) } } : {}),
      ...(dial && saver.clock ? { hands: { hours: time.getHours() % 12, minutes: time.getMinutes(), ...(saver.date ? { date: time.toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' }) } : {}) } } : {}),
      ...(!wall && !sign && !(dial && saver.clock) ? { blank: true } : {}),
    };
  };
  return Object.fromEntries(['dial', ...KEYS.map((index) => `button-${index + 1}`)].map((control) => [control, face(control)]));
}

export function saverLights({ lights, background, brightness }: Saver, usual: Profile['lights']): Profile['lights'] {
  if (lights === 'off') return Object.fromEntries(Object.entries(usual).map(([id, light]) => [id, { ...light, effect: EFFECT.off }]));
  if (lights === 'same' || !isScene(background)) return usual;
  const { color, color2 } = background.scene;
  return Object.fromEntries(LIGHT_IDS.map((id) => [id, { ...DEFAULT_LIGHT, effect: EFFECT.gradient, color, color2, brightness, speed: 30 }]));
}
