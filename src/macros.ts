import { lookKey, isMenuSlot } from './dialMenu.ts';
import { ACTIONS, ACTION_TYPES } from './model.ts';
import type { Action, ActionType, Bindings, Gesture, InputEvent, KeyLook, Macro, MacroStep, Profile } from './types.ts';

export const STEP_LIMIT = 50;
/** Seconds. The engine does not wait longer (`LONGEST_WAIT_MS` in crates/action-engine). */
export const WAIT_RANGE = { min: 0.1, max: 600 };

/** Milliseconds. The engine keeps the same limits (`GAP_RANGE_MS`). */
export const EVENT_GAP = { min: 1, max: 60000 };
export const DEFAULT_GAP = 10;
export const TIMES_RANGE = { min: 2, max: 9999 };
/** The same limit is in crates/action-executor-windows/src/record.rs. */
const EVENT_LIMIT = 3000;

/** Set a volume to a given level instead of following a movement. */
const LEVEL_ACTIONS: ActionType[] = ['volume', 'appVolume', 'microphone'];
export const hasLevel = (type: ActionType) => LEVEL_ACTIONS.includes(type);
/** A macro inside a macro could run forever, and timers and folders belong to a control. The engine knows this as well (`plan_step`). */
export const STEP_ACTIONS = ACTION_TYPES.filter((type) => {
  const { kind, soon, display } = ACTIONS[type];
  return hasLevel(type) || (kind === 'press' && !soon && !display && type !== 'macro' && type !== 'keyFolder');
});

export const newMacro = (id: string, name: string): Macro => ({ id, name, steps: [], onError: 'stop', repeat: 'ignore', times: 1 });

export function newStep(type: ActionType | 'wait'): MacroStep {
  if (type === 'wait') return { wait: 1000 };
  const param = type === 'page' ? 'next' : ACTIONS[type].param?.options?.[0];
  return { action: { type, ...(param ? { param } : {}) }, ...(hasLevel(type) ? { level: 50 } : {}) };
}

export function moveStep(steps: MacroStep[], index: number, by: 1 | -1): MacroStep[] {
  const next = [...steps];
  if (!next[index + by]) return steps;
  [next[index], next[index + by]] = [next[index + by], next[index]];
  return next;
}

/** Milliseconds, or null when the text is not a time that a macro can wait. Accepts a decimal comma. */
export function readWait(text: string): number | null {
  const seconds = Number(text.trim().replace(',', '.'));
  return text.trim() && seconds >= WAIT_RANGE.min && seconds <= WAIT_RANGE.max ? Math.round(seconds * 1000) : null;
}

/** A whole number from the range, or null. */
export function readWhole(text: string, { min, max }: { min: number; max: number }): number | null {
  const value = Number(text.trim());
  return text.trim() && Number.isInteger(value) && value >= min && value <= max ? value : null;
}

const BUTTONS = ['left', 'right', 'middle', 'x1', 'x2'];
const whole = (value: unknown, min: number, max: number): value is number => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
const LARGEST = 2 ** 31 - 1;

/** One wrong event would make the engine reject all macros, and a missing one could leave a key held down. So it is everything or null. */
export function readEvents(raw: unknown): InputEvent[] | null {
  if (!Array.isArray(raw) || raw.length > EVENT_LIMIT) return null;
  const events = raw.map((item): InputEvent | null => {
    if (typeof item !== 'object' || item === null || !whole(item.after, 0, LARGEST)) return null;
    const { after, key, scan, button, wheel, x, y } = item;
    const up = item.up === true ? { up: true as const } : {};
    if (whole(key, 1, 255) && whole(scan, 0, 65535)) return { after, key, scan, ...(item.extended === true ? { extended: true as const } : {}), ...up };
    if (!whole(x, -LARGEST, LARGEST) || !whole(y, -LARGEST, LARGEST)) return null;
    if (BUTTONS.includes(button)) return { after, button, x, y, ...up };
    return whole(wheel, -LARGEST, LARGEST) ? { after, wheel, ...(item.horizontal === true ? { horizontal: true as const } : {}), x, y } : null;
  });
  return events.every((event) => event !== null) ? events : null;
}

/** What a recording contains. A held key repeats its press, but counts once. */
export function recordingSummary(events: InputEvent[], gap: number | null): { keys: number; clicks: number; wheel: number; ms: number } {
  return {
    keys: events.filter((event) => 'key' in event && event.up).length,
    clicks: events.filter((event) => 'button' in event && event.up).length,
    wheel: events.filter((event) => 'wheel' in event).length,
    ms: gap === null ? events.reduce((sum, { after }) => sum + after, 0) : gap * Math.max(0, events.length - 1),
  };
}

const starts = (action: Action | undefined, id: string) => action?.type === 'macro' && action.param === id;

export interface MacroUse { profile: string; control: string }
/** Controls that start the macro, each once. */
export function macroUses(profiles: Profile[], id: string): MacroUse[] {
  return profiles.flatMap((profile) => {
    const controls = [profile.bindings, ...profile.pages.map((page) => page.bindings)]
      .flatMap((all) => Object.entries(all).filter(([, bindings]) => Object.values(bindings).some((action) => starts(action, id))).map(([control]) => control));
    return [...new Set(controls)].map((control) => ({ profile: profile.name, control }));
  });
}

/** Removes every action that starts the macro. */
export function withoutMacro(profile: Profile, id: string): Profile {
  const clean = <T extends { bindings: Record<string, Bindings>; looks: Record<string, KeyLook> }>(item: T): T => {
    const looks = { ...item.looks };
    const bindings = Object.fromEntries(Object.entries(item.bindings).map(([control, own]) => [control, Object.fromEntries(Object.entries(own).filter(([gesture, action]) => {
      if (!starts(action, id)) return true;
      // A new function in the same place would get the look of the old one.
      if (isMenuSlot(gesture)) delete looks[lookKey(control, gesture as Gesture)];
      return false;
    })) as Bindings]));
    return { ...item, bindings, looks };
  };
  return { ...clean(profile), pages: profile.pages.map(clean) };
}
