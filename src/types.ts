import type { GaugeFormat, Metric } from './widgets.ts';

export type ModuleId = 'dial' | 'knobs' | 'keys' | 'faders' | 'roller';
/** Which side the base stands on. `portrait` is the left one, `auto` asks the base. */
export type Orientation = 'landscape' | 'portrait' | 'portraitRight' | 'flipped' | 'auto';
export type PageId = 'studio' | 'look' | 'automation' | 'integrations' | 'settings';

export type DeviceState = 'offline' | 'initializing' | 'ready' | 'error';

export interface DeviceStatus {
  id: string;
  label: string;
  productId: number | null;
  connected: boolean;
  supported: boolean;
  state?: DeviceState;
  detail: string;
  /** Known only for a module on the base. */
  place?: ModulePlace | null;
}

/** Cells of the base taken by a module, from 1. They may reach beyond the base. */
export interface ModulePlace {
  column: number;
  row: number;
  width: number;
  height: number;
  /** Clockwise, in degrees. */
  turn: number;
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
  | 'app' | 'keys' | 'text' | 'macro' | 'folder' | 'web' | 'http' | 'script' | 'play' | 'stop' | 'previous' | 'next' | 'mute' | 'muteProgram' | 'soundDevice' | 'sound' | 'record' | 'recordPause' | 'stream' | 'virtualCamera' | 'replayBuffer' | 'replaySave' | 'scene' | 'sourceVisibility' | 'obsMute' | 'profile' | 'page' | 'keyFolder' | 'screen' | 'timer' | 'stopwatch'
  | 'undo' | 'redo' | 'copy' | 'cut' | 'paste' | 'zoomIn' | 'zoomOut' | 'scrollUp' | 'scrollDown' | 'desktop' | 'screenshot' | 'lock' | 'sleep' | 'monitorInput' | 'moduleLight' | 'away'
  | 'volume' | 'appVolume' | 'otherVolume' | 'microphone' | 'brightness' | 'moduleBrightness' | 'obsVolume' | 'scroll' | 'zoom' | 'timeline' | 'turnTrack' | 'turnUndo' | 'turnDesktop' | 'turnKeys';

export interface Action {
  type: ActionType;
  param?: string;
  /** Name of the program that was chosen from the list. Shown instead of its file name. */
  name?: string;
  /** Icon of a function chosen by its name, from `setIcons.ts`. */
  icon?: string;
  /** Only for turning: quick turning does more, and the other way round. */
  fast?: true;
  reverse?: true;
  /** What every other press does instead. */
  second?: Action;
}

export type MouseButton = 'left' | 'right' | 'middle' | 'x1' | 'x2';
/** `after` is the time in milliseconds since the previous event. Without `up` the key or the button goes down. Clicks have no position: they happen where the pointer is. */
export type InputEvent = { after: number } & (
  | { key: number; scan: number; extended?: true; up?: true }
  | { button: MouseButton; up?: true }
  | { wheel: number; horizontal?: true });

/** A wait in milliseconds, an action, or recorded keys and clicks. `level` is the percent that a volume or the brightness is set to, `gap` in milliseconds replaces the recorded times. */
export type MacroStep = ({ wait: number } | { action: Action; level?: number } | { recording: InputEvent[]; gap: number | null }) & { /** The step is left out when this is not true. */ when?: Condition };

export type Fact = 'microphoneMuted' | 'microphoneOn' | 'recording' | 'notRecording' | 'streaming' | 'notStreaming' | 'running' | 'notRunning' | 'front' | 'notFront';
export interface Condition { type: Fact; /** A file name in lower case, for the facts about a program. */ program?: string }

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

/** What a rule waits for. The unit of a limit is in `LIMITS` in src/rules.ts. */
export type RuleWhen =
  | { type: 'program'; /** A file name in lower case. */ program: string; state: 'front' | 'notFront' | 'started' | 'closed' }
  | { type: 'time'; /** From midnight. */ minute: number; /** Monday is 1. */ days: number[] }
  | { type: 'reading'; metric: Metric; above: boolean; limit: number; /** How long it has to last. */ seconds: number }
  | { type: 'obs'; event: 'connected' | 'disconnected' | 'recordStarted' | 'recordPaused' | 'recordStopped' | 'streamStarted' | 'streamStopped' | 'cameraStarted' | 'cameraStopped' | 'scene'; scene?: string };

/** An action that starts by itself. Shared by all profiles. */
export interface Rule {
  id: string;
  enabled: boolean;
  when: RuleWhen;
  /** Missing until the user chooses it. */
  action?: Action;
  /** Percent for a volume or the brightness. */
  level?: number;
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
  | { type: 'timer' }
  /** The song that plays now, with its cover. */
  | { type: 'song' };

export type TextPlace = 'top' | 'middle' | 'bottom' | 'none';

/** How a picture lies on a screen. */
export interface Placing {
  /** Width of the picture divided by its height. Pictures from before 0.29.1 do not have it and are square. */
  ratio?: number;
  /** Without it the picture fills the screen and is cut. */
  fit?: 'contain' | 'stretch';
  /** Percent. */
  zoom?: number;
  /** Pixels of the screen from the middle. */
  x?: number;
  y?: number;
}

/** What a screen looks like. Keyed by control, or by a function of the dial: `dial:menu-1`. */
export interface KeyLook {
  show?: Show;
  label?: string;
  place?: TextPlace;
  /** Middle of the caption in pixels of the screen, from the top. It replaces `place`. */
  textY?: number;
  /** Where the picture lies, when it is not simply cut to the screen. */
  placing?: Placing;
  /** Id of the file with the moving version of `image`. */
  animation?: string;
  /** Background, and the other end of its gradient. */
  fill?: string;
  fill2?: string;
  /** The background and the picture of a key have round corners, like the frame. */
  round?: boolean;
  /** Frames that the animation lacks are mixed from its neighboring ones. */
  smooth?: boolean;
  /** Color of the frame. */
  frame?: string;
  /** Icons with filled shapes and colors of their kind. */
  filled?: boolean;
  /** What is different while the function is on. */
  on?: Omit<KeyLook, 'on'>;
  font?: string;
  /** Percent of the usual size of the caption, and of the icon or the value. */
  textSize?: number;
  mainSize?: number;
  /** Colors as `#rrggbb`: of the icon, of the text and of the value with its bar. */
  color?: string;
  textColor?: string;
  gaugeColor?: string;
  /** Data URL of a small JPEG, under everything else. */
  image?: string;
}

/** Another set of the 15 keys. */
/** One picture over all keys. */
export interface Wallpaper {
  image: string;
  /** Percent of black over it, so that icons stay readable. */
  shade: number;
  placing?: Placing;
  /** Name of the file with the animation, whose first frame is `image`. */
  animation?: string;
  /** Pages without a picture of their own have it as well. */
  everywhere?: boolean;
}

export interface KeyPage {
  id: string;
  name: string;
  /** Page above, only for folders. A folder exists as long as something opens it. */
  parent?: string;
  bindings: Record<string, Bindings>;
  looks: Record<string, KeyLook>;
  wallpaper?: Wallpaper;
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
  /** Clockwise turn of each module on the base, in degrees. Known only while the hardware is connected and never stored. */
  turns?: Partial<Record<ModuleId, number>>;
  /** Number of rows, or the places where the modules stand on the base. */
  rows: 1 | 2 | 'base';
  moduleOrder: ModuleId[];
  moduleGap: number;
  /** Keyed by control id: `dial`, `knob-1`, `button-1`, `fader-1`. */
  bindings: Record<string, Bindings>;
  looks: Record<string, KeyLook>;
  /** Behind the keys of the first page. */
  wallpaper?: Wallpaper;
  pages: KeyPage[];
  /** What activates the profile: file names of programs in lower case, or `title:` with a part of the title of a window. Each belongs to one profile. */
  programs: string[];
  /** The page of the keys that each of them opens, for some of `programs`. */
  programPages: Record<string, string>;
  /** The dial has a list of functions instead of one for turning and one for pressing. */
  dialMenu: boolean;
  /** Keyed by `base` or control id. A missing element keeps the light it has. */
  lights: Record<string, Light>;
  /** Screen brightness in percent. */
  screens: Partial<Record<ScreenDevice, number>>;
  /** Heading in the list of profiles. */
  group?: string;
  /** Opens at the start and when the program with its own profile is left. At most one profile has it. */
  isDefault?: true;
  createdAt: number;
}

export interface LiveControlState {
  /** Percent: the position of a fader, or the volume that a knob controls. */
  value?: number;
  pressed?: boolean;
  /** Net rotation in steps, clockwise positive. */
  turn?: number;
}
