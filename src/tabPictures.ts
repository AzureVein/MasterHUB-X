import type { BrowserTab } from './windows.ts';

/** Windows give a picture only of the tab that they show, so the last one of each tab is kept here, and only in memory. */
const live = new Map<string, string>();
const seen = new Map<string, string>();
const shown = new Map<string, string>();
/** The window of a tab, in the way that the live pictures know it. */
export const windowOfTab = (id: string) => id.split(':')[0];

/** Pictures from an earlier time may show another tab. */
export function startTabPictures() { live.clear(); shown.clear(); }
export function tabPictureCame(window: string, picture: string) { if (picture) live.set(window, picture); else live.delete(window); }

/** A picture belongs for certain to a tab that its window has shown since the last look. */
export function tabsListed(tabs: Pick<BrowserTab, 'id' | 'active'>[]) {
  const now = new Map(tabs.filter(({ active }) => active).map(({ id }) => [windowOfTab(id), id]));
  for (const [window, id] of now) {
    const picture = live.get(window);
    if (picture && shown.get(window) === id) seen.set(id, picture);
  }
  shown.clear();
  for (const [window, id] of now) shown.set(window, id);
  for (const id of seen.keys()) if (!tabs.some((tab) => tab.id === id)) seen.delete(id);
}
export const tabPicture = (id: string, active = false): string | undefined => (active ? live.get(windowOfTab(id)) : undefined) ?? seen.get(id);
