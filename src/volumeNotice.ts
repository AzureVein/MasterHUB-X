import { actionName, paramText, type NameLookup } from './model.ts';
import { turnOf } from './orientation.ts';
import type { Face } from './ScreenFace.tsx';
import type { Action, HardwareEventPayload, Profile } from './types.ts';

/** How long the name stays after the last movement. */
export const NOTICE_TIME = 1000;
/** A fader that rests between two steps reports both of them by turns, so one step is not a movement yet. */
const FADER_NOISE = 1;

const controlsVolume = (action?: Action) => action?.type === 'volume' || action?.type === 'appVolume' || action?.type === 'otherVolume' || action?.type === 'microphone' || action?.type === 'obsVolume' || action?.type === 'haLevel';

/** Decides from the hardware events which control is being moved. */
export class MovementWatch {
  /** Fader positions before the movement. */
  private rests = new Map<string, number>();
  private moving: string | null = null;

  /** The moved control, null when the dial takes its screen back, or undefined when nothing changes. */
  next({ controlType, controlIndex, eventType, value, previous }: HardwareEventPayload): string | null | undefined {
    if (controlType === 'dialRotation' || controlType === 'dialButton') { this.stop(); return null; }
    const control = `${controlType}-${controlIndex}`;
    if (eventType === 'knobRotated') return this.moving = control;
    if (eventType !== 'faderValueChanged' || value === null) return undefined;
    // The first report has the positions of all faders, also of those that nobody touched.
    if (!this.rests.has(control)) this.rests.set(control, previous ?? value);
    if (this.moving !== control && Math.abs(value - this.rests.get(control)!) <= FADER_NOISE) return undefined;
    return this.moving = control;
  }

  stop() {
    this.moving = null;
    this.rests.clear();
  }
}

/** What the dial shows while a fader or a knob changes a volume. Without a level only the name is known. */
export function volumeFace(profile: Profile, control: string, names: NameLookup, level?: number): Face | undefined {
  const action = profile.bindings[control]?.turn;
  if (!action || !controlsVolume(action)) return undefined;
  return levelFace(action, paramText(action, names) ?? actionName(action.type), turnOf(profile, 'dial'), level);
}

export function levelFace(action: Action, name: string, turn: number, level?: number): Face {
  const face: Face = { screen: 'dial', turn, color: '#ffffff', textColor: '#ffffff', textSize: 130 };
  return level === undefined ? { ...face, action, title: name } : { ...face, widget: { label: name, value: String(level), unit: '%', fraction: level / 100 } };
}
