import { isEmptyControl } from './controls.ts';
import { pageKeys, ROOT_PAGE } from './keyPages.ts';
import { programName } from './model.ts';
import { tileOf } from './songTile.ts';
import type { Action, Bindings, Profile } from './types.ts';

const KEEP: Bindings = { hold: { type: 'keepPlace' } };
/** The user has allowed this key to get another place. */
const takesPlaces = ({ press, double, hold }: Bindings = {}) => [press, double, hold].some((action) => action?.type === 'keepPlace');

/** Where the user is, as the application reads it from the window in front. */
export type FrontPlace = { kind: 'page'; address: string; title: string } | { kind: 'folder'; path: string } | { kind: 'program'; start: string; name: string };

/** What brings the user back to this place. */
export function keptAction(place: FrontPlace): Action {
  switch (place.kind) {
    case 'page': return { type: 'web', param: place.address, ...(place.title ? { name: place.title } : {}), running: true };
    case 'folder': return { type: 'folder', param: place.path, name: place.path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || place.path };
    case 'program': return { type: 'app', param: place.start, name: place.name || programName(place.start), running: true };
  }
}

/** Holding a key without anything on it keeps the place. Only the engine gets this: the user has not put it there. */
export function withKeeping(view: Profile, keys: string[]): Profile {
  const free = keys.filter((control) => isEmptyControl(view, control) && !tileOf(view, control));
  return free.length ? { ...view, bindings: { ...view.bindings, ...Object.fromEntries(free.map((control) => [control, KEEP])) } } : view;
}

/** On an empty key, or instead of what a press does when the key has the function that keeps places. Null when the key has got something else in the meantime. */
export function keepOn(profile: Profile, pageId: string, control: string, action: Action): Profile | null {
  const keys = pageKeys(profile, pageId);
  const own = keys.bindings[control];
  if (!takesPlaces(own) && !isEmptyControl({ ...profile, ...keys }, control)) return null;
  const changed: Bindings = { ...own, press: action };
  if (pageId === ROOT_PAGE) return { ...profile, bindings: { ...profile.bindings, [control]: changed } };
  return { ...profile, pages: profile.pages.map((page) => page.id === pageId ? { ...page, bindings: { ...page.bindings, [control]: changed } } : page) };
}
