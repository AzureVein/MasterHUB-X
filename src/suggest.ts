import { sameJob } from './fitModules.ts';
import { KNOWN_GAMES } from './games.ts';
import { ACTIONS } from './model.ts';
import { CALL, titleOf } from './programProfiles.ts';
import { PROGRAM_SETS, functionAction } from './programSets.ts';
import { partOf } from './units.ts';
import type { Action, ModuleId, Profile } from './types.ts';

/**
 * What a free control could do: first the functions of the programs of this profile, then those that are useful everywhere.
 * The idea and the order come from `suggest.rs` of HubDeck (https://github.com/Przemotar/hubdeck, MIT license, see THIRD_PARTY_NOTICES.md).
 */
const MOST = 6;

const GENERAL: Record<ModuleId, Action[]> = {
  keys: [
    { type: 'play' }, { type: 'next' }, { type: 'previous' }, { type: 'mute', param: 'Przełącz' }, { type: 'screenshot', param: 'Wybrany fragment' }, { type: 'windows' }, { type: 'clips' },
    { type: 'desktop', param: 'Pokaż pulpit' }, { type: 'song' }, { type: 'timer', param: '5' }, { type: 'lock' }, { type: 'nightMode', param: 'Przełącz' },
  ],
  dial: [{ type: 'volume', param: 'Cały system' }, { type: 'volume', param: 'Aktywny program' }, { type: 'song' }, { type: 'play' }, { type: 'brightness', param: 'Wszystkie ekrany' }, { type: 'pageTurn' }, { type: 'scroll', param: 'W pionie' }],
  knobs: [{ type: 'volume', param: 'Cały system' }, { type: 'volume', param: 'Aktywny program' }, { type: 'microphone' }, { type: 'brightness', param: 'Wszystkie ekrany' }, { type: 'mute', param: 'Przełącz' }, { type: 'play' }, { type: 'zoom' }, { type: 'pageTurn' }],
  faders: [{ type: 'volume', param: 'Cały system' }, { type: 'volume', param: 'Aktywny program' }, { type: 'otherVolume' }, { type: 'microphone' }, { type: 'brightness', param: 'Wszystkie ekrany' }],
  roller: [{ type: 'scroll', param: 'W pionie' }, { type: 'scroll', param: 'W poziomie' }, { type: 'zoom' }, { type: 'volume', param: 'Cały system' }, { type: 'turnDesktop' }],
};
/** During a call the microphone comes first. */
const TALK: Partial<Record<ModuleId, Action[]>> = { keys: [{ type: 'mute', param: 'Przełącz' }, { type: 'mute', param: 'Mów, gdy trzymasz' }, { type: 'away' }], knobs: [{ type: 'microphone' }], faders: [{ type: 'microphone' }] };

/** The page and everything else of the profile. */
const actionsOf = ({ bindings, pages }: Profile) => [bindings, ...pages.map((page) => page.bindings)].flatMap((all) => Object.values(all)).flatMap((own) => Object.values(own));
const isShortcut = ({ type, param = '' }: Action, keys: string) => type === 'keys' && param.replace(/\s/g, '').toLowerCase() === keys.replace(/\s/g, '').toLowerCase();

/** `fits` tells which functions this place can have. */
export function suggestions(profile: Profile, control: string, fits: (type: Action['type']) => boolean, most = MOST): Action[] {
  const kind = partOf(control)?.kind;
  if (!kind) return [];
  const programs = profile.programs.filter((key) => key !== CALL && titleOf(key) === null);
  const known = programs.flatMap((program) => {
    const game = KNOWN_GAMES.find(({ exes }) => exes.includes(program));
    const set = game ?? PROGRAM_SETS.find(({ exes }) => exes.includes(program));
    return set?.functions.map((item): Action => ({ ...functionAction(item), ...(game ? { game: true } : {}) })) ?? [];
  });
  const wanted: Action[] = [...(profile.programs.includes(CALL) ? TALK[kind] ?? [] : []), ...(kind === 'keys' ? known : []), ...GENERAL[kind]];
  const used = actionsOf(profile);
  const found: Action[] = [];
  for (const action of wanted) {
    if (found.length === most) break;
    if (!fits(action.type) || (ACTIONS[action.type].keyOnly && kind !== 'keys')) continue;
    if ([...used, ...found].some((own) => own && (action.type === 'keys' ? isShortcut(own, action.param!) : sameJob(own, action)))) continue;
    found.push(action);
  }
  return found;
}

/** Puts them on the given keys, each only once. */
export function fillKeys(profile: Profile, keys: string[]): Record<string, Action> {
  const ready = suggestions(profile, 'button-1', (type) => ACTIONS[type].kind === 'press', keys.length);
  return Object.fromEntries(ready.map((action, index) => [keys[index], action]));
}
