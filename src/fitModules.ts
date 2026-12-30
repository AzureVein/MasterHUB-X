import { MENU_LIMIT, hasMenu, menuSlots, nextSlot, setDialMenu } from './dialMenu.ts';
import { t } from './i18n.ts';
import { changesTurn, freeTurnSlot, turnSlots } from './knobTurns.ts';
import { ROOT_PAGE } from './keyPages.ts';
import { ACTIONS } from './model.ts';
import type { Action, Bindings, ModuleId, Profile } from './types.ts';

/**
 * Fits a profile to the modules that the user has. The rules come from `presets.rs` of HubDeck
 * (https://github.com/Przemotar/hubdeck, MIT license, see THIRD_PARTY_NOTICES.md).
 */

const KEYS = 15;
const KNOBS = ['knob-1', 'knob-2', 'knob-3'];
/** In the order of importance. */
const LOST: [ModuleId, string[]][] = [
  ['dial', ['dial']], ['faders', ['fader-1', 'fader-2', 'fader-3', 'fader-4', 'fader-5']], ['knobs', KNOBS], ['roller', ['roller-1', 'roller-2']],
];

export interface Moved { action: Action; from: string; /** Controls that do it now. */ to: string[] }

export const sameJob = (a: Action | undefined, b: Action) => a?.type === b.type && (a.param ?? '') === (b.param ?? '');
const does = (bindings: Bindings | undefined, action: Action) => Object.values(bindings ?? {}).some((own) => sameJob(own, action));

const turnsOf = (profile: Profile, control: string): Action[] => {
  const own = profile.bindings[control] ?? {};
  const slots = hasMenu(profile, control) ? menuSlots(own) : turnSlots(own);
  return slots.map((slot) => own[slot]!).filter(({ type }) => ACTIONS[type].kind === 'turn');
};

/** One more function of the dial. The second one makes a list of them. */
function onDial(profile: Profile, action: Action): Profile | null {
  const own = profile.bindings.dial ?? {};
  if (!profile.dialMenu && !own.turn) return { ...profile, bindings: { ...profile.bindings, dial: { ...own, turn: action } } };
  const listed = profile.dialMenu ? profile : setDialMenu(profile, true);
  const dial = listed.bindings.dial ?? {};
  if (menuSlots(dial).length >= MENU_LIMIT) return null;
  return { ...listed, bindings: { ...listed.bindings, dial: { ...dial, [nextSlot(dial)]: action } } };
}

/** One more function of a knob. Something has to go from one to the next. */
function onKnob(profile: Profile, control: string, action: Action): Profile | null {
  const own = profile.bindings[control] ?? {};
  const slot = freeTurnSlot(own);
  if (!slot) return null;
  const free = (['press', 'double', 'hold'] as const).find((gesture) => !own[gesture]);
  const next: Bindings = slot !== 'turn' && !changesTurn(own) && free ? { [free]: { type: 'nextTurn' } } as Bindings : {};
  if (slot !== 'turn' && !changesTurn(own) && !free) return null;
  return { ...profile, bindings: { ...profile.bindings, [control]: { ...own, ...next, [slot]: action } } };
}

/** The volume of the computer has keys of its own. */
function onKeys(profile: Profile, action: Action): { profile: Profile; to: string[] } | null {
  if (action.type !== 'volume' || (action.param && action.param !== 'Cały system')) return null;
  const keys: Action[] = [{ type: 'keys', param: 'VolumeUp', name: t('Głośniej'), icon: 'plus' }, { type: 'keys', param: 'VolumeDown', name: t('Ciszej'), icon: 'minus' }];
  if (Object.entries(profile.bindings).some(([control, own]) => control.startsWith('button-') && does(own, keys[0]))) return { profile, to: [] };
  const free = Array.from({ length: KEYS }, (_, index) => `button-${index + 1}`).filter((control) => !Object.keys(profile.bindings[control] ?? {}).length && !Object.keys(profile.looks[control] ?? {}).length);
  if (free.length < keys.length) return null;
  const to = free.slice(0, keys.length);
  return { profile: { ...profile, bindings: { ...profile.bindings, ...Object.fromEntries(to.map((control, index) => [control, { press: keys[index] }])) } }, to };
}

/**
 * What the missing modules turn goes also to those that are here. Everything stays in its own place as well, so a module connected later works at once.
 * The second time nothing changes. `left` has found no place.
 */
export function fitProfile(profile: Profile, owned: ModuleId[]): { profile: Profile; moved: Moved[]; left: Action[] } {
  const has = (kind: ModuleId) => owned.includes(kind);
  const here = [...(has('dial') ? ['dial'] : []), ...(has('knobs') ? KNOBS : []), ...(has('faders') ? LOST[1][1] : []), ...(has('roller') ? LOST[3][1] : [])];
  const moved: Moved[] = [];
  const left: Action[] = [];
  let next = profile;
  let knob = 0;
  for (const [kind, controls] of LOST) {
    if (has(kind)) continue;
    for (const from of controls) for (const action of turnsOf(profile, from)) {
      if (here.some((control) => turnsOf(next, control).some((own) => sameJob(own, action)))) continue;
      const copy = { ...action };
      let fitted: { profile: Profile; to: string[] } | null = null;
      if (kind !== 'knobs' && has('knobs')) {
        // The dial belongs to the first knob. The others take turns.
        const order = kind === 'dial' ? KNOBS : KNOBS.map((_, index) => KNOBS[(knob + index) % KNOBS.length]);
        for (const control of order) {
          const changed = onKnob(next, control, copy);
          if (!changed) continue;
          fitted = { profile: changed, to: [control] };
          if (kind !== 'dial') knob += 1;
          break;
        }
      }
      if (!fitted && kind !== 'dial' && has('dial')) { const changed = onDial(next, copy); if (changed) fitted = { profile: changed, to: ['dial'] }; }
      if (!fitted && has('keys')) fitted = onKeys(next, copy);
      if (!fitted) { if (!left.some((own) => sameJob(own, action))) left.push(action); continue; }
      // The volume may have its keys already.
      if (!fitted.to.length) continue;
      next = fitted.profile;
      moved.push({ action, from, to: fitted.to });
    }
  }
  return { profile: next, moved, left };
}

/** Free keys of one page. */
export function freeKeys(profile: Profile, pageId: string, back?: string): string[] {
  const { bindings, looks }: Pick<Profile, 'bindings' | 'looks'> = profile.pages.find(({ id }) => id === pageId) ?? (pageId === ROOT_PAGE ? profile : { bindings: {}, looks: {} });
  return Array.from({ length: KEYS }, (_, index) => `button-${index + 1}`).filter((control) => control !== back && !Object.keys(bindings[control] ?? {}).length && !Object.keys(looks[control] ?? {}).length);
}
