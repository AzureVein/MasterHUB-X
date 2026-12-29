import { ANSWER_PLACES, SESSION_PLACES } from './claude.ts';
import { backKey, newFolder, newPage } from './keyPages.ts';
import { OBS_STATS, type ObsState } from './obs.ts';
import { turnOf } from './orientation.ts';
import type { Playlist } from './spotify.ts';
import { keyCell, keyGrid, sizedShow } from './songTile.ts';
import type { Action, Bindings, KeyLook, KeyPage, Profile } from './types.ts';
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
  if (here) return { pageId, profile: page ? replaced(profile, filled(page, here)) : filled(profile, here) };
  const added = withFolder(profile, pageId, id, t('Muzyka'));
  const music = added.pages.find((item) => item.id === id)!;
  return { pageId: id, profile: replaced(added, filled(music, room(music, turn, backKey(added, id))!)) };
}

const replaced = (profile: Profile, changed: KeyPage): Profile => ({ ...profile, pages: profile.pages.map((item) => item.id === changed.id ? changed : item) });

/** A folder opened by the first free key of the page, or a page of its own when every key is taken. */
function withFolder(profile: Profile, pageId: string, id: string, name: string): Profile {
  const page = profile.pages.find((item) => item.id === pageId);
  const back = backKey(profile, pageId);
  const free = KEYS.find((key) => key !== back && isFree(page ?? profile, key));
  if (!free) return { ...profile, pages: [...profile.pages, newPage(id, name)] };
  const opens = { [free]: { press: { type: 'keyFolder', param: id } } } as const;
  const opened = page ? replaced(profile, { ...page, bindings: { ...page.bindings, ...opens } }) : { ...profile, bindings: { ...profile.bindings, ...opens } };
  return { ...opened, pages: [...opened.pages, newFolder(id, name, pageId)] };
}

/** Sessions of Claude Code in one row and the answers in another one, always in a folder of their own. */
export function withClaudeSet(profile: Profile, pageId: string, id: string): { profile: Profile; pageId: string } {
  const added = withFolder(profile, pageId, id, 'Claude');
  const page = added.pages.find((item) => item.id === id)!;
  const free = inRows(added, page);
  const { cols } = keyGrid(turnOf(profile, 'keys'));
  // Whole rows, so without the one with the key that leads back.
  const rows = cols >= ANSWER_PLACES.length && free.length % cols ? free.slice(free.length % cols) : free;
  const wanted = [...SESSION_PLACES.slice(1).map((param) => ({ type: 'claudeSession', param }) as const), ...ANSWER_PLACES.map((param) => ({ type: 'claudeAnswer', param }) as const)];
  const bindings = Object.fromEntries(wanted.map((press, index): [string, Bindings] => [rows[index], { press }]));
  return { pageId: id, profile: replaced(added, { ...page, bindings: { ...page.bindings, ...bindings } }) };
}

/** At most so many scenes, so that something else fits too. */
const [OBS_SCENES, OBS_SOUNDS] = [5, 3];

/** What OBS has now, in a folder of its own: scenes, recording and streaming, sound, and the sources of the current scene on the keys that are left. */
export function withObsSet(profile: Profile, pageId: string, id: string, obs: ObsState): { profile: Profile; pageId: string } {
  const added = withFolder(profile, pageId, id, 'OBS');
  const page = added.pages.find((item) => item.id === id)!;
  const keys = inRows(added, page);
  const scenes = obs.scenes.filter(({ group }) => !group);
  const shown = scenes.find(({ name }) => name === obs.scene) ?? scenes[0];
  const wanted: Action[] = [
    ...scenes.slice(0, OBS_SCENES).map(({ name }): Action => ({ type: 'scene', param: name })),
    { type: 'record' }, { type: 'recordPause' }, { type: 'stream' }, ...(obs.replay === null ? [] : [{ type: 'replaySave' } as const]),
    ...obs.inputs.slice(0, OBS_SOUNDS).map(({ name }): Action => ({ type: 'obsMute', param: name })),
    { type: 'obsStats', param: OBS_STATS[0] },
    ...(shown?.sources ?? []).map(({ name }): Action => ({ type: 'sourceVisibility', param: `${shown.name}\n${name}` })),
  ];
  const bindings = Object.fromEntries(wanted.slice(0, keys.length).map((press, index): [string, Bindings] => [keys[index], { press }]));
  return { pageId: id, profile: replaced(added, { ...page, bindings: { ...page.bindings, ...bindings } }) };
}

/** Free keys of a page, from the top on the left. */
function inRows(profile: Profile, page: KeyPage): string[] {
  const turn = turnOf(profile, 'keys');
  const { cols } = keyGrid(turn);
  const place = (key: string) => { const { col, row } = keyCell(KEYS.indexOf(key), turn); return row * cols + col; };
  const back = backKey(profile, page.id);
  return KEYS.filter((key) => key !== back && isFree(page, key)).sort((a, b) => place(a) - place(b));
}

/** Playlists on the keys of a new folder. When there are more of them than keys, the last key opens the next folder. */
export function withPlaylists(profile: Profile, pageId: string, id: string, lists: Playlist[], part = 1): { profile: Profile; pageId: string } {
  const added = withFolder(profile, pageId, id, part > 1 ? `${t('Playlisty')} ${part}` : t('Playlisty'));
  const page = added.pages.find((item) => item.id === id)!;
  const keys = inRows(added, page);
  const here = lists.length > keys.length ? keys.slice(0, -1) : keys;
  const bindings = Object.fromEntries(lists.slice(0, here.length).map((list, index): [string, Bindings] => [here[index], { press: { type: 'spotifyPlay', param: list.id, name: list.name } }]));
  const full = replaced(added, { ...page, bindings: { ...page.bindings, ...bindings } });
  const left = lists.slice(here.length);
  return { pageId: id, profile: left.length ? withPlaylists(full, id, `${id}-${part + 1}`, left, part + 1).profile : full };
}
