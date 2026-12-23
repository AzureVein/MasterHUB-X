import type { GaugeFormat, Metric } from './widgets.ts';

export type ModuleId = 'dial' | 'knobs' | 'keys' | 'faders' | 'roller';
export type Orientation = 'landscape' | 'portrait';
export type PageId = 'studio' | 'automation' | 'integrations' | 'settings';

export type DeviceState = 'offline' | 'initializing' | 'ready' | 'error';

export interface DeviceStatus {
  id: string;
  label: string;
  productId: number | null;
  connected: boolean;
  supported: boolean;
  state?: DeviceState;
  detail: string;
}

export interface HardwareEventPayload {
  deviceId: string;
  controlType: string;
  controlIndex: number | null;
  eventType: string;
  value: number | null;
  previous: number | null;
  direction: string | null;
  rawDirection: number | null;
  timestampMs: number;
}

/** What the user does with a control. `turn` also covers moving a fader. */
export type Gesture = 'press' | 'double' | 'hold' | 'turn' | MenuSlot;
/** One of several functions on the dial, in the order of the numbers. */
export type MenuSlot = `menu-${number}`;

export type ActionType =
  | 'app' | 'keys' | 'macro' | 'folder' | 'web' | 'script' | 'play' | 'next' | 'mute' | 'record' | 'scene' | 'profile' | 'page' | 'keyFolder' | 'screen' | 'timer' | 'stopwatch'
  | 'volume' | 'appVolume' | 'microphone' | 'brightness' | 'scroll' | 'zoom' | 'timeline';

export interface Action {
  type: ActionType;
  param?: string;
}

export type MouseButton = 'left' | 'right' | 'middle' | 'x1' | 'x2';
/** `after` is the time in milliseconds since the previous event. Without `up` the key or the button goes down. Clicks have no position: they happen where the pointer is. */
export type InputEvent = { after: number } & (
  | { key: number; scan: number; extended?: true; up?: true }
  | { button: MouseButton; up?: true }
  | { wheel: number; horizontal?: true });

/** A wait in milliseconds, an action, or recorded keys and clicks. `level` is the percent that a volume is set to, `gap` in milliseconds replaces the recorded times. */
export type MacroStep = { wait: number } | { action: Action; level?: number } | { recording: InputEvent[]; gap: number | null };

/** Several actions started one after another. Shared by all profiles. */
export interface Macro {
  id: string;
  name: string;
  steps: MacroStep[];
  /** What happens after a step that did not work. */
  onError: 'stop' | 'continue';
  /** What another press does while the macro runs. */
  repeat: 'ignore' | 'stop';
  /** How many times the steps run. Zero means until the macro is stopped. */
  times: number;
}

export type Bindings = Partial<Record<Gesture, Action>>;

/** An icon from the library. The shape is stored, so it does not depend on the version of the library. */
export interface IconShape { name: string; width: number; height: number; path: string }

/** What a screen shows instead of the icon of its action. */
export type Show =
  | { type: 'none' }
  | { type: 'icon' } & IconShape
  | { type: 'gauge'; metric: Metric; format?: GaugeFormat }
  | { type: 'clock'; style?: string }
  /** The timer or the stopwatch assigned to this control. */
  | { type: 'timer' };

export type TextPlace = 'top' | 'middle' | 'bottom' | 'none';

/** What a screen looks like. Keyed by control, or by a function of the dial: `dial:menu-1`. */
export interface KeyLook {
  show?: Show;
  label?: string;
  place?: TextPlace;
  font?: string;
  /** Percent of the usual size of the caption, and of the icon or the value. */
  textSize?: number;
  mainSize?: number;
  /** Colors as `#rrggbb`: of the icon, of the text and of the value with its bar. */
  color?: string;
  textColor?: string;
  gaugeColor?: string;
  /** Data URL of a small square JPEG, under everything else. */
  image?: string;
}

/** Another set of the 15 keys. */
export interface KeyPage {
  id: string;
  name: string;
  /** Page above, only for folders. A folder exists as long as something opens it. */
  parent?: string;
  bindings: Record<string, Bindings>;
  looks: Record<string, KeyLook>;
}

export type ScreenDevice = 'keys' | 'dial';

export interface Light {
  /** One of `EFFECT` in light.ts. */
  effect: number;
  /** `#rrggbb` */
  color: string;
  /** Right side of a gradient. */
  color2: string;
  /** Flow to the left. */
  reverse: boolean;
  brightness: number;
  speed: number;
}

export interface Profile {
  id: string;
  name: string;
  orientation: Orientation;
  rows: 1 | 2;
  moduleOrder: ModuleId[];
  moduleGap: number;
  /** Keyed by control id: `dial`, `knob-1`, `button-1`, `fader-1`. */
  bindings: Record<string, Bindings>;
  looks: Record<string, KeyLook>;
  pages: KeyPage[];
  /** The dial has a list of functions instead of one for turning and one for pressing. */
  dialMenu: boolean;
  /** Keyed by `base` or control id. A missing element keeps the light it has. */
  lights: Record<string, Light>;
  /** Screen brightness in percent. */
  screens: Partial<Record<ScreenDevice, number>>;
  createdAt: number;
}

export interface LiveControlState {
  /** Percent: the position of a fader, or the volume that a knob controls. */
  value?: number;
  pressed?: boolean;
  /** Net rotation in steps, clockwise positive. */
  turn?: number;
}
