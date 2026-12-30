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
  /** The same for this module every time it is connected. */
  unit?: string | null;
  /** `unit` of the base under it. */
  hub?: string | null;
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
export type Gesture = 'press' | 'double' | 'hold' | 'turn' | TurnSlot | MenuSlot;
/** The other things that one knob turns. */
export type TurnSlot = 'turn-2' | 'turn-3' | 'turn-4';
/** One of several functions on the dial, in the order of the numbers. */
export type MenuSlot = `menu-${number}`;

export type ActionType =
  | 'app' | 'game' | 'keys' | 'text' | 'copyText' | 'scriptValue' | 'gauges' | 'stopSounds' | 'autoProfiles' | 'nightMode' | 'keepPlace' | 'nextTurn' | 'otherSide' | 'clipSave' | 'pageTurn' | 'turnInput' | 'macro' | 'folder' | 'web' | 'http' | 'script' | 'play' | 'song' | 'stop' | 'previous' | 'next' | 'shuffle' | 'repeat' | 'mute' | 'muteProgram' | 'soundDevice' | 'sound' | 'record' | 'recordPause' | 'stream' | 'virtualCamera' | 'replayBuffer' | 'replaySave' | 'scene' | 'sourceVisibility' | 'obsMute' | 'profile' | 'page' | 'keyFolder' | 'screen' | 'timer' | 'pomodoro' | 'weather' | 'calendar' | 'webValue' | 'stopwatch'
  | 'undo' | 'redo' | 'copy' | 'cut' | 'paste' | 'zoomIn' | 'zoomOut' | 'scrollUp' | 'scrollDown' | 'desktop' | 'screenshot' | 'lock' | 'sleep' | 'monitorInput' | 'moduleLight' | 'away' | 'shutdown' | 'placeWindow' | 'windowSet' | 'windows' | 'windowView' | 'peekWindow' | 'screenPart' | 'clips' | 'crank' | 'tabs' | 'tabTurn'
  | 'obsStudio' | 'obsPreview' | 'obsTransition' | 'obsScenes' | 'obsFilter' | 'obsCollection' | 'obsProfile' | 'obsMedia' | 'obsScreenshot' | 'obsSplit' | 'obsChapter' | 'obsRefresh' | 'obsHotkey' | 'obsText' | 'obsProjector' | 'obsStats'
  | 'haSwitch' | 'haRun' | 'haShow' | 'haService' | 'haLevel' | 'spotifyLike' | 'spotifyAdd' | 'spotifyRemove' | 'spotifyPlay' | 'spotifyQueue' | 'spotifyDevice' | 'spotifyVolume' | 'spotifyPick' | 'spotifyBrowse' | 'claudeSession' | 'claudeAnswer' | 'claudeBrowse' | 'claudePrompt' | 'claudePick' | 'claudeStop' | 'claudeNew' | 'claudeLimit' | 'assistant' | 'assistantPick' | 'whatsappChat' | 'whatsappKeys' | 'whatsappUnread'
  | 'camera' | 'cameraSet' | 'twitchViewers' | 'twitchChat' | 'twitchClear' | 'twitchMode' | 'twitchAd' | 'twitchMarker' | 'twitchClip' | 'twitchTitle'
  | 'streamlabsRecord' | 'streamlabsStream' | 'streamlabsReplay' | 'streamlabsReplaySave' | 'streamlabsStudio' | 'streamlabsTransition' | 'streamlabsScene' | 'streamlabsSource' | 'streamlabsMute' | 'streamlabsVolume'
  | 'volume' | 'appVolume' | 'otherVolume' | 'microphone' | 'brightness' | 'monitorVolume' | 'moduleBrightness' | 'obsVolume' | 'scroll' | 'zoom' | 'timeline' | 'seek' | 'turnTrack' | 'turnUndo' | 'turnDesktop' | 'turnKeys';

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
  /** Only for a page and a folder of keys: a program that starts with it, as a command. */
  start?: string;
  /** Goes to the window of a program that already runs, or to the tab of a page that is open, instead of starting it again. */
  running?: true;
  /** Only for a program on a key: the key tells whether it runs. */
  shows?: true;
  /** Only for shortcuts: keys go as from a physical keyboard, for games. */
  game?: true;
  /** Only for a shortcut on a key: the keys stay down for as long as it is held. */
  held?: true;
  /** Percent for one step of a knob, when the usual one does not fit. */
  step?: number;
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
  /** Every key goes as from a physical keyboard, for games. */
  game?: true;
}

/** What a rule waits for. The unit of a limit is in `LIMITS` in src/rules.ts. */
export type RuleWhen =
  | { type: 'program'; /** A file name in lower case. */ program: string; state: 'front' | 'notFront' | 'started' | 'closed' }
  | { type: 'time'; /** From midnight. */ minute: number; /** Monday is 1. */ days: number[] }
  | { type: 'reading'; metric: Metric; above: boolean; limit: number; /** How long it has to last. */ seconds: number }
  | { type: 'obs'; event: 'connected' | 'disconnected' | 'recordStarted' | 'recordPaused' | 'recordStopped' | 'streamStarted' | 'streamStopped' | 'cameraStarted' | 'cameraStopped' | 'scene' | 'losing'; scene?: string };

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
  | { type: 'clock'; style?: string; /** Another place, for example `America/New_York`. */ zone?: string; /** One more place under the first one. */ zone2?: string }
  /** The timer or the stopwatch assigned to this control. */
  | { type: 'timer' }
  /** The song that plays now, with its cover. It may take several keys: this one is the first, at the top on the left. */
  | { type: 'song'; cols?: number; rows?: number };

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

/** What the song on the dial consists of. */
export type SongDetail = 'title' | 'artist' | 'time' | 'bar' | 'like';

/** What a screen looks like. Keyed by control, or by a function of the dial: `dial:menu-1`. */
export interface KeyLook {
  show?: Show;
  label?: string;
  place?: TextPlace;
  /** Middle of the caption in pixels of the screen, from the top. It replaces `place`. */
  textY?: number;
  /** Where the picture lies, when it is not simply cut to the screen. */
  placing?: Placing;
  /** Percent of a picture that is seen under a song, an icon or a gauge. */
  seen?: number;
  /** Only for the dial: parts of the song that are left out, and how strong the other ones are in percent. */
  song?: { hide?: SongDetail[]; info?: number };
  /** Only for the dial that shows the song: the picture while nothing plays. */
  idle?: Pick<KeyLook, 'image' | 'animation' | 'placing' | 'smooth'>;
  /** Id of the file with the moving version of `image`. */
  animation?: string;
  /** Background, and the other end of its gradient. `none` hides the one of the theme. */
  fill?: string;
  fill2?: string;
  /** Direction of the gradient in degrees, clockwise from the bottom to the top. */
  angle?: number;
  /** The background and the picture of a key have round corners, like the frame. */
  round?: boolean;
  /** Frames that the animation lacks are mixed from its neighboring ones. */
  smooth?: boolean;
  /** Color of the frame. `none` hides the one of the theme. */
  frame?: string;
  /** Icons with filled shapes and colors of their kind. */
  filled?: boolean;
  /** What is different while the function is on. */
  on?: OtherLook;
  /** What is different while something is true. The first one wins, also over `on`. */
  when?: { if: LookCondition; look: OtherLook }[];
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

export type OtherLook = Omit<KeyLook, 'on' | 'when'>;
export type LookCondition =
  /** A file name in lower case. */
  | { type: 'running' | 'front'; program: string }
  | { type: 'reading'; metric: Metric; above: boolean; /** In the shown unit, see `LIMITS`. */ limit: number }
  /** Minutes from midnight. */
  | { type: 'time'; from: number; to: number }
  /** A device of Home Assistant. `limit` is only for numbers. */
  | { type: 'home'; entity: string; name?: string; is: 'on' | 'off' | 'above' | 'below'; limit: number }
  | { type: 'microphone' | 'call' | 'playing' | 'recording' | 'streaming' | 'losing' };

/** The background of all keys or of the dial. */
export interface Backdrop {
  kind: 'none' | 'color' | 'gradient' | 'image' | 'scene';
  color: string;
  /** The other end of the gradient, and its direction in degrees. */
  color2: string;
  angle: number;
  /** Percent of black over the picture, so that icons stay readable. */
  shade: number;
  image?: string;
  placing?: Placing;
  /** Id of the file with the moving version of `image`. */
  animation?: string;
  smooth?: boolean;
  /** A picture that the program draws all the time. */
  scene?: Scene;
}

export type SceneId =
  | 'garage' | 'metro' | 'station' | 'clock' | 'hearth' | 'hole' | 'sakura' | 'koi' | 'lamp' | 'tokyo' | 'north' | 'ice' | 'summer' | 'storm' | 'reef' | 'grove' | 'dunes' | 'frost'
  | 'spectrum' | 'time' | 'graph'
  | 'drive' | 'warp' | 'plasma' | 'digits' | 'waves' | 'sparks' | 'circuit' | 'deep' | 'aurora' | 'snow' | 'lava' | 'pond';
export interface Scene {
  id: SceneId;
  color: string;
  color2: string;
  /** Percent. */
  speed: number;
  /** How much there is of what moves, in percent. */
  amount: number;
  /** A press of a key makes waves. */
  reacts: boolean;
  /** It moves with the music. */
  music: boolean;
}

export type ThemePart = 'background' | 'keys' | 'dial' | 'lights';
/** What every key has while it does not have anything of its own. */
export type KeyStyle = Pick<KeyLook, 'color' | 'textColor' | 'filled' | 'font' | 'textSize' | 'mainSize' | 'frame' | 'round'>;

/** The look of all screens and lights. Shared by all profiles. */
export interface Theme {
  id: string;
  name: string;
  /** A part that is off comes from the general theme of the profile. */
  parts: Record<ThemePart, boolean>;
  background: Backdrop;
  keys: KeyStyle;
  /** With `same` the dial looks like the keys. */
  dial: { same: boolean; color?: string; background: Backdrop };
  /** Keyed by `base` or control id. A missing element keeps the light it has. */
  lights: Record<string, Light>;
}

/** The parts of the themes that lie under the looks of the open page. */
export type Skin = Pick<Theme, 'background' | 'keys' | 'dial'>;

/** One picture over all keys, in data from before 0.30. */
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

/** Another set of the 15 keys. */
export interface KeyPage {
  id: string;
  name: string;
  /** Page above, only for folders. A folder exists as long as something opens it. */
  parent?: string;
  bindings: Record<string, Bindings>;
  looks: Record<string, KeyLook>;
  /** Without it a folder looks like the page above, and a page like the whole profile. */
  theme?: string;
  /** Only in data from before 0.30. */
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
  turns?: Record<string, number>;
  /** Number of rows, or the places where the modules stand on the base. */
  rows: 1 | 2 | 'base';
  moduleOrder: ModuleId[];
  moduleGap: number;
  /** Keyed by control id: `dial`, `knob-1`, `button-1`, `fader-1`. */
  bindings: Record<string, Bindings>;
  looks: Record<string, KeyLook>;
  /** The theme of all pages without one of their own. */
  theme: string;
  /** The theme of the first page. */
  homeTheme?: string;
  /** Worked out from the themes for the open page and never stored. */
  skin?: Skin;
  /** Only in data from before 0.30. */
  wallpaper?: Wallpaper;
  pages: KeyPage[];
  /** What activates the profile: file names of programs in lower case, or `title:` with a part of the title of a window. Each belongs to one profile. */
  programs: string[];
  /** The page of the keys that each of them opens, for some of `programs`. */
  programPages: Record<string, string>;
  /** The dial has a list of functions instead of one for turning and one for pressing. */
  dialMenu: boolean;
  /** The same for the next dials of one base, by their names. */
  dialMenus?: string[];
  /** The lights of the theme, worked out for the open page. Stored only by versions before 0.30. */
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

/** Changes the active profile. `message` offers undo; changes with the same `group` are undone together. */
export type EditProfile = (change: (profile: Profile) => Profile, options: { message?: string; group?: string; /** Waits until the user keeps it or takes it back. */ trial?: boolean; /** All macros, when they change as well. */ macros?: Macro[] }) => void;
