import type { Face } from './ScreenFace.tsx';
import { t } from './i18n.ts';
import { controlName } from './model.ts';
import { turnOf } from './orientation.ts';
import type { HardwareEventPayload, ModuleId, Profile } from './types.ts';

/** One thing to do with one element. */
export interface Trial { control: string; what: 'press' | 'left' | 'right' | 'up' | 'down' | 'low' | 'high' }
export const trialId = ({ control, what }: Trial) => `${control}/${what}`;

/** The ends of a fader. The very end is not needed, because an old fader may stop just before it. */
const [LOW, HIGH] = [3, 97];

const of = (prefix: string, count: number, ...what: Trial['what'][]): Trial[] => Array.from({ length: count }, (_, index) => what.map((item) => ({ control: `${prefix}-${index + 1}`, what: item }))).flat();
const TRIALS: Record<ModuleId, Trial[]> = {
  keys: of('button', 15, 'press'), dial: (['left', 'right', 'press'] as const).map((what) => ({ control: 'dial', what })),
  knobs: of('knob', 3, 'left', 'right', 'press'), faders: of('fader', 5, 'high', 'low'), roller: of('roller', 2, 'up', 'down'),
};
export const trialsOf = (modules: ModuleId[]): Trial[] => modules.flatMap((id) => TRIALS[id]);

export function instruction({ control, what }: Trial): string {
  const name = controlName(control);
  switch (what) {
    case 'press': return t('Naciśnij: {0}', name);
    case 'left': return t('Obróć w lewo: {0}', name);
    case 'right': return t('Obróć w prawo: {0}', name);
    case 'up': return t('Obróć w górę: {0}', name);
    case 'down': return t('Obróć w dół: {0}', name);
    case 'low': return t('Przesuń na sam dół: {0}', name);
    case 'high': return t('Przesuń na samą górę: {0}', name);
  }
}

/** The controls that gave no answer: only the name when nothing of it works, else what does not. */
export function silentNames(silent: Trial[], all: Trial[]): string[] {
  return [...new Set(silent.map(({ control }) => control))].flatMap((control) => {
    const own = silent.filter((trial) => trial.control === control);
    return own.length === all.filter((trial) => trial.control === control).length ? [controlName(control)] : own.map(instruction);
  });
}

/** What the event proves to work. */
export function answered({ controlType, controlIndex, eventType, direction, value }: HardwareEventPayload): Trial | undefined {
  const control = controlType.startsWith('dial') ? 'dial' : `${controlType === 'knobButton' ? 'knob' : controlType}-${controlIndex}`;
  if (eventType === 'buttonPressed' || eventType === 'dialButtonPressed') return { control, what: 'press' };
  if (eventType === 'faderValueChanged' || eventType === 'faderPosition') return value === null ? undefined : value <= LOW ? { control, what: 'low' } : value >= HIGH ? { control, what: 'high' } : undefined;
  if (eventType === 'rollerRotated') return direction === 'up' || direction === 'down' ? { control, what: direction } : undefined;
  if (eventType === 'knobRotated' || eventType === 'dialRotated') return direction === 'clockwise' ? { control, what: 'right' } : direction === 'counterClockwise' ? { control, what: 'left' } : undefined;
  return undefined;
}

/** The screens during the test: each key has its number, so a broken screen is seen as well. */
export function testFaces(profile: Profile, current: string | undefined, done: ReadonlySet<string>): Record<string, Face> {
  const face = (control: string): Face => {
    const dial = control === 'dial';
    const answers = done.has(control);
    return {
      screen: dial ? 'dial' : 'key', turn: turnOf(profile, dial ? 'dial' : 'keys'), color: '#ffffff', textColor: '#ffffff', fill: control === current ? '#6a3fd8' : answers ? '#14532d' : '#24212e',
      sign: { text: dial ? 'Dial' : control.split('-')[1] },
    };
  };
  return Object.fromEntries(['dial', ...Array.from({ length: 15 }, (_, index) => `button-${index + 1}`)].map((control) => [control, face(control)]));
}
