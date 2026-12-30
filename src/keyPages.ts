import type { Action, Bindings, KeyLook, KeyPage, Macro, Profile, Rule } from './types.ts';
import { turnOf } from './orientation.ts';
import { mapParts, partsOf } from './model.ts';
import { t } from './i18n.ts';

/** The first page of the keys. It is stored in the profile itself. */
export const ROOT_PAGE = 'root';
export const PARENT_PAGE = 'parent';
/** Targets that depend on the open page: value, name in the list, caption on a key. */
export const PAGE_TARGETS: [string, string, string][] = [['next', 'Następna strona', 'Następna'], ['previous', 'Poprzednia strona', 'Poprzednia'], [PARENT_PAGE, 'Poziom wyżej', 'Wróć']];

const isKey = (control: string) => control.startsWith('button-');
const pick = <T>(items: Record<string, T>, wanted: (control: string) => boolean): Record<string, T> => Object.fromEntries(Object.entries(items).filter(([control]) => wanted(control)));
const others = (control: string) => !isKey(control);

const isFolder = (page: KeyPage) => page.parent !== undefined;
/** Pages that are not folders. */
export const topPages = (profile: Profile): KeyPage[] => profile.pages.filter((page) => !isFolder(page));

/** The key in the upper left corner for each turn of the module. */
const UPPER_LEFT: Record<number, string> = { 0: 'button-1', 90: 'button-11', 180: 'button-15', 270: 'button-5' };

/** The key that leads out of the open folder: the upper left one, also when the modules stand on their side. */
export function backKey(profile: Profile, pageId: string): string | null {
  const page = profile.pages.find((item) => item.id === pageId);
  if (!page || !isFolder(page)) return null;
  return UPPER_LEFT[turnOf(profile, 'keys')] ?? 'button-1';
}

/** From the first page or a page of its own down to the given one. */
export function pagePath(profile: Profile, pageId: string): string[] {
  const path: string[] = [];
  for (let id: string | undefined = pageId; id && !path.includes(id); id = profile.pages.find((page) => page.id === id)?.parent) path.unshift(id);
  return path;
}

/** The profile as it works while the page is open. Only the keys have pages. */
export function viewPage(profile: Profile, pageId: string): Profile {
  const page = profile.pages.find((item) => item.id === pageId);
  if (!page) return profile;
  const view = { ...profile, bindings: { ...pick(profile.bindings, others), ...page.bindings }, looks: { ...pick(profile.looks, others), ...page.looks } };
  // Added here and not stored, so that the way back cannot be lost.
  const back = backKey(profile, pageId);
  if (back) {
    view.bindings[back] = { press: { type: 'page', param: PARENT_PAGE } };
    delete view.looks[back];
  }
  return view;
}

/** The keys alone, of any page. */
export function pageKeys(profile: Profile, pageId: string): Pick<KeyPage, 'bindings' | 'looks'> {
  const { bindings, looks } = profile.pages.find((page) => page.id === pageId) ?? profile;
  return { bindings: pick(bindings, isKey), looks: pick(looks, isKey) };
}

/** Puts a changed view back into the profile. */
export function storePage(profile: Profile, pageId: string, view: Profile): Profile {
  if (!profile.pages.some((item) => item.id === pageId)) return view;
  const merge = <T>(root: Record<string, T>, changed: Record<string, T>) => ({ ...pick(root, isKey), ...pick(changed, others) });
  const back = backKey(profile, pageId);
  /** Keys of the open page. What the way back covers stays as it was. */
  const keys = <T>(changed: Record<string, T>, stored: Record<string, T>) => ({ ...pick(changed, (control) => isKey(control) && control !== back), ...pick(stored, (control) => control === back) });
  return {
    ...view,
    bindings: merge<Bindings>(profile.bindings, view.bindings),
    looks: merge<KeyLook>(profile.looks, view.looks),
    pages: view.pages.map((page) => page.id === pageId ? { ...page, bindings: keys(view.bindings, page.bindings), looks: keys(view.looks, page.looks) } : page),
  };
}

/** The first key of a new page leads back. */
export function newPage(id: string, name: string): KeyPage {
  return { id, name, bindings: { 'button-1': { press: { type: 'page', param: ROOT_PAGE } } }, looks: {} };
}

export const newFolder = (id: string, name: string, parent: string): KeyPage => ({ id, name, parent, bindings: {}, looks: {} });

const opens = (action?: Action) => action?.type === 'page' || action?.type === 'keyFolder' ? action.param : undefined;

/** A page together with its profile. Macros and rules work in every profile, so a page alone would not be enough for them. */
export const placeTarget = (profileId: string, pageId: string) => `${profileId}/${pageId}`;
const placeParts = (target: string): [string, string] | null => { const cut = target.indexOf('/'); return cut < 0 ? null : [target.slice(0, cut), target.slice(cut + 1)]; };

export function findPlace(profiles: Profile[], target: string): { profile: Profile; pageId: string } | null {
  const [profileId, pageId] = placeParts(target) ?? [];
  const profile = profiles.find(({ id }) => id === profileId);
  return profile && pageId && (pageId === ROOT_PAGE || profile.pages.some(({ id }) => id === pageId)) ? { profile, pageId } : null;
}

/** The same page after its profile has got another id. */
export function movedTarget(target: string, ids: ReadonlyMap<string, string>): string {
  const [profileId, pageId] = placeParts(target) ?? [];
  const id = profileId === undefined ? undefined : ids.get(profileId);
  return id === undefined ? target : placeTarget(id, pageId!);
}

/** With the names of the folders that lead to it. */
export const pageRoute = (profile: Profile, pageId: string) => pagePath(profile, pageId).map((id) => pageName(profile, id) || t('Folder')).join(' › ');

const stepActions = (macros: Macro[]) => macros.flatMap(({ steps }) => steps.flatMap((step) => 'action' in step ? [step.action] : []));
/** Pages of the profile that a macro or a rule opens. */
export function openedElsewhere(profileId: string, macros: Macro[], rules: Rule[] = []): string[] {
  return [...stepActions(macros), ...rules.flatMap(({ action }) => action ? [action] : [])].flatMap((action) => {
    const [owner, pageId] = (action.type === 'page' && placeParts(action.param ?? '')) || [];
    return owner === profileId ? [pageId!] : [];
  });
}

/** The page of this profile that the macro opens first. */
export const macroPage = (profile: Profile, macro?: Macro): string | null =>
  macro ? openedElsewhere(profile.id, [macro]).find((id) => id === ROOT_PAGE || profile.pages.some((page) => page.id === id)) ?? null : null;

/** Removes folders that nothing opens any more, with everything inside. `kept` are opened from outside of the profile. */
export function pruneFolders(profile: Profile, kept: string[] = []): Profile {
  const roots = profile.pages.filter((page) => !isFolder(page) || kept.includes(page.id));
  const reached = new Set(roots.map((page) => page.id));
  const waiting: Record<string, Bindings>[] = [profile.bindings, ...roots.map((page) => page.bindings)];
  for (let bindings = waiting.pop(); bindings; bindings = waiting.pop()) {
    for (const action of Object.values(bindings).flatMap((item) => Object.values(item)).flatMap(partsOf)) {
      const page = profile.pages.find((item) => item.id === opens(action));
      if (!page || reached.has(page.id)) continue;
      reached.add(page.id);
      waiting.push(page.bindings);
    }
  }
  if (reached.size === profile.pages.length) return profile;
  const pages = profile.pages.filter((page) => reached.has(page.id));
  return { ...profile, pages: pages.map((page) => page.parent && page.parent !== ROOT_PAGE && !reached.has(page.parent) ? { ...page, parent: ROOT_PAGE } : page) };
}

/** Puts a page before another one, or at the end. The first page always stays first, and folders have no order. */
export function movePage(profile: Profile, id: string, before?: string): Profile {
  const page = profile.pages.find((item) => item.id === id);
  if (!page || isFolder(page) || id === before) return profile;
  const pages = profile.pages.filter((item) => item !== page);
  const at = pages.findIndex((item) => item.id === before);
  pages.splice(at < 0 ? pages.length : at, 0, page);
  return pages.every((item, index) => item === profile.pages[index]) ? profile : { ...profile, pages };
}

/** Removes the page together with the actions that open it and the folders inside. */
export function removePage(profile: Profile, pageId: string, kept: string[] = []): Profile {
  const clean = (all: Record<string, Bindings>) => Object.fromEntries(Object.entries(all).map(([control, bindings]) => [
    control, Object.fromEntries(Object.entries(bindings).flatMap(([gesture, action]) => {
      const left = mapParts(action!, (part) => opens(part) === pageId ? undefined : part);
      return left ? [[gesture, left]] : [];
    })) as Bindings,
  ]));
  return pruneFolders({
    ...profile, bindings: clean(profile.bindings),
    pages: profile.pages.filter((page) => page.id !== pageId).map((page) => ({ ...page, bindings: clean(page.bindings) })),
  }, kept);
}

/** The page an action leads to, or null when it does not exist any more. */
export function targetPage(profile: Profile, current: string, target: string): string | null {
  const ids = [ROOT_PAGE, ...topPages(profile).map((page) => page.id)];
  const path = pagePath(profile, current);
  // A fader has a place for every page.
  const level = /^at-(\d+)$/.exec(target);
  if (level) return ids[Math.min(ids.length - 1, Math.floor(Number(level[1]) * ids.length / 100))];
  if (target === PARENT_PAGE) return path.at(-2) ?? ROOT_PAGE;
  const step = target === 'next' ? 1 : target === 'previous' ? -1 : 0;
  if (step) return ids[(Math.max(0, ids.indexOf(path[0])) + step + ids.length) % ids.length];
  return target === ROOT_PAGE || profile.pages.some((page) => page.id === target) ? target : null;
}

export function pageName(profile: Profile, id: string): string | undefined {
  if (id === ROOT_PAGE) return t('Główna');
  const target = PAGE_TARGETS.find(([value]) => value === id);
  return target ? t(target[2]) : profile.pages.find((page) => page.id === id)?.name;
}
