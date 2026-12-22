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
  | 'app' | 'keys' | 'macro' | 'folder' | 'web' | 'script' | 'play' | 'next' | 'mute' | 'record' | 'scene' | 'profile' | 'page' | 'keyFolder' | 'gauge' | 'clock' | 'timer' | 'stopwatch'
  | 'volume' | 'appVolume' | 'microphone' | 'brightness' | 'scroll' | 'zoom' | 'timeline';

export interface Action {
  type: ActionType;
  param?: string;
}

export type Bindings = Partial<Record<Gesture, Action>>;

export interface KeyLook {
  label?: string;
  color?: string;
  /** Data URL of a small square JPEG. */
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
