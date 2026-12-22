import type { Bindings, KeyLook, KeyPage, Profile } from './types.ts';

/** The first page of the keys. It is stored in the profile itself. */
export const ROOT_PAGE = 'root';
export const PAGE_TARGETS: [string, string][] = [['next', 'Następna strona'], ['previous', 'Poprzednia strona']];

const isKey = (control: string) => control.startsWith('button-');
const pick = <T>(items: Record<string, T>, wanted: (control: string) => boolean): Record<string, T> => Object.fromEntries(Object.entries(items).filter(([control]) => wanted(control)));
const others = (control: string) => !isKey(control);

/** The profile as it works while the page is open. Only the keys have pages. */
export function viewPage(profile: Profile, pageId: string): Profile {
  const page = profile.pages.find((item) => item.id === pageId);
  if (!page) return profile;
  return { ...profile, bindings: { ...pick(profile.bindings, others), ...page.bindings }, looks: { ...pick(profile.looks, others), ...page.looks } };
}

/** Puts a changed view back into the profile. */
export function storePage(profile: Profile, pageId: string, view: Profile): Profile {
  if (!profile.pages.some((item) => item.id === pageId)) return view;
  const merge = <T>(root: Record<string, T>, changed: Record<string, T>) => ({ ...pick(root, isKey), ...pick(changed, others) });
  return {
    ...view,
    bindings: merge<Bindings>(profile.bindings, view.bindings),
    looks: merge<KeyLook>(profile.looks, view.looks),
    pages: view.pages.map((page) => page.id === pageId ? { ...page, bindings: pick(view.bindings, isKey), looks: pick(view.looks, isKey) } : page),
  };
}

/** The first key of a new page leads back. */
export function newPage(id: string, name: string): KeyPage {
  return { id, name, bindings: { 'button-1': { press: { type: 'page', param: ROOT_PAGE } } }, looks: {} };
}

/** Removes the page together with the actions that open it. */
export function removePage(profile: Profile, pageId: string): Profile {
  const clean = (all: Record<string, Bindings>) => Object.fromEntries(Object.entries(all).map(([control, bindings]) => [
    control, Object.fromEntries(Object.entries(bindings).filter(([, action]) => action.type !== 'page' || action.param !== pageId)) as Bindings,
  ]));
  return {
    ...profile, bindings: clean(profile.bindings),
    pages: profile.pages.filter((page) => page.id !== pageId).map((page) => ({ ...page, bindings: clean(page.bindings) })),
  };
}

/** The page an action leads to, or null when it does not exist any more. */
export function targetPage(profile: Profile, current: string, target: string): string | null {
  const ids = [ROOT_PAGE, ...profile.pages.map((page) => page.id)];
  const step = target === 'next' ? 1 : target === 'previous' ? -1 : 0;
  if (step) return ids[(Math.max(0, ids.indexOf(current)) + step + ids.length) % ids.length];
  return ids.includes(target) ? target : null;
}

export function pageName(profile: Profile, id: string): string | undefined {
  if (id === ROOT_PAGE) return 'Główna';
  return PAGE_TARGETS.find(([target]) => target === id)?.[1].split(' ')[0] ?? profile.pages.find((page) => page.id === id)?.name;
}
