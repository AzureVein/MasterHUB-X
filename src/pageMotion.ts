import { ROOT_PAGE } from './keyPages.ts';
import type { Profile } from './types.ts';

/** How the keys change to another page. */
export const PAGE_MOTIONS = [['cards', 'Karty'], ['slide', 'Przesuwanie'], ['wave', 'Fala'], ['zoom', 'Powiększenie'], ['fade', 'Przenikanie'], ['none', 'Brak']] as const;
export type PageMotion = typeof PAGE_MOTIONS[number][0];
/** The longest change, and a little more. */
export const MOTION_TIME = 750;

/** The key that was pressed last. The change of the page goes out from it. */
let pressed = { key: 7, module: 0, time: 0 };
export const noteKey = (index: number | null, now = Date.now()) => { if (index) pressed = { key: (index - 1) % 15, module: Math.floor((index - 1) / 15), time: now }; };
export const originKey = (module = 0, now = Date.now()) => pressed.module === module && now - pressed.time < 1500 ? pressed.key : 7;

/** Whether the page lies before the other one, so that the keys should move the other way. Pages are named `profile/page`. */
export function goesBack(before: string, after: string, pages: Profile['pages']): boolean {
  const [oldProfile, oldPage] = before.split('/');
  const [newProfile, newPage] = after.split('/');
  if (oldProfile !== newProfile) return false;
  const order = [ROOT_PAGE, ...pages.map(({ id }) => id)];
  return order.indexOf(newPage) < order.indexOf(oldPage);
}

/** Shows the motion on the modules, without a change of the page. */
let show: () => void = () => {};
export const onShowMotion = (action: () => void) => { show = action; };
export const showMotion = () => show();
