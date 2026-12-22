import { ACTIONS, DEFAULT_ORDER, gestureFor, gesturesOf } from './model.ts';
import { isMenuSlot } from './dialMenu.ts';
import { ROOT_PAGE } from './keyPages.ts';
import { EFFECT, LIGHT_IDS, fits } from './light.ts';
import type { Action, ActionType, Bindings, Gesture, KeyLook, KeyPage, Light, ModuleId, Profile } from './types.ts';

const PROFILES_KEY = 'masterhubx.profiles.v2';
const ACTIVE_KEY = 'masterhubx.activeProfile.v1';
const SETTINGS_KEY = 'masterhubx.settings.v1';
// Written by 0.6 and older. Only read here, never changed, so going back to 0.6 stays possible.
const OLD_PROFILES_KEY = 'masterhubx.profiles.v1';
const OLD_LABELS_KEY = 'masterhubx.controlLabels.v1';

export const DEFAULT_GAP = 18;
export const GAP_RANGE = { min: 8, max: 44 };

export interface Settings {
  autoConnect: boolean;
  /** Milliseconds. */
  holdTime: number;
  doubleTime: number;
}
export const HOLD_RANGE = { min: 200, max: 2000 };
export const DOUBLE_RANGE = { min: 150, max: 1000 };
export const DEFAULT_TIMES = { holdTime: 500, doubleTime: 300 };

export function newProfile(id: string, name: string): Profile {
  return {
    id, name, orientation: 'landscape', rows: 2, moduleOrder: [...DEFAULT_ORDER], moduleGap: DEFAULT_GAP,
    bindings: {}, looks: {}, pages: [], dialMenu: false, lights: {}, screens: {}, createdAt: Date.now(),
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
    orientation: raw.orientation === 'portrait' ? 'portrait' : 'landscape',
    rows: raw.rows === 1 ? 1 : 2,
    moduleOrder: readOrder(raw.moduleOrder),
    moduleGap: raw.moduleGap != null && Number.isFinite(gap) ? Math.min(GAP_RANGE.max, Math.max(GAP_RANGE.min, gap)) : DEFAULT_GAP,
    createdAt: Number.isFinite(raw.createdAt) ? Number(raw.createdAt) : Date.now(),
  };
}

function readControls(raw: Record<string, unknown>): Pick<KeyPage, 'bindings' | 'looks'> {
  const result: Pick<KeyPage, 'bindings' | 'looks'> = { bindings: {}, looks: {} };
  for (const [control, stored] of Object.entries(isRecord(raw.bindings) ? raw.bindings : {})) {
    if (!isRecord(stored)) continue;
    const bindings: Bindings = {};
    const slots = control === 'dial' ? Object.keys(stored).filter(isMenuSlot) : [];
    for (const gesture of [...gesturesOf(control).map(([id]) => id), ...slots]) {
      const action = stored[gesture];
      if (!isRecord(action) || !Object.hasOwn(ACTIONS, String(action.type))) continue;
      bindings[gesture] = { type: action.type as ActionType, ...(typeof action.param === 'string' ? { param: action.param } : {}) };
    }
    result.bindings[control] = bindings;
  }
  for (const [control, stored] of Object.entries(isRecord(raw.looks) ? raw.looks : {})) {
    if (!isRecord(stored)) continue;
    const look: KeyLook = {};
    if (typeof stored.label === 'string') look.label = stored.label;
    if (typeof stored.color === 'string') look.color = stored.color;
    if (typeof stored.image === 'string' && stored.image.startsWith('data:image/')) look.image = stored.image;
    result.looks[control] = look;
  }
  return result;
}

const percent = (value: unknown, fallback: number) => typeof value === 'number' && value >= 0 && value <= 100 ? Math.round(value) : fallback;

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

function readProfile(raw: unknown): Profile | null {
  if (!isRecord(raw)) return null;
  const profile = readCommon(raw);
  if (!profile) return null;
  Object.assign(profile, readControls(raw), { dialMenu: raw.dialMenu === true });
  for (const page of Array.isArray(raw.pages) ? raw.pages : []) {
    if (isRecord(page) && typeof page.id === 'string' && typeof page.name === 'string') profile.pages.push({ id: page.id, name: page.name, ...(typeof page.parent === 'string' ? { parent: page.parent } : {}), ...readControls(page) });
  }
  for (const page of profile.pages) if (page.parent && !profile.pages.some((item) => item.id === page.parent)) page.parent = ROOT_PAGE;
  const lights = isRecord(raw.lights) ? raw.lights : {};
  for (const id of LIGHT_IDS) {
    // 0.9 had one light for a whole module: `knobs`, `faders`.
    const light = readLight(lights[id] ?? lights[`${id.split('-')[0]}s`]);
    if (light && fits(light.effect, id)) profile.lights[id] = light;
  }
  for (const device of ['keys', 'dial'] as const) {
    if (isRecord(raw.screens) && typeof raw.screens[device] === 'number') profile.screens[device] = percent(raw.screens[device], 80);
  }
  return profile;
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

function read(key: string): unknown {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; }
}

/** Returns false when the storage is full or disabled. */
function write(key: string, value: string): boolean {
  try { localStorage.setItem(key, value); return true; } catch { return false; }
}

export function loadProfiles(): { profiles: Profile[]; activeId: string; skipped: number } {
  const stored = read(PROFILES_KEY);
  let profiles = (Array.isArray(stored) ? stored : []).map(readProfile).filter((profile): profile is Profile => profile !== null);
  let skipped = 0;
  if (!profiles.length) ({ profiles, skipped } = migrateOldProfiles(read(OLD_PROFILES_KEY), read(OLD_LABELS_KEY)));
  if (!profiles.length) profiles = [{ ...newProfile('production', 'Produkcja'), bindings: { 'button-2': { press: { type: 'play' } } } }];
  let activeId: string | null = null;
  try { activeId = localStorage.getItem(ACTIVE_KEY); } catch { /* storage may be disabled */ }
  return { profiles, activeId: profiles.find((profile) => profile.id === activeId)?.id ?? profiles[0].id, skipped };
}

export function saveProfiles(profiles: Profile[], activeId: string): boolean {
  const saved = write(PROFILES_KEY, JSON.stringify(profiles));
  return write(ACTIVE_KEY, activeId) && saved;
}

export function loadSettings(): Settings {
  const stored = read(SETTINGS_KEY);
  const settings = isRecord(stored) ? stored : {};
  const time = (value: unknown, { min, max }: { min: number; max: number }, fallback: number) => typeof value === 'number' && value >= min && value <= max ? value : fallback;
  return {
    autoConnect: settings.autoConnect === true,
    holdTime: time(settings.holdTime, HOLD_RANGE, DEFAULT_TIMES.holdTime), doubleTime: time(settings.doubleTime, DOUBLE_RANGE, DEFAULT_TIMES.doubleTime),
  };
}

export const saveSettings = (settings: Settings) => write(SETTINGS_KEY, JSON.stringify(settings));
