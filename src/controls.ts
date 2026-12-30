import { isDial } from './units.ts';
import { MENU_LIMIT, hasMenu, setMenuFlag, isMenuSlot, lookKey, menuSlots, nextSlot } from './dialMenu.ts';
import { PAGE_TARGETS, ROOT_PAGE, pageKeys } from './keyPages.ts';
import { ACTIONS, gesturesOf, hasScreen, mapParts, moduleOf } from './model.ts';
import { backLook } from './sides.ts';
import type { Action, Bindings, Gesture, KeyLook, KeyPage, Profile } from './types.ts';

/** A copied control. The profile is there for the folders that the control opens. */
export interface Clip { source: Profile; control: string }

const ANYWHERE = [ROOT_PAGE, ...PAGE_TARGETS.map(([id]) => id)];
const isEmpty = (items: object) => Object.keys(items).length === 0;
const withoutEmpty = <T extends object>(items: Record<string, T | undefined>) => Object.fromEntries(Object.entries(items).filter(([, item]) => item && !isEmpty(item))) as Record<string, T>;

/**
 * Prepares actions for another place. Folders are copied with everything inside, because two keys must not share one,
 * and a page that the other profile does not have is left out.
 */
function adopt(all: Record<string, Bindings>, source: Profile, target: Profile, parent: string, newId: () => string, inside: string[] = []): { bindings: Record<string, Bindings>; pages: KeyPage[] } {
  const pages: KeyPage[] = [];
  const move = (action: Action): Action | undefined => {
    if (action.type === 'page') return ANYWHERE.includes(action.param ?? '') || target.pages.some((page) => page.id === action.param) ? action : undefined;
    if (action.type !== 'keyFolder') return action;
    const folder = source.pages.find((page) => page.id === action.param);
    if (!folder || inside.includes(folder.id)) return undefined;
    const id = newId();
    const contents = adopt(folder.bindings, source, target, id, newId, [...inside, folder.id]);
    pages.push({ ...folder, id, parent, bindings: contents.bindings }, ...contents.pages);
    return { ...action, param: id };
  };
  const bindings = Object.fromEntries(Object.entries(all).map(([control, own]) => [control, Object.fromEntries(Object.entries(own).flatMap(([gesture, action]) => {
    const moved = mapParts(action!, move);
    return moved ? [[gesture, moved]] : [];
  })) as Bindings]));
  return { bindings, pages };
}

/** Pages to add to the target: the copy itself and the folders inside. */
export function copyPage(source: Profile, pageId: string, target: Profile, name: string, newId: () => string): KeyPage[] {
  const page = pageKeys(source, pageId);
  const id = newId();
  const { bindings, pages } = adopt(page.bindings, source, target, id, newId);
  return [{ id, name, bindings, looks: page.looks }, ...pages];
}

/** Looks of the control: its own one and those of the functions of the dial. */
const looksOf = (profile: Profile, control: string) => Object.entries(profile.looks).filter(([key]) => key === control || key.startsWith(`${control}:`));

/** Without a function that turns it over a key has no other side, even if its look is still kept. */
export const isEmptyControl = (profile: Profile, control: string) => isEmpty(profile.bindings[control] ?? {}) && looksOf(profile, control).every(([key]) => key === backLook(control));

/**
 * Puts the copied control in the place of another one. Null when nothing of it works there.
 * What the source cannot have, for example turning when a key is copied to a knob, stays as it was.
 */
export function pasteControl(profile: Profile, control: string, { source, control: from }: Clip, parent: string, newId: () => string): Profile | null {
  const copied = source.bindings[from] ?? {};
  const own = profile.bindings[control] ?? {};
  const fits = (action: Action) => (!ACTIONS[action.type].knobOnly || moduleOf(control) === 'knobs') && (!ACTIONS[action.type].keyOnly || moduleOf(control) === 'keys') && (!ACTIONS[action.type].display || hasScreen(control));
  const place = (gesture: Gesture, action?: Action): Profile | null => {
    if (!action || !fits(action)) return null;
    const { bindings, pages } = adopt({ [control]: { [gesture]: action } }, source, profile, parent, newId);
    if (!bindings[control][gesture]) return null;
    return { ...profile, pages: [...profile.pages, ...pages], bindings: { ...profile.bindings, [control]: { ...own, ...bindings[control] } } };
  };
  // A key becomes one more function of the dial.
  if (!isDial(from) && hasMenu(profile, control)) {
    const slot = nextSlot(own);
    const added = menuSlots(own).length < MENU_LIMIT ? place(slot, copied.press ?? copied.turn) : null;
    const look = source.looks[from];
    return added && look ? { ...added, looks: { ...added.looks, [lookKey(control, slot)]: look } } : added;
  }
  const both = isDial(control) && isDial(from);
  const allowed = (gesture: string) => gesturesOf(control).some(([id]) => id === gesture) || (both && isMenuSlot(gesture));
  const replaced = (gesture: string) => gesturesOf(from).some(([id]) => id === gesture) || both;
  const { bindings, pages } = adopt({ [control]: Object.fromEntries(Object.entries(copied).filter(([gesture, action]) => allowed(gesture) && fits(action!))) }, source, profile, parent, newId);
  const looks = hasScreen(control) && hasScreen(from) ? looksOf(source, from).filter(([key]) => both || key === from || (key === backLook(from) && moduleOf(control) === 'keys')) : [];
  if (isEmpty(bindings[control]) && !looks.length) return null;
  const kept = Object.fromEntries(Object.entries(own).filter(([gesture]) => !replaced(gesture)));
  const cleared = hasScreen(from) && hasScreen(control) ? withoutLooks(profile, control) : profile.looks;
  return {
    ...(both ? setMenuFlag(profile, control, hasMenu(source, from)) : profile), pages: [...profile.pages, ...pages],
    bindings: withoutEmpty({ ...profile.bindings, [control]: { ...kept, ...bindings[control] } as Bindings }),
    looks: { ...cleared, ...Object.fromEntries(looks.map(([key, look]) => [control + key.slice(from.length), look])) },
  };
}

/** Only between screens. `key` tells which function of the dial it is for. */
export function pasteLook(profile: Profile, key: string, { source, control }: Clip, sourceKey = control): Profile | null {
  if (!hasScreen(control) || !hasScreen(key.split(':')[0])) return null;
  const { [key]: _, ...looks } = profile.looks;
  const look: KeyLook | undefined = source.looks[sourceKey];
  return { ...profile, looks: look ? { ...looks, [key]: look } : looks };
}

const withoutLooks = (profile: Profile, control: string) => {
  const gone = looksOf(profile, control).map(([key]) => key);
  return Object.fromEntries(Object.entries(profile.looks).filter(([key]) => !gone.includes(key)));
};

export function clearControl(profile: Profile, control: string): Profile {
  const { [control]: _, ...bindings } = profile.bindings;
  return { ...profile, bindings, looks: withoutLooks(profile, control) };
}

/** Only controls of one kind can change places. The dial is alone. */
export const canSwap = (a: string, b: string) => a !== b && moduleOf(a) === moduleOf(b) && moduleOf(a) !== 'dial';

export function swapControls(profile: Profile, a: string, b: string): Profile {
  return {
    ...profile,
    bindings: withoutEmpty({ ...profile.bindings, [a]: profile.bindings[b], [b]: profile.bindings[a] }),
    looks: withoutEmpty({ ...profile.looks, [a]: profile.looks[b], [b]: profile.looks[a], [backLook(a)]: profile.looks[backLook(b)], [backLook(b)]: profile.looks[backLook(a)] }),
  };
}
