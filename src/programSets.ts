import { currentLanguage } from './i18n.ts';
import { newProfile } from './storage.ts';
import SETS from './programSets.json' with { type: 'json' };
import type { Action, Bindings, Profile } from './types.ts';

/**
 * Functions of popular programs under their names. Each one is a shortcut that the program has by default.
 * The shortcuts come from HubDeck, see THIRD_PARTY_NOTICES.md. The most useful ones are first, because a ready profile takes them.
 */
export interface ProgramSet { id: string; pl: string; en: string; icon: string; exes: string[]; functions: { keys: string; pl: string; en: string; icon: string }[] }
export type ProgramFunction = ProgramSet['functions'][number];
export const PROGRAM_SETS: ProgramSet[] = SETS;

const KEYS = 15;
export const nameOf = ({ pl, en }: { pl: string; en: string }) => currentLanguage() === 'en' ? en : pl;
export const functionAction = (item: ProgramFunction): Action => ({ type: 'keys', param: item.keys, name: nameOf(item), icon: item.icon });

/** Functions of all programs with these words in their name or in the name of the program. */
export function findFunctions(text: string): { set: ProgramSet; item: ProgramFunction }[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return PROGRAM_SETS.flatMap((set) => set.functions.filter((item) => {
    const names = `${nameOf(item)} ${nameOf(set)}`.toLowerCase();
    return words.every((word) => names.includes(word));
  }).map((item) => ({ set, item })));
}

/** Keys with functions of the program. Games get them as from a real keyboard. Everything else is like in the current profile, so that the volume stays where it was. */
export function programProfile(set: ProgramSet, id: string, current: Profile, all: Profile[], game = false): Profile {
  const others = Object.entries(current.bindings).filter(([control]) => !control.startsWith('button-'));
  const keys = set.functions.slice(0, KEYS).map((item, index): [string, Bindings] => [`button-${index + 1}`, { press: { ...functionAction(item), ...(game ? { game: true } : {}) } }]);
  const { orientation, rows, moduleOrder, moduleGap, dialMenu, dialMenus, turns, theme, homeTheme, screens, group } = current;
  return {
    ...newProfile(id, nameOf(set)), ...structuredClone({ orientation, rows, moduleOrder, moduleGap, dialMenu, dialMenus, turns, theme, homeTheme, screens, group }),
    bindings: Object.fromEntries([...structuredClone(others), ...keys]),
    looks: structuredClone(Object.fromEntries(Object.entries(current.looks).filter(([control]) => control.startsWith('dial')))),
    // A program that already has a profile stays with it.
    programs: set.exes.filter((exe) => !all.some(({ programs }) => programs.includes(exe))),
  };
}
