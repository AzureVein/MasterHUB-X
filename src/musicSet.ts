import { backKey, newFolder, newPage } from './keyPages.ts';
import { turnOf } from './orientation.ts';
import { keyCell, keyGrid, sizedShow } from './songTile.ts';
import type { Bindings, KeyLook, KeyPage, Profile } from './types.ts';
import { t } from './i18n.ts';

const KEYS = Array.from({ length: 15 }, (_, index) => `button-${index + 1}`);
/** The cover with the text takes two rows, and the buttons of the player are under it. */
const SIDE = 3;

const isFree = ({ bindings, looks }: Pick<KeyPage, 'bindings' | 'looks'>, key: string) => !Object.values(bindings[key] ?? {}).some(Boolean) && !Object.keys(looks[key] ?? {}).length;

/** The first free square of nine keys, in rows. */
function room(page: Pick<KeyPage, 'bindings' | 'looks'>, turn: number, taken?: string | null): string[] | undefined {
  const { cols, rows } = keyGrid(turn);
  const at = (col: number, row: number) => KEYS[KEYS.findIndex((_, index) => { const cell = keyCell(index, turn); return cell.col === col && cell.row === row; })];
  for (let top = 0; top + SIDE <= rows; top += 1) for (let left = 0; left + SIDE <= cols; left += 1) {
    const keys = Array.from({ length: SIDE * SIDE }, (_, index) => at(left + index % SIDE, top + Math.floor(index / SIDE)));
    if (keys.every((key) => key !== taken && isFree(page, key))) return keys;
  }
  return undefined;
}

function filled<T extends Pick<KeyPage, 'bindings' | 'looks'>>(page: T, keys: string[]): T {
  const bindings: Record<string, Bindings> = { [keys[0]]: { press: { type: 'song' } }, [keys[6]]: { press: { type: 'previous' } }, [keys[7]]: { press: { type: 'play' } }, [keys[8]]: { press: { type: 'next' } } };
  const looks: Record<string, KeyLook> = { [keys[0]]: { show: sizedShow(SIDE, 2) } };
  return { ...page, bindings: { ...page.bindings, ...bindings }, looks: { ...page.looks, ...looks } };
}

/** The song and the buttons of the player on free keys. Nothing of the user is replaced: without room they get a folder, or a page when every key is taken. Returns also the page to show. */
export function withMusicSet(profile: Profile, pageId: string, id: string): { profile: Profile; pageId: string } {
  const turn = turnOf(profile, 'keys');
  const page = profile.pages.find((item) => item.id === pageId);
  const back = backKey(profile, pageId);
  const here = room(page ?? profile, turn, back);
  const replace = (changed: KeyPage) => profile.pages.map((item) => item.id === changed.id ? changed : item);
  if (here) return { pageId, profile: page ? { ...profile, pages: replace(filled(page, here)) } : filled(profile, here) };
  const free = KEYS.find((key) => key !== back && isFree(page ?? profile, key));
  const name = t('Muzyka');
  const added = free ? newFolder(id, name, pageId) : newPage(id, name);
  const wide = { ...profile, pages: [...profile.pages, added] };
  const music = filled(added, room(added, turn, free ? backKey(wide, id) : undefined)!);
  if (!free) return { pageId: id, profile: { ...profile, pages: [...profile.pages, music] } };
  const opens = { [free]: { press: { type: 'keyFolder', param: id } } } as const;
  return {
    pageId: id,
    profile: page ? { ...profile, pages: [...replace({ ...page, bindings: { ...page.bindings, ...opens } }), music] } : { ...profile, bindings: { ...profile.bindings, ...opens }, pages: [...profile.pages, music] },
  };
}
