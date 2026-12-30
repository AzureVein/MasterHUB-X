import { readHubs, type HubSetup } from './hubs.ts';
import { isDial, partOf } from './units.ts';
import { validPort } from './api.ts';
import { isProvider, type Provider } from './assistants.ts';
import { DataFiles, profileFile, type DataBridge } from './dataFiles.ts';
import { PAGE_MOTIONS, type PageMotion } from './pageMotion.ts';
import { ZOOM } from './placing.ts';
import { SONG_DETAILS, TILE_LIMIT, sizedShow } from './songTile.ts';
import { isOrientation } from './orientation.ts';
import { ACTIONS, DEFAULT_ORDER, canAlternate, canStart, gestureFor, gesturesOf, mapParts, pressesKeys, STEP_SIZES, usualStep } from './model.ts';
import { isMenuSlot, lookKey } from './dialMenu.ts';
import { INFO_MIN, SEEN, SIZE_RANGE } from './looks.ts';
import { GAUGE_FORMATS, isMetric, isZone } from './widgets.ts';
import { ROOT_PAGE, movedTarget } from './keyPages.ts';
import { MASTERHUB_FORMAT, convertMasterHub, type Leftover } from './masterhub.ts';
import { DEFAULT_NIGHT, type Night } from './night.ts';
import type { CloudService } from './lib.ts';
import type { Bundle, SharedSetup } from './shared.ts';
import { readHabits, type Habits } from './nextKey.ts';
import { WARNING_IDS, type ModuleLevels, type Warning } from './moduleLights.ts';
import { DEFAULT_MEDIA, LEAST_RANGE, PAGE_KINDS, type MediaChoice } from './mediaChoice.ts';
import { HELP_IDS, type Help } from './moments.ts';
import { MOMENT_STYLES, type MomentStyle } from './momentStyles.ts';
import { freeName } from './names.ts';
import { EFFECT, LIGHT_IDS, fits } from './light.ts';
import { FACTS, aboutProgram, macroUses, EVENT_GAP, STEP_ACTIONS, STEP_LIMIT, TIMES_RANGE, WAIT_RANGE, hasLevel, newMacro, readEvents } from './macros.ts';
import { RULE_LIMIT, readRules, sameRule } from './rules.ts';
import { LOOK_RULES, readCondition } from './whenLook.ts';
import { readProgramPages, readPrograms } from './programProfiles.ts';
import { DEFAULT_SAVER, SAVER_AFTER, type Saver } from './saver.ts';
import { SCENE_IDS, newScene } from './scenes.ts';
import { ALL_PARTS, BASIC, NO_BACKDROP, READY_THEMES, THEME_PARTS, THEME_SET, addedThemes, adoptLooks, mergeThemes, themesOf } from './themes.ts';
import type { Action, ActionType, Bindings, Fact, Backdrop, Gesture, KeyLook, KeyPage, KeyStyle, Placing, Light, Macro, MacroStep, ModuleId, Profile, Rule, Scene, Show, Theme } from './types.ts';
import { setLanguage, systemLanguage, t, type Language } from './i18n.ts';

const PROFILES_KEY = 'masterhubx.profiles.v2';
const MACROS_KEY = 'masterhubx.macros.v1';
const RULES_KEY = 'masterhubx.rules.v1';
const THEMES_KEY = 'masterhubx.themes.v1';
const ACTIVE_KEY = 'masterhubx.activeProfile.v1';
const LOCAL_KEY = 'masterhubx.computer.v1';
const NEXT_KEY = 'masterhubx.next.v1';
const SETTINGS_KEY = 'masterhubx.settings.v1';
// Written by 0.6 and older. Only read here, never changed, so going back to 0.6 stays possible.
/** Set once the data has moved from the storage of the window to files. The old copy stays there and is never read again. */
const MOVED_KEY = 'masterhubx.moved.v1';
const OLD_PROFILES_KEY = 'masterhubx.profiles.v1';
const OLD_LABELS_KEY = 'masterhubx.controlLabels.v1';

export const DEFAULT_GAP = 18;
export const GAP_RANGE = { min: 8, max: 44 };

export interface Settings {
  language: Language;
  autoConnect: boolean;
  /** Closing the window leaves the application next to the clock. */
  background: boolean;
  /** The user has already read what closing does. */
  backgroundExplained: boolean;
  /** The dial shows the name of the program whose fader or knob is moved. */
  volumeNotice: boolean;
  /** How the keys change to another page. */
  pageMotion: PageMotion;
  /** The volume window of Windows. */
  volumePopup: boolean;
  /** Websites are asked for their icons. */
  siteIcons: boolean;
  /** The application looks for new versions by itself. */
  checkUpdates: boolean;
  /** The Studio selects the control that is used on the modules. */
  followTouch: boolean;
  /** The screens turn with a module that is attached sideways. */
  followBase: boolean;
  /** Milliseconds. */
  holdTime: number;
  doubleTime: number;
  /** Percent that a fader at rest has to move before it counts. */
  faderThreshold: number;
  /** Holding a key with nothing on it puts there the page, the folder or the program in front. */
  keepPlace: boolean;
  /** Set by actions, on top of what the profile says. */
  modules: ModuleLevels;
  /** Lights the key that is usually pressed next. */
  nextKey: boolean;
  /** Darker modules in the evening. */
  night: Night;
  /** What the light of the base warns about. */
  warnings: Record<Warning, boolean>;
  /** What the modules do on their own. */
  help: Help;
  /** What the screens treat as a song. */
  media: MediaChoice;
  /** How the dial shows what has just happened. */
  momentStyle: MomentStyle;
  /** Programs choose the profile and the page. */
  autoProfiles: boolean;
  /** The modules go dark after so many minutes without anybody. 0 means never. */
  darkAfter: number;
  /** The modules go dark while the computer is locked. */
  darkLocked: boolean;
  /** What the modules show when nobody has been there for a while, before they go dark. */
  saver: Saver;
  /** Scenes move in fewer steps, which takes less of the computer. */
  sparingMotion: boolean;
  /** Moving pictures stand still during a game or a film, and without the charger. */
  restFullScreen: boolean;
  restBattery: boolean;
  /** Which ready themes the user has already got. */
  themeSet: number;
  /** Clocks on the screens have 12 hours. */
  halfDayClock: boolean;
  integrationsView: 'tiles' | 'list';
  /** The password is kept by Windows. */
  obs: { enabled: boolean; host: string; port: number };
  /** The token is kept by Windows. */
  home: { enabled: boolean; address: string };
  /** The app that the user has registered at Spotify. The sign-in is kept by Windows. */
  spotify: { clientId: string };
  /** The same for Twitch. */
  twitch: { clientId: string };
  /** The token is kept by Windows. */
  streamlabs: { enabled: boolean };
  /** Claude may work with the profiles, and the panel of the assistant is on. What Claude Code tells about its sessions is in its own settings. */
  claude: { profiles: boolean; assistant: boolean; /** Who answers in that panel. */ provider: Provider; /** Commands can be allowed on the dial. */ commands: boolean };
  /** For other programs on this computer. The token is kept by Windows. */
  api: { enabled: boolean; port: number };
  /** The bases, the main one first. */
  hubs: HubSetup[];
  /** The base whose dial shows the notifications. Empty: the one that was used last. */
  newsHub: string;
}
export const DEFAULT_OBS: Settings['obs'] = { enabled: false, host: '127.0.0.1', port: 4455 };
export const DEFAULT_HOME: Settings['home'] = { enabled: false, address: 'http://homeassistant.local:8123' };
export const DEFAULT_API: Settings['api'] = { enabled: false, port: 41990 };
export const HOLD_RANGE = { min: 200, max: 2000 };
export const DOUBLE_RANGE = { min: 150, max: 1000 };
/** With 1 every report of a fader counts. */
export const THRESHOLD_RANGE = { min: 1, max: 10 };
const DAY = { min: 0, max: 1439 };
export const DARK_AFTER = [0, 5, 10, 15, 30, 60];
export const DEFAULT_TIMES = { holdTime: 500, doubleTime: 300 };
export const DEFAULT_THRESHOLD = 2;

export function newProfile(id: string, name: string): Profile {
  return {
    id, name, orientation: 'landscape', rows: 2, moduleOrder: [...DEFAULT_ORDER], moduleGap: DEFAULT_GAP,
    bindings: {}, looks: {}, pages: [], programs: [], programPages: {}, dialMenu: false, theme: BASIC, lights: {}, screens: {}, createdAt: Date.now(),
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function readOrder(order: unknown): ModuleId[] {
  const supplied = Array.isArray(order) ? [...new Set(order)].filter((id): id is ModuleId => DEFAULT_ORDER.includes(id as ModuleId)) : [];
  return [...supplied, ...DEFAULT_ORDER.filter((id) => !supplied.includes(id))];
}

/** Fields that did not change between the formats. */
function readCommon(raw: Record<string, unknown>): Profile | null {
  if (typeof raw.id !== 'string' || typeof raw.name !== 'string') return null;
  const gap = Number(raw.moduleGap);
  return {
    ...newProfile(raw.id, raw.name),
    orientation: isOrientation(raw.orientation) ? raw.orientation : 'landscape',
    rows: raw.rows === 1 || raw.rows === 'base' ? raw.rows : 2,
    moduleOrder: readOrder(raw.moduleOrder),
    moduleGap: raw.moduleGap != null && Number.isFinite(gap) ? Math.min(GAP_RANGE.max, Math.max(GAP_RANGE.min, gap)) : DEFAULT_GAP,
    createdAt: Number.isFinite(raw.createdAt) ? Number(raw.createdAt) : Date.now(),
  };
}

/** Null when there is nothing to show, or not in a form that this version knows. */
function readShow(raw: unknown): Show | null {
  if (!isRecord(raw)) return null;
  switch (raw.type) {
    case 'none': case 'timer': return { type: raw.type };
    case 'song': {
      const size = (value: unknown) => Number.isInteger(value) ? Math.min(TILE_LIMIT, Math.max(1, Number(value))) : 1;
      return sizedShow(size(raw.cols), size(raw.rows));
    }
    case 'clock': return { type: 'clock', ...(typeof raw.style === 'string' ? { style: raw.style } : {}), ...(typeof raw.zone === 'string' && raw.zone && isZone(raw.zone) ? { zone: raw.zone } : {}), ...(typeof raw.zone2 === 'string' && raw.zone2 && isZone(raw.zone2) ? { zone2: raw.zone2 } : {}) };
    case 'gauge': {
      const metric = String(raw.metric);
      if (!isMetric(metric)) return null;
      const format = (['percent', 'value', 'both'] as const).find((item) => item === raw.format);
      return { type: 'gauge', metric, ...(format && GAUGE_FORMATS[metric] ? { format } : {}) };
    }
    case 'icon': return typeof raw.name === 'string' && Number(raw.width) > 0 && Number(raw.height) > 0 && typeof raw.path === 'string'
      ? { type: 'icon', name: raw.name, width: Number(raw.width), height: Number(raw.height), path: raw.path } : null;
    default: return null;
  }
}

function readPlacing(raw: unknown): { placing?: Placing } {
  if (!isRecord(raw)) return {};
  const within = (value: unknown, min: number, max: number) => typeof value === 'number' && value >= min && value <= max ? value : undefined;
  const fit = (['contain', 'stretch'] as const).find((item) => item === raw.fit);
  const values = { ratio: within(raw.ratio, 0.01, 100), fit, zoom: within(raw.zoom, ZOOM.min, ZOOM.max), x: within(raw.x, -480, 480), y: within(raw.y, -480, 480) };
  return { placing: Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)) };
}

function readLook(stored: Record<string, unknown>): KeyLook {
  const look: KeyLook = {};
  const show = readShow(stored.show);
  if (show) look.show = show;
  if (typeof stored.label === 'string') look.label = stored.label;
  if (typeof stored.font === 'string') look.font = stored.font;
  const place = (['top', 'middle', 'bottom', 'none'] as const).find((item) => item === stored.place);
  if (place) look.place = place;
  if (typeof stored.textY === 'number' && stored.textY >= 0 && stored.textY <= 240) look.textY = Math.round(stored.textY);
  for (const color of ['color', 'textColor', 'gaugeColor', 'fill', 'fill2', 'frame'] as const) { const value = stored[color]; if (isColor(value)) look[color] = value; }
  for (const hidden of ['fill', 'frame'] as const) if (stored[hidden] === 'none') look[hidden] = 'none';
  if (isAngle(stored.angle)) look.angle = stored.angle;
  for (const size of ['textSize', 'mainSize'] as const) { const value = stored[size]; if (typeof value === 'number' && value >= SIZE_RANGE.min && value <= SIZE_RANGE.max) look[size] = value; }
  if (typeof stored.image === 'string' && stored.image.startsWith('data:image/')) look.image = stored.image;
  if (look.image && isAnimationId(stored.animation)) look.animation = stored.animation;
  if (look.image) Object.assign(look, readPlacing(stored.placing));
  for (const flag of ['filled', 'round'] as const) { const value = stored[flag]; if (typeof value === 'boolean') look[flag] = value; }
  if (stored.smooth === true) look.smooth = true;
  if (typeof stored.seen === 'number') look.seen = percent(stored.seen, SEEN);
  if (isRecord(stored.song)) {
    const { hide, info } = stored.song;
    const song = { ...(Array.isArray(hide) ? { hide: SONG_DETAILS.map(([id]) => id).filter((id) => hide.includes(id)) } : {}), ...(typeof info === 'number' ? { info: Math.max(INFO_MIN, percent(info, 100)) } : {}) };
    if (Object.keys(song).length) look.song = song;
  }
  if (isRecord(stored.idle)) {
    const { image, animation, placing, smooth } = readLook({ image: stored.idle.image, animation: stored.idle.animation, placing: stored.idle.placing, smooth: stored.idle.smooth });
    if (image) look.idle = { image, ...(animation ? { animation } : {}), ...(placing ? { placing } : {}), ...(smooth ? { smooth } : {}) };
  }
  if (isRecord(stored.on)) {
    const { on: _, when: __, ...on } = readLook(stored.on);
    if (Object.keys(on).length) look.on = on;
  }
  if (Array.isArray(stored.when)) {
    const when = stored.when.slice(0, LOOK_RULES).flatMap((raw) => {
      const condition = isRecord(raw) ? readCondition(raw.if) : null;
      if (!condition) return [];
      const { on: _, when: __, ...other } = readLook(isRecord(raw.look) ? raw.look : {});
      return [{ if: condition, look: other }];
    });
    if (when.length) look.when = when;
  }
  return look;
}

function readWallpaper(raw: unknown): Pick<KeyPage, 'wallpaper'> {
  if (!isRecord(raw) || typeof raw.image !== 'string' || !raw.image.startsWith('data:image/')) return {};
  return { wallpaper: { image: raw.image, shade: percent(raw.shade, 35), ...readPlacing(raw.placing), ...(isAnimationId(raw.animation) ? { animation: raw.animation } : {}), ...(raw.everywhere === true ? { everywhere: true } : {}) } };
}

const THEME_KEYS = ['color', 'textColor', 'filled', 'font', 'textSize', 'mainSize', 'frame', 'round'] as const satisfies (keyof KeyStyle)[];
function readScene(raw: unknown): Scene | undefined {
  const id = isRecord(raw) ? SCENE_IDS.find((item) => item === raw.id) : undefined;
  if (!id || !isRecord(raw)) return undefined;
  const usual = newScene(id);
  return { id, color: isColor(raw.color) ? raw.color : usual.color, color2: isColor(raw.color2) ? raw.color2 : usual.color2, speed: percent(raw.speed, usual.speed), amount: percent(raw.amount, usual.amount), reacts: raw.reacts !== false, music: raw.music === true };
}
function readBackdrop(raw: unknown): Backdrop {
  if (!isRecord(raw)) return NO_BACKDROP;
  const scene = readScene(raw.scene);
  const kind = (['none', 'color', 'gradient', 'image', ...(scene ? ['scene' as const] : [])] as const).find((item) => item === raw.kind) ?? 'none';
  return {
    kind, color: isColor(raw.color) ? raw.color : NO_BACKDROP.color, color2: isColor(raw.color2) ? raw.color2 : NO_BACKDROP.color2,
    angle: isAngle(raw.angle) ? raw.angle : NO_BACKDROP.angle, shade: percent(raw.shade, NO_BACKDROP.shade), ...(scene ? { scene } : {}),
    ...(typeof raw.image === 'string' && raw.image.startsWith('data:image/') ? { image: raw.image, ...readPlacing(raw.placing), ...(isAnimationId(raw.animation) ? { animation: raw.animation } : {}), ...(raw.smooth === true ? { smooth: true } : {}) } : {}),
  };
}
function readTheme(raw: unknown): Theme | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || !raw.id || typeof raw.name !== 'string') return null;
  const style = readLook(isRecord(raw.keys) ? raw.keys : {});
  const dial = isRecord(raw.dial) ? raw.dial : {};
  const parts = isRecord(raw.parts) ? raw.parts : ALL_PARTS;
  return {
    id: raw.id, name: raw.name.slice(0, 60), parts: Object.fromEntries(THEME_PARTS.map((part) => [part, (parts as Record<string, unknown>)[part] !== false])) as Theme['parts'],
    background: readBackdrop(raw.background), keys: Object.fromEntries(THEME_KEYS.flatMap((name) => style[name] === undefined ? [] : [[name, style[name]]])),
    dial: { same: dial.same !== false, ...(isColor(dial.color) ? { color: dial.color } : {}), background: readBackdrop(dial.background) }, lights: readLights(raw.lights),
  };
}
const readThemes = (raw: unknown): Theme[] => (Array.isArray(raw) ? raw : []).map(readTheme).filter((theme, index, all): theme is Theme => theme !== null && all.findIndex((item) => item?.id === theme.id) === index);
/** The basic theme is always there, because everything falls back to it. */
const withBasic = (themes: Theme[]) => !themes.length ? READY_THEMES : themes.some(({ id }) => id === BASIC) ? themes : [READY_THEMES[0], ...themes];

/** In 0.15 a gauge and a clock were actions. The gauge also opened Task Manager. */
function readOldDisplay(action: Record<string, unknown>): { show: Show; action?: Action } | null {
  if (action.type === 'gauge') return { show: readShow({ type: 'gauge', metric: action.param }) ?? { type: 'none' }, action: { type: 'app', param: 'taskmgr.exe' } };
  return action.type === 'clock' ? { show: readShow({ type: 'clock', style: action.param })! } : null;
}

/** What every other press does. */
function readSecond({ type, second }: Record<string, unknown>): Pick<Action, 'second'> {
  if (!isRecord(second) || !Object.hasOwn(ACTIONS, String(second.type)) || !canAlternate(type as ActionType) || !canAlternate(second.type as ActionType)) return {};
  return { second: { type: second.type as ActionType, ...texts(second) } };
}

const isOtherDial = (value: unknown): value is string => typeof value === 'string' && value !== 'dial' && partOf(value)?.kind === 'dial';

function readControls(raw: Record<string, unknown>): Pick<KeyPage, 'bindings' | 'looks'> {
  const result: Pick<KeyPage, 'bindings' | 'looks'> = { bindings: {}, looks: {} };
  const moved: [string, Show][] = [];
  for (const [control, stored] of Object.entries(isRecord(raw.bindings) ? raw.bindings : {})) {
    if (!isRecord(stored)) continue;
    const bindings: Bindings = {};
    const slots = isDial(control) ? Object.keys(stored).filter(isMenuSlot) : [];
    for (const gesture of [...gesturesOf(control).map(([id]) => id), ...slots]) {
      const action = stored[gesture];
      const old = isRecord(action) ? readOldDisplay(action) : null;
      if (old) {
        moved.push([lookKey(control, gesture), old.show]);
        if (old.action || isMenuSlot(gesture)) bindings[gesture] = old.action ?? { type: 'screen' };
        continue;
      }
      if (!isRecord(action) || !Object.hasOwn(ACTIONS, String(action.type))) continue;
      bindings[gesture] = { type: action.type as ActionType, ...texts(action), ...(action.fast === true ? { fast: true } : {}), ...(action.reverse === true ? { reverse: true } : {}), ...(usualStep(action.type as ActionType) && STEP_SIZES.includes(Number(action.step)) ? { step: Number(action.step) } : {}), ...(canStart(action.type as ActionType) && typeof action.start === 'string' && action.start.trim() ? { start: action.start } : {}), ...readSecond(action) };
    }
    result.bindings[control] = bindings;
  }
  for (const [control, stored] of Object.entries(isRecord(raw.looks) ? raw.looks : {})) {
    if (!isRecord(stored)) continue;
    result.looks[control] = readLook(stored);
  }
  for (const [key, show] of moved) {
    const { color, ...look } = result.looks[key] ?? {};
    result.looks[key] = { ...look, show, ...(color ? { gaugeColor: color } : {}) };
  }
  return result;
}

const percent = (value: unknown, fallback: number) => typeof value === 'number' && value >= 0 && value <= 100 ? Math.round(value) : fallback;

const isAngle = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value < 360;
/** Name of the file with an animation. */
const isAnimationId = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{16}$/.test(value);

const isColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

function readLight(raw: unknown): Light | null {
  if (!isRecord(raw)) return null;
  // Two effects of 0.9 looked the same as others.
  const effect = raw.effect === 7 ? EFFECT.rainbow : raw.effect === 4 ? EFFECT.strobe : raw.effect;
  if (!(Object.values(EFFECT) as unknown[]).includes(effect)) return null;
  return {
    effect: effect as number, color: isColor(raw.color) ? raw.color : '#ffffff', color2: isColor(raw.color2) ? raw.color2 : '#ff40a0',
    reverse: raw.reverse === true, brightness: percent(raw.brightness, 80), speed: percent(raw.speed, 50),
  };
}

function readLights(raw: unknown): Profile['lights'] {
  const lights = isRecord(raw) ? raw : {};
  const result: Profile['lights'] = {};
  for (const id of LIGHT_IDS) {
    // 0.9 had one light for a whole module: `knobs`, `faders`.
    const light = readLight(lights[id] ?? lights[`${id.split('-')[0]}s`]);
    if (light && fits(light.effect, id)) result[id] = light;
  }
  return result;
}

/** A profile without a theme comes from before 0.30. `adoptLooks` turns its lights and pictures into themes. */
function readProfile(raw: unknown): Profile | null {
  if (!isRecord(raw)) return null;
  const profile = readCommon(raw);
  if (!profile) return null;
  profile.theme = typeof raw.theme === 'string' ? raw.theme : '';
  const old = !profile.theme;
  if (!old && typeof raw.homeTheme === 'string' && raw.homeTheme) profile.homeTheme = raw.homeTheme;
  Object.assign(profile, readControls(raw), old ? readWallpaper(raw.wallpaper) : {}, { dialMenu: raw.dialMenu === true, ...(Array.isArray(raw.dialMenus) && raw.dialMenus.some(isOtherDial) ? { dialMenus: [...new Set(raw.dialMenus.filter(isOtherDial))] } : {}), programs: readPrograms(raw.programs) });
  for (const page of Array.isArray(raw.pages) ? raw.pages : []) {
    if (isRecord(page) && typeof page.id === 'string' && typeof page.name === 'string') profile.pages.push({ id: page.id, name: page.name, ...(typeof page.parent === 'string' ? { parent: page.parent } : {}), ...readControls(page), ...(old ? readWallpaper(page.wallpaper) : typeof page.theme === 'string' && page.theme ? { theme: page.theme } : {}) });
  }
  for (const page of profile.pages) if (page.parent && !profile.pages.some((item) => item.id === page.parent)) page.parent = ROOT_PAGE;
  profile.programPages = readProgramPages(raw.programPages, profile);
  if (typeof raw.group === 'string' && raw.group.trim()) profile.group = raw.group.trim();
  if (raw.isDefault === true) profile.isDefault = true;
  if (old) profile.lights = readLights(raw.lights);
  for (const device of ['keys', 'dial'] as const) {
    if (isRecord(raw.screens) && typeof raw.screens[device] === 'number') profile.screens[device] = percent(raw.screens[device], 80);
  }
  return profile;
}

/** Null for a step that this version does not know. */
function readStep(raw: unknown): MacroStep | null {
  const step = readWork(raw);
  const when = isRecord(raw) && isRecord(raw.when) ? raw.when : undefined;
  if (!step || !when || !Object.hasOwn(FACTS, String(when.type))) return step;
  const type = when.type as Fact;
  return { ...step, when: { type, ...(aboutProgram(type) ? { program: typeof when.program === 'string' ? when.program.toLowerCase() : '' } : {}) } };
}

function readWork(raw: unknown): MacroStep | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.wait === 'number') return raw.wait >= WAIT_RANGE.min * 1000 && raw.wait <= WAIT_RANGE.max * 1000 ? { wait: Math.round(raw.wait) } : null;
  if ('recording' in raw) {
    const recording = readEvents(raw.recording);
    const { gap } = raw;
    return recording && { recording, gap: typeof gap === 'number' && Number.isInteger(gap) && gap >= EVENT_GAP.min && gap <= EVENT_GAP.max ? gap : null };
  }
  const { action } = raw;
  const type = STEP_ACTIONS.find((item) => isRecord(action) && item === action.type);
  if (!type || !isRecord(action)) return null;
  return { action: { type, ...texts(action) }, ...(hasLevel(type) ? { level: percent(raw.level, 50) } : {}) };
}

function readMacros(raw: unknown): Macro[] {
  return (Array.isArray(raw) ? raw : []).filter((item) => isRecord(item) && typeof item.id === 'string' && typeof item.name === 'string').map((item): Macro => ({
    ...newMacro(item.id, item.name), onError: item.onError === 'continue' ? 'continue' : 'stop', repeat: item.repeat === 'stop' ? 'stop' : 'ignore',
    times: typeof item.times === 'number' && Number.isInteger(item.times) && item.times >= 0 && item.times <= TIMES_RANGE.max ? item.times : 1, ...(item.game === true ? { game: true } : {}),
    steps: (Array.isArray(item.steps) ? item.steps : []).map(readStep).filter((step: MacroStep | null): step is MacroStep => step !== null).slice(0, STEP_LIMIT),
  }));
}

/** Everything but the id, always in the same order. */
const content = (macro: Macro) => JSON.stringify(readMacros([{ ...macro, id: '' }]));

const FILE_FORMAT = 'masterhub-x-profiles';

/** Leaves the mark on the first profile that has it. */
function oneDefault(profiles: Profile[]): Profile[] {
  const first = profiles.find((profile) => profile.isDefault);
  return profiles.map((profile) => profile.isDefault && profile !== first ? { ...profile, isDefault: undefined } : profile);
}

export interface Stored { profiles: Profile[]; activeId: string; macros: Macro[]; rules: Rule[]; themes: Theme[] }

/** Everything as it is, unlike a file to share. */
export const backupText = ({ profiles, activeId, macros, rules, themes }: Stored) => JSON.stringify({ format: FILE_FORMAT, version: 1, activeId, profiles, macros, rules, themes });

export function readBackup(text: string): Stored {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { raw = null; }
  const profiles = isRecord(raw) && raw.format === FILE_FORMAT && raw.version === 1 && Array.isArray(raw.profiles) ? oneDefault(raw.profiles.map(readProfile).filter((profile): profile is Profile => profile !== null)) : [];
  if (!isRecord(raw) || !profiles.length) throw new Error(t('Ta kopia zapasowa jest uszkodzona.'));
  const { activeId } = raw;
  return { ...adoptLooks(profiles, withBasic(readThemes(raw.themes))), activeId: profiles.find(({ id }) => id === activeId)?.id ?? profiles[0].id, macros: readMacros(raw.macros), rules: readRules(raw.rules) };
}

/** Ids of all animations in the profiles and in the themes. */
export const animationsOf = (profiles: Profile[], themes: Theme[], saver?: Saver) => [...new Set([
  saver?.background.animation,
  ...profiles.flatMap((profile) => [profile, ...profile.pages]).flatMap(({ looks }) => Object.values(looks).flatMap(({ animation, idle, on }) => [animation, idle?.animation, on?.animation])),
  ...themes.flatMap(({ background, dial }) => [background.animation, dial.background.animation]),
].filter((id) => id !== undefined))];
export const usedThemes = (profiles: Profile[], themes: Theme[]) => { const ids = profiles.flatMap(themesOf); return themes.filter(({ id }) => ids.includes(id)); };

/** One profile with its themes and the macros that it starts. */
export function exportProfile(profile: Profile, macros: Macro[], themes: Theme[]): string {
  const { isDefault: _, ...shared } = profile;
  return exportProfiles([shared], macros.filter(({ id }) => macroUses([profile], id).length), usedThemes([profile], themes));
}

/** One profile from the common folder, as it is there. Null when the file is damaged or from a newer version. */
export function readBundle(text: string): Bundle | null {
  let raw: unknown;
  try { raw = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { return null; }
  if (!isRecord(raw) || raw.format !== FILE_FORMAT || raw.version !== 1 || !Array.isArray(raw.profiles) || raw.profiles.length !== 1) return null;
  const profile = readProfile(raw.profiles[0]);
  return profile && { profile, macros: readMacros(raw.macros), themes: readThemes(raw.themes) };
}

export const exportProfiles = (profiles: Profile[], macros: Macro[], themes: Theme[], rules: Rule[] = []) => JSON.stringify({ format: FILE_FORMAT, version: 1, profiles, macros, themes, rules }, null, 2);

const THEME_FORMAT = 'masterhub-x-theme';
export const exportTheme = (theme: Theme) => JSON.stringify({ format: THEME_FORMAT, version: 1, theme }, null, 2);
/** The theme from a file, and its id. The same one is not added again. */
export function importTheme(text: string, existing: Theme[]): { id: string; themes: Theme[] } {
  let raw: unknown;
  try { raw = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { raw = null; }
  if (!isRecord(raw) || raw.format !== THEME_FORMAT) throw new Error(t('To nie jest plik z motywem MasterHUB X.'));
  if (raw.version !== 1) throw new Error(t('Ten plik pochodzi z nowszej wersji MasterHUB X. Zaktualizuj aplikację.'));
  const theme = readTheme(raw.theme);
  if (!theme) throw new Error(t('Ten plik z motywem jest uszkodzony.'));
  const { ids, themes } = mergeThemes([theme], existing, Date.now());
  return { id: ids.get(theme.id)!, themes };
}

export interface Imported {
  profiles: Profile[];
  macros: Macro[];
  /** Only those that are not here yet. */
  themes: Theme[];
  /** Turned off, because a file from someone else must not start anything by itself. */
  rules: Rule[];
  /** The file comes from the original program. What did not fit is listed for each profile. */
  original?: { profile: string; leftovers: Leftover[] }[];
}

/** The same fields as in our own file. */
function convertOriginal(raw: Record<string, unknown>): { file: Record<string, unknown>; leftovers: Leftover[][] } {
  const converted = (Array.isArray(raw.profiles) ? raw.profiles : []).map((source, index) => convertMasterHub(source, newProfile(`original-${index}`, ''))).filter((item) => item !== null);
  if (!converted.length) throw new Error(t('W tym pliku nie ma żadnego profilu.'));
  // Every profile counts its macros from one.
  const own = (index: number, id: string) => `${id}-${index}`;
  const profiles = converted.map(({ profile, macros }, index) => {
    const text = macros.reduce((all, { id }) => all.replaceAll(`"param":"${id}"`, () => `"param":"${own(index, id)}"`), JSON.stringify(profile));
    return JSON.parse(text) as Profile;
  });
  return {
    file: { format: FILE_FORMAT, version: 1, profiles, macros: converted.flatMap(({ macros }, index) => macros.map((macro) => ({ ...macro, id: own(index, macro.id) }))) },
    leftovers: converted.map(({ leftovers }) => leftovers),
  };
}

/** Profiles and macros from a file, ready to be added to the existing ones. Actions still lead to the right profile and macro. */
export function importProfiles(text: string, existing: Profile[], existingMacros: Macro[], existingThemes: Theme[], existingRules: Rule[] = []): Imported {
  let raw: unknown;
  try { raw = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new Error(t('To nie jest plik profili MasterHUB X.')); }
  const original = isRecord(raw) && raw.format === MASTERHUB_FORMAT ? convertOriginal(raw) : undefined;
  if (original) raw = original.file;
  if (!isRecord(raw) || raw.format !== FILE_FORMAT || !Array.isArray(raw.profiles)) throw new Error(t('To nie jest plik profili MasterHUB X.'));
  if (raw.version !== 1) throw new Error(t('Ten plik pochodzi z nowszej wersji MasterHUB X. Zaktualizuj aplikację.'));
  const read = raw.profiles.map(readProfile).filter((profile): profile is Profile => profile !== null);
  if (!read.length) throw new Error(t('W tym pliku nie ma żadnego profilu.'));
  const { profiles, themes: inFile } = adoptLooks(read, readThemes(raw.themes));
  const { ids: themeIds, themes } = mergeThemes(usedThemes(profiles, inFile), existingThemes, Date.now());
  const ids = new Map(profiles.map(({ id }, index) => [id, `profile-${Date.now()}-${index}`]));
  const names = existing.map(({ name }) => name);
  const macroNames = existingMacros.map(({ name }) => name);
  const macroIds = new Map<string, string>();
  const macros: Macro[] = [];
  for (const read of readMacros(raw.macros)) {
    const steps = read.steps.map((step) => 'action' in step && step.action.param && (step.action.type === 'profile' || step.action.type === 'page')
      ? { ...step, action: { ...step.action, param: step.action.type === 'page' ? movedTarget(step.action.param, ids) : ids.get(step.action.param) ?? step.action.param } } : step);
    const macro = { ...read, id: `macro-${Date.now()}-${macros.length}`, name: freeName(read.name, macroNames), steps };
    // Loading the same file again does not repeat the macros.
    const same = existingMacros.find((item) => content(item) === content({ ...macro, name: read.name }));
    macroIds.set(read.id, same?.id ?? macro.id);
    if (same) continue;
    macroNames.push(macro.name);
    macros.push(macro);
  }
  const targets: Partial<Record<ActionType, Map<string, string>>> = { profile: ids, macro: macroIds };
  const retarget = (action: Action): Action => mapParts(action, (part) => part.param ? { ...part, param: part.type === 'page' ? movedTarget(part.param, ids) : targets[part.type]?.get(part.param) ?? part.param } : part)!;
  const redirect = (all: Record<string, Bindings>) => Object.fromEntries(Object.entries(all).map(([control, bindings]) => [control, Object.fromEntries(Object.entries(bindings).map(([gesture, action]) => [gesture, retarget(action!)])) as Bindings]));
  const rules = readRules(raw.rules).map((rule, index): Rule => ({ ...rule, id: `rule-${Date.now()}-${index}`, enabled: false, ...(rule.action ? { action: retarget(rule.action) } : {}) }))
    .filter((rule) => !existingRules.some((item) => sameRule(item, rule))).slice(0, Math.max(0, RULE_LIMIT - existingRules.length));
  // A program that already chooses a profile keeps it.
  const taken = new Set(existing.flatMap(({ programs }) => programs).map((program) => program.toLowerCase()));
  const added = profiles.map(({ isDefault: _, ...profile }) => {
    const programs = profile.programs.filter((program) => !taken.has(program.toLowerCase()));
    programs.forEach((program) => taken.add(program.toLowerCase()));
    const name = freeName(profile.name, names);
    names.push(name);
    const { homeTheme } = profile;
    return { ...profile, theme: themeIds.get(profile.theme) ?? BASIC, ...(homeTheme ? { homeTheme: themeIds.get(homeTheme) } : {}), id: ids.get(profile.id)!, name, programs, programPages: Object.fromEntries(Object.entries(profile.programPages).filter(([program]) => programs.includes(program))), bindings: redirect(profile.bindings), pages: profile.pages.map((page) => ({ ...page, ...(page.theme ? { theme: themeIds.get(page.theme) } : {}), bindings: redirect(page.bindings) })) };
  });
  return { profiles: added, macros, themes, rules, ...(original ? { original: added.map(({ name }, index) => ({ profile: name, leftovers: original.leftovers[index] })) } : {}) };
}

const OLD_ACTIONS: [string, ActionType][] = [
  ['obs-record', 'record'], ['obs-scene', 'scene'], ['launch-app', 'app'], ['media-play', 'play'], ['switch-profile', 'profile'],
  ['hotkey', 'keys'], ['open-url', 'web'], ['brightness', 'brightness'], ['macro', 'macro'], ['script', 'script'],
];
const OLD_CONTROLS: Record<string, { control: string; gesture?: Gesture }> = {
  'dial-rotation': { control: 'dial', gesture: 'turn' }, 'dial-button': { control: 'dial', gesture: 'press' },
};

/** Converts profiles of 0.6. `skipped` counts assignments that have no place in the new format. */
export function migrateOldProfiles(rawProfiles: unknown, rawLabels: unknown): { profiles: Profile[]; skipped: number } {
  let skipped = 0;
  const profiles: Profile[] = [];
  for (const raw of Array.isArray(rawProfiles) ? rawProfiles : []) {
    const profile = isRecord(raw) ? readCommon(raw) : null;
    if (!profile || !isRecord(raw)) continue;
    for (const [oldControl, list] of Object.entries(isRecord(raw.actionsByControl) ? raw.actionsByControl : {})) {
      const { control, gesture: wanted } = OLD_CONTROLS[oldControl] ?? { control: oldControl };
      for (const old of Array.isArray(list) ? list : []) {
        const oldId = isRecord(old) ? String(old.id) : '';
        const type = OLD_ACTIONS.find(([prefix]) => oldId === prefix || oldId.startsWith(`${prefix}-`))?.[1];
        const bindings = profile.bindings[control] ?? {};
        let gesture = type && gestureFor(control, type, wanted);
        // 0.6 allowed several actions on a key: the second one becomes the hold action.
        if (gesture === 'press' && bindings.press && gestureFor(control, type!, 'hold') === 'hold') gesture = 'hold';
        if (!type || !gesture || bindings[gesture]) { skipped += 1; continue; }
        profile.bindings[control] = { ...bindings, [gesture]: { type } satisfies Action };
      }
    }
    for (const [control, label] of Object.entries(isRecord(rawLabels) ? rawLabels : {})) {
      if (control.startsWith('button-') && typeof label === 'string' && label.trim()) profile.looks[control] = { label: label.trim() };
    }
    profiles.push(profile);
  }
  return { profiles, skipped };
}

/** Null in a browser, where the storage of the window is used. */
let data: DataFiles | null = null;
const ORDER = 'order';
const FILES: Record<string, string> = { [MACROS_KEY]: 'macros', [RULES_KEY]: 'rules', [THEMES_KEY]: 'themes', [SETTINGS_KEY]: 'settings', [LOCAL_KEY]: 'computer', [NEXT_KEY]: 'next' };

const parse = (text: string | null): unknown => { try { return JSON.parse(text ?? 'null'); } catch { return null; } };
/** A person may want to read the file. */
const toText = (value: unknown) => JSON.stringify(value, null, 2);

function read(key: string): unknown {
  try { return parse(data ? data.get(FILES[key]) : localStorage.getItem(key)); } catch { return null; }
}

/** Returns false when the storage is full or disabled. Problems with files are reported by `onDataError`. */
function write(key: string, value: unknown): boolean {
  if (data) { data.set(FILES[key], toText(value)); return true; }
  try { localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value)); return true; } catch { return false; }
}

/**
 * From now on everything is kept in files. The first time, the data of the older version moves there.
 * Fails when the files cannot be read, because a start without them would write over them.
 */
export async function openData(bridge: DataBridge, keep: (backup: string) => Promise<unknown>) {
  data = null;
  /** The old state is copied before anything is written in the new way. */
  const protect = async () => { const { before } = loadProfiles(); if (before) await keep(before); };
  const moved = localStorage.getItem(MOVED_KEY) !== null;
  let files: DataFiles;
  try { files = new DataFiles(bridge, await bridge.load()); } catch (error) {
    // Nothing has moved yet, so the older place still has everything.
    if (moved) throw error;
    return protect();
  }
  if (moved || files.get(ORDER) !== null || files.broken.length) { data = files; return protect(); }
  const settings = loadSettings();
  setLanguage(settings.language);
  await protect();
  const [{ profiles, activeId, skipped, themes }, macros, rules] = [loadProfiles(), loadMacros(), loadRules()];
  data = files;
  saveSettings(settings);
  saveMacros(macros);
  saveRules(rules);
  saveThemes(themes);
  saveProfiles(profiles, activeId);
  try {
    await files.saved();
    localStorage.setItem(MOVED_KEY, '1');
    skippedBefore = skipped;
  } catch { data = null; }
}
/** Assignments of version 0.6 left out while the data was moving. */
let skippedBefore = 0;

export const brokenFiles = () => data?.broken ?? [];
export const onDataError = (listener: (error: unknown) => void) => data?.onError(listener);

/** Names of the files that the current profiles came from. */
let profileFiles: string[] = [];
/** A profile that did not change is not turned into text again. */
const profileTexts = new WeakMap<Profile, string>();

/** A file that is not a profile, or repeats one, is left alone. */
function readProfileFiles(files: DataFiles): { profiles: Profile[]; activeId: string | null } {
  const stored = parse(files.get(ORDER));
  const { active, profiles: ids } = isRecord(stored) ? stored : {};
  const order = (Array.isArray(ids) ? ids : []).map((id) => profileFile(String(id)));
  const place = (name: string) => order.includes(name) ? order.indexOf(name) : order.length;
  const names = files.names().filter((name) => name.startsWith('profiles/')).sort((a, b) => place(a) - place(b) || a.localeCompare(b));
  const found = new Map<string, Profile>();
  profileFiles = [];
  for (const name of names) {
    const profile = readProfile(parse(files.get(name)));
    if (!profile || found.has(profile.id)) continue;
    found.set(profile.id, profile);
    profileFiles.push(name);
  }
  return { profiles: [...found.values()], activeId: typeof active === 'string' ? active : null };
}

function writeProfileFiles(files: DataFiles, profiles: Profile[], activeId: string) {
  const names = profiles.map((profile) => {
    let text = profileTexts.get(profile);
    if (!text) profileTexts.set(profile, text = toText(profile));
    const name = profileFile(profile.id);
    files.set(name, text);
    return name;
  });
  files.set(ORDER, toText({ active: activeId, profiles: profiles.map(({ id }) => id) }));
  // Windows sees no difference between small and capital letters.
  for (const name of profileFiles) if (!names.includes(name.toLowerCase())) files.set(name, null);
  profileFiles = names;
}

export interface Loaded {
  profiles: Profile[];
  activeId: string;
  skipped: number;
  themes: Theme[];
  /** Everything as it was, when the profiles come from before 0.30 and have just been given themes. */
  before?: string;
}

export function loadProfiles(): Loaded {
  let profiles: Profile[];
  let activeId: string | null = null;
  let skipped = 0;
  if (data) {
    ({ profiles, activeId } = readProfileFiles(data));
    skipped = skippedBefore;
  } else {
    const stored = read(PROFILES_KEY);
    profiles = (Array.isArray(stored) ? stored : []).map(readProfile).filter((profile): profile is Profile => profile !== null);
    try { activeId = localStorage.getItem(ACTIVE_KEY); } catch { /* storage may be disabled */ }
  }
  if (!profiles.length && !data) ({ profiles, skipped } = migrateOldProfiles(read(OLD_PROFILES_KEY), read(OLD_LABELS_KEY)));
  if (!profiles.length) profiles = [{ ...newProfile('production', t('Produkcja')), bindings: { 'button-2': { press: { type: 'play' } } } }];
  profiles = oneDefault(profiles);
  const id = (profiles.find((profile) => profile.isDefault) ?? profiles.find((profile) => profile.id === activeId) ?? profiles[0]).id;
  const stored = readThemes(read(THEMES_KEY));
  const settings = read(SETTINGS_KEY);
  const themes = stored.length ? addedThemes(withBasic(stored), isRecord(settings) && typeof settings.themeSet === 'number' ? settings.themeSet : 0) : withBasic(stored);
  const old = profiles.some(({ theme }) => !theme);
  return { ...adoptLooks(profiles, themes), activeId: id, skipped, ...(old ? { before: backupText({ profiles, activeId: id, macros: loadMacros(), rules: loadRules(), themes }) } : {}) };
}

export function saveProfiles(profiles: Profile[], activeId: string): boolean {
  if (data) { writeProfileFiles(data, profiles, activeId); return true; }
  const saved = write(PROFILES_KEY, profiles);
  return write(ACTIVE_KEY, activeId) && saved;
}

let savedThemes: Theme[] | null = null;
/** Themes have pictures, so they are written only when they change. */
export function saveThemes(themes: Theme[]): boolean {
  if (themes === savedThemes) return true;
  savedThemes = themes;
  return write(THEMES_KEY, themes);
}

/** Which keys follow what. Only on this computer. */
let habits: Habits | null = null;
export const loadHabits = (): Habits => habits ??= readHabits(read(NEXT_KEY));
export const keepHabits = (next: Habits) => { habits = next; };
export const saveHabits = () => { if (habits) write(NEXT_KEY, habits); };
export const forgetHabits = () => { keepHabits({}); saveHabits(); };
export const loadMacros = () => readMacros(read(MACROS_KEY));
export const saveMacros = (macros: Macro[]) => write(MACROS_KEY, macros);
export const loadRules = () => readRules(read(RULES_KEY));
export const saveRules = (rules: Rule[]) => write(RULES_KEY, rules);

/** What an action needs besides its type. */
const texts = ({ type, param, name, icon, running, shows, game, held }: Record<string, unknown>) => ({ ...(held === true && type === 'keys' ? { held: true as const } : {}), ...(game === true && pressesKeys(type as ActionType) ? { game: true as const } : {}), ...(shows === true && (type === 'app' || type === 'game') ? { shows: true as const } : {}), ...(running === true && (type === 'app' || type === 'web' || canStart(type as ActionType)) ? { running: true as const } : {}), ...(typeof icon === 'string' && /^[a-z0-9-]{1,40}$/.test(icon) ? { icon } : {}), ...(typeof param === 'string' ? { param } : {}), ...(typeof name === 'string' && name ? { name: name.slice(0, 120) } : {}) });

/** What belongs to this computer. It never goes to a file with profiles, so a file from someone else cannot allow its own commands. */
export interface Local { /** What is kept on a cloud account. */ shared: SharedSetup; /** Commands that the user has typed or accepted here. */ commands: string[]; /** Which windows the keys show. */ windows: { only: boolean; programs: string[] } }
const COMMAND_LIMIT = 200;
export const CLOUDS: CloudService[] = ['googleDrive', 'oneDrive', 'dropbox'];
let local: Local | null = null;
const localListeners = new Set<() => void>();
export function readLocal(): Local {
  if (local) return local;
  const raw = read(LOCAL_KEY);
  const texts = (value: unknown) => (Array.isArray(value) ? value : []).filter((item): item is string => typeof item === 'string' && item !== '');
  const windows = isRecord(raw) && isRecord(raw.windows) ? raw.windows : {};
  const shared = isRecord(raw) && isRecord(raw.shared) ? raw.shared : {};
  local = { shared: { cloud: CLOUDS.find((service) => service === shared.cloud) ?? '', seen: isRecord(shared.seen) ? Object.fromEntries(Object.entries(shared.seen).filter((item): item is [string, string] => typeof item[1] === 'string')) : {}, removed: texts(shared.removed) }, commands: isRecord(raw) ? texts(raw.commands) : [], windows: { only: windows.only === true, programs: texts(windows.programs) } };
  return local;
}
export function changeLocal(part: Partial<Local>) {
  local = { ...readLocal(), ...part };
  write(LOCAL_KEY, local);
  localListeners.forEach((listener) => listener());
}
export const allowCommand = (command: string) => { const { commands } = readLocal(); if (command && !commands.includes(command)) changeLocal({ commands: [...commands, command].slice(-COMMAND_LIMIT) }); };
export const onLocalChange = (listener: () => void) => { localListeners.add(listener); return () => { localListeners.delete(listener); }; };

function readSaver(raw: unknown): Saver {
  if (!isRecord(raw)) return DEFAULT_SAVER;
  return {
    on: raw.on === true, after: SAVER_AFTER.find((minutes) => minutes === raw.after) ?? DEFAULT_SAVER.after, background: isRecord(raw.background) ? readBackdrop(raw.background) : DEFAULT_SAVER.background,
    clock: raw.clock !== false, date: raw.date !== false, brightness: Math.max(10, percent(raw.brightness, DEFAULT_SAVER.brightness)), lights: raw.lights === 'same' || raw.lights === 'off' ? raw.lights : 'scene',
    wakes: raw.wakes !== false, call: raw.call !== false, busy: raw.busy !== false,
  };
}

export const loadSettings = (): Settings => readSettings(read(SETTINGS_KEY));

export function readSettings(stored: unknown): Settings {
  const settings = isRecord(stored) ? stored : {};
  const obs = isRecord(settings.obs) ? settings.obs : {};
  const home = isRecord(settings.home) ? settings.home : {};
  const spotify = isRecord(settings.spotify) ? settings.spotify : {};
  const twitch = isRecord(settings.twitch) ? settings.twitch : {};
  const api = isRecord(settings.api) ? settings.api : {};
  const claude = isRecord(settings.claude) ? settings.claude : {};
  const modules = isRecord(settings.modules) ? settings.modules : {};
  const night = isRecord(settings.night) ? settings.night : {};
  const warnings = isRecord(settings.warnings) ? settings.warnings : {};
  const help = isRecord(settings.help) ? settings.help : {};
  const media = isRecord(settings.media) ? settings.media : {};
  const pages = isRecord(media.pages) ? media.pages : {};
  const time = (value: unknown, { min, max }: { min: number; max: number }, fallback: number) => typeof value === 'number' && value >= min && value <= max ? value : fallback;
  return {
    language: settings.language === 'pl' || settings.language === 'en' ? settings.language : systemLanguage(),
    autoConnect: settings.autoConnect === true, background: settings.background !== false, backgroundExplained: settings.backgroundExplained === true,
    volumeNotice: settings.volumeNotice !== false, pageMotion: PAGE_MOTIONS.find(([id]) => id === settings.pageMotion)?.[0] ?? ((settings as { turnPages?: boolean }).turnPages === false ? 'none' : 'cards'), volumePopup: settings.volumePopup !== false, siteIcons: settings.siteIcons !== false, checkUpdates: settings.checkUpdates !== false, followTouch: settings.followTouch !== false, followBase: settings.followBase === true, integrationsView: settings.integrationsView === 'list' ? 'list' : 'tiles',
    modules: { screens: time(modules.screens, { min: 5, max: 100 }, 100), lights: time(modules.lights, { min: 0, max: 100 }, 100), lightsOn: modules.lightsOn !== false },
    nextKey: settings.nextKey === true,
    night: {
      auto: night.auto === true, from: time(night.from, DAY, DEFAULT_NIGHT.from), to: time(night.to, DAY, DEFAULT_NIGHT.to), screens: time(night.screens, { min: 5, max: 100 }, DEFAULT_NIGHT.screens), lights: percent(night.lights, DEFAULT_NIGHT.lights), theme: typeof night.theme === 'string' ? night.theme : '',
      ...(isRecord(night.set) ? { set: { on: night.set.on === true, ...(typeof night.set.until === 'number' ? { until: night.set.until } : {}) } } : {}),
    },
    warnings: Object.fromEntries(WARNING_IDS.map((id) => [id, warnings[id] === true])) as Settings['warnings'],
    momentStyle: MOMENT_STYLES.find(([id]) => id === settings.momentStyle)?.[0] ?? 'ring',
    help: Object.fromEntries(HELP_IDS.map((id) => [id, help[id] === true])) as Help,
    media: {
      pages: Object.fromEntries(PAGE_KINDS.map(([id]) => [id, typeof pages[id] === 'boolean' ? pages[id] : DEFAULT_MEDIA.pages[id]])) as MediaChoice['pages'],
      others: media.others === true, programs: (Array.isArray(media.programs) ? media.programs : []).filter((item): item is string => typeof item === 'string' && item !== ''), least: time(media.least, LEAST_RANGE, DEFAULT_MEDIA.least),
    },
    autoProfiles: settings.autoProfiles !== false,
    darkAfter: DARK_AFTER.find((minutes) => minutes === settings.darkAfter) ?? 0, darkLocked: settings.darkLocked === true, saver: readSaver(settings.saver), sparingMotion: settings.sparingMotion === true, restFullScreen: settings.restFullScreen !== false, restBattery: settings.restBattery !== false, themeSet: THEME_SET, halfDayClock: settings.halfDayClock === true,
    holdTime: time(settings.holdTime, HOLD_RANGE, DEFAULT_TIMES.holdTime), doubleTime: time(settings.doubleTime, DOUBLE_RANGE, DEFAULT_TIMES.doubleTime), keepPlace: settings.keepPlace !== false, faderThreshold: time(settings.faderThreshold, THRESHOLD_RANGE, DEFAULT_THRESHOLD),
    obs: {
      enabled: obs.enabled === true, host: typeof obs.host === 'string' && obs.host.trim() ? obs.host : DEFAULT_OBS.host,
      port: typeof obs.port === 'number' && Number.isInteger(obs.port) && obs.port > 0 && obs.port < 65536 ? obs.port : DEFAULT_OBS.port,
    },
    home: { enabled: home.enabled === true, address: typeof home.address === 'string' && home.address.trim() ? home.address : DEFAULT_HOME.address },
    spotify: { clientId: typeof spotify.clientId === 'string' ? spotify.clientId : '' },
    twitch: { clientId: typeof twitch.clientId === 'string' ? twitch.clientId : '' }, streamlabs: { enabled: isRecord(settings.streamlabs) && settings.streamlabs.enabled === true },
    claude: { profiles: claude.profiles === true, assistant: claude.assistant === true, provider: isProvider(claude.provider) ? claude.provider : 'claude', commands: claude.commands === true },
    api: { enabled: api.enabled === true, port: validPort(api.port) ? api.port : DEFAULT_API.port },
    hubs: readHubs(settings.hubs), newsHub: typeof settings.newsHub === 'string' ? settings.newsHub : '',
  };
}

/** Connections, sign-ins and what the modules are set to right now belong to each computer. */
const OWN_SETTINGS = ['autoConnect', 'backgroundExplained', 'modules', 'themeSet', 'obs', 'home', 'spotify', 'twitch', 'streamlabs', 'claude', 'api', 'hubs', 'newsHub'] as const;
export type CommonSettings = Omit<Settings, typeof OWN_SETTINGS[number]>;

/** What is the same on every computer of the user. */
export function commonSettings(settings: Settings): CommonSettings {
  const { set: _, ...night } = settings.night;
  return Object.fromEntries(Object.entries({ ...settings, night }).filter(([name]) => !(OWN_SETTINGS as readonly string[]).includes(name))) as unknown as CommonSettings;
}
/** Settings from another computer, with everything that belongs to this one. */
export function withCommon(settings: Settings, raw: unknown): Settings {
  const read = readSettings({ ...settings, ...(isRecord(raw) ? raw : {}) });
  const own = Object.fromEntries(OWN_SETTINGS.map((name) => [name, settings[name]])) as Pick<Settings, typeof OWN_SETTINGS[number]>;
  return { ...read, ...own, night: { ...read.night, ...(settings.night.set ? { set: settings.night.set } : {}) } };
}

export const saveSettings = (settings: Settings) => write(SETTINGS_KEY, settings);
