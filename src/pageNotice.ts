import { t } from './i18n.ts';
import { ROOT_PAGE, pageName, topPages } from './keyPages.ts';
import { turnOf } from './orientation.ts';
import type { Face } from './ScreenFace.tsx';
import type { Profile } from './types.ts';

/** More dots than this would not fit on the dial. */
const DOTS = 12;

/** What the dial shows for a moment after the pages were turned. */
export function pageFace(profile: Profile, id: string): Face {
  const ids = [ROOT_PAGE, ...topPages(profile).map((page) => page.id)];
  const index = Math.max(0, ids.indexOf(id));
  return {
    screen: 'dial', turn: turnOf(profile, 'dial'), color: '#ffffff', textColor: '#ffffff', textSize: 120, action: { type: 'pageTurn' }, title: pageName(profile, id) || t('Folder'), subtitle: `${index + 1} / ${ids.length}`,
    ...(ids.length <= DOTS ? { menu: { index, count: ids.length, active: false } } : {}),
  };
}
