import { ACTIONS, paramText, type NameLookup } from './model.ts';
import { t } from './i18n.ts';
import { CAMERA_PARTS, cameraText, type CameraLevel } from './camera.ts';
import type { MomentStyle } from './momentStyles.ts';
import { turnOf } from './orientation.ts';
import type { Face } from './ScreenFace.tsx';
import type { Action, HardwareEventPayload, Profile } from './types.ts';
import type { Widget } from './widgets.ts';

/** How long the name stays after the last movement. */
export const NOTICE_TIME = 1000;
/** A fader that rests between two steps reports both of them by turns, so one step is not a movement yet. */
const FADER_NOISE = 1;

const controlsVolume = (action?: Action) => action?.type === 'volume' || action?.type === 'appVolume' || action?.type === 'otherVolume' || action?.type === 'microphone' || action?.type === 'obsVolume' || action?.type === 'streamlabsVolume' || action?.type === 'haLevel' || action?.type === 'spotifyVolume';

const LEVEL_COLOR = '#a98bff';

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
export function volumeFace(profile: Profile, control: string, names: NameLookup, level?: number, style: MomentStyle = 'ring', place?: Widget): Face | undefined {
  const action = profile.bindings[control]?.turn;
  if (action?.type === 'seek') return place && widgetFace(action, place, turnOf(profile, 'dial'), style);
  if (!action || !controlsVolume(action)) return undefined;
  return levelFace(action, paramText(action, names) ?? t(ACTIONS[action.type].short ?? ACTIONS[action.type].name), turnOf(profile, 'dial'), level, style);
}

export function levelFace(action: Action, name: string, turn: number, level?: number, style: MomentStyle = 'ring'): Face {
  return level === undefined ? { ...PLAIN, turn, action, title: name } : widgetFace(action, { label: name, value: String(level), unit: '%', fraction: level / 100 }, turn, style);
}

const PLAIN = { screen: 'dial', color: '#ffffff', textColor: '#ffffff', textSize: 130 } as const;

/** In the look that was chosen for the notifications. The ring is the usual gauge. */
function widgetFace(action: Action, widget: Widget, turn: number, style: MomentStyle): Face {
  if (style === 'ring') return { ...PLAIN, turn, widget };
  const { label, value, unit = '', fraction = 0 } = widget;
  const { type, param } = action;
  return { screen: 'dial', turn, color: '#ffffff', moment: { kind: 'level', action: { type, ...(param ? { param } : {}) }, style, title: `${value}${unit === '%' ? '%' : ` ${unit}`}`, detail: label, ring: fraction, color: LEVEL_COLOR, count: 1, at: 0 } };
}

/** What the dial shows while the camera is being set. With a picture the look is always the one that leaves it clear. */
export function cameraFace(level: CameraLevel, style: MomentStyle, picture?: string): Face {
  const name = CAMERA_PARTS.find(([id]) => id === level.part)![1];
  const action = { type: 'camera' as const, param: name };
  if (!picture && style === 'ring' && cameraText(level).endsWith('%')) return levelFace(action, t(name), 0, level.percent, style);
  return {
    screen: 'dial', turn: 0, color: '#ffffff', ...(picture ? { image: picture } : {}),
    moment: { kind: 'level', action, style: picture ? 'cover' : style, title: cameraText(level), detail: t(name), ring: level.percent / 100, color: LEVEL_COLOR, count: 1, at: 0 },
  };
}
