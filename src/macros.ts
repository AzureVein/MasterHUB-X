import { lookKey, isMenuSlot } from './dialMenu.ts';
import { ACTIONS, ACTION_TYPES } from './model.ts';
import type { Action, ActionType, Bindings, Gesture, KeyLook, Macro, MacroStep, Profile } from './types.ts';

export const STEP_LIMIT = 50;
/** Seconds. The engine does not wait longer (`LONGEST_WAIT_MS` in crates/action-engine). */
export const WAIT_RANGE = { min: 0.1, max: 600 };

/** Set a volume to a given level instead of following a movement. */
const LEVEL_ACTIONS: ActionType[] = ['volume', 'appVolume', 'microphone'];
export const hasLevel = (type: ActionType) => LEVEL_ACTIONS.includes(type);
/** A macro inside a macro could run forever, and timers and folders belong to a control. The engine knows this as well (`plan_step`). */
export const STEP_ACTIONS = ACTION_TYPES.filter((type) => {
  const { kind, soon, display } = ACTIONS[type];
  return hasLevel(type) || (kind === 'press' && !soon && !display && type !== 'macro' && type !== 'keyFolder');
});

export const newMacro = (id: string, name: string): Macro => ({ id, name, steps: [], onError: 'stop', repeat: 'ignore' });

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
