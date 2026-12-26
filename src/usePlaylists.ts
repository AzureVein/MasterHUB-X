import { useCallback, useEffect, useRef, useState } from 'react';
import { errorText, t } from './i18n';
import { inDesktopApp, listPlaylists, subscribePlaylists, tryAction, type GuestInput, type PlaylistMove } from './lib';
import { PUT_AWAY } from './moments';
import { isFresh, loadCover, readyCover, storeCovers } from './playlistCovers';
import { PICK_TIME, movedTo, playlistFace } from './playlistPicker';
import type { Face } from './ScreenFace';
import { playlistId, type Playlist, type SpotifyState } from './spotify';
import type { Action, Profile } from './types';

/** The network may not work yet after the start of Windows. */
const RETRY = 60_000;
const TRIES = 10;
/** The list is read again when it is older, because the addresses of the covers stop working. */
const LIST_VALID = 5 * 60_000;
/** A message about a problem stays this long. */
const PROBLEM_TIME = 2500;
/** Covers on both sides of the shown one are loaded before they are needed. */
const AHEAD = 3;

/** Covers for the keys of the open page that play a playlist. */
export function usePlaylistCovers(view: Profile, connected: boolean): (action?: Action) => string | undefined {
  const [loaded, setLoaded] = useState(0);
  const ids = [...new Set(Object.values(view.bindings).flatMap((own) => Object.values(own)).filter((action) => action?.type === 'spotifyPlay').map((action) => playlistId(action!.param)))].filter(Boolean).sort().join();
  useEffect(() => {
    if (!ids || !connected || !inDesktopApp()) return;
    let current = true;
    const timers: number[] = [];
    const all = ids.split(',');
    const load = (id: string, tries: number) => {
      loadCover(id).then(() => { if (current) { setLoaded((count) => count + 1); storeCovers(all); } }, () => { if (current && tries > 1) timers.push(window.setTimeout(() => load(id, tries - 1), RETRY)); });
    };
    for (const id of all) if (!isFresh(id)) load(id, TRIES);
    return () => { current = false; timers.forEach((timer) => window.clearTimeout(timer)); };
  }, [ids, connected]);
  return useCallback((action?: Action) => action?.type === 'spotifyPlay' ? readyCover(playlistId(action.param)) : undefined, [loaded]);
}

export interface PlaylistPicker { face?: Face; /** The movements of the dial belong to it. */ open: boolean; /** Not at once, but after so many milliseconds. */ delay?: number; receive: (input: GuestInput) => void }

/** Choosing a playlist by its cover: the dial shows it, turning goes to the next one and a press plays it. */
export function usePlaylistPicker(turn: number, spotify: SpotifyState, notify: (message: string) => void): PlaylistPicker {
  const [lists, setLists] = useState<Playlist[]>();
  const [shown, setShown] = useState<{ id?: string; index: number; failed?: boolean } | null>(null);
  const [, setLoaded] = useState(0);
  const latest = useRef({ lists, shown, spotify });
  latest.current = { lists, shown, spotify };
  const readAt = useRef(0);
  const last = useRef<string | undefined>(undefined);
  const closing = useRef(0);
  const pressed = useRef(0);

  // Movements may come faster than the window is drawn.
  const show = useCallback((next: typeof shown, stays = PICK_TIME) => {
    latest.current.shown = next;
    setShown(next);
    window.clearTimeout(closing.current);
    if (next) closing.current = window.setTimeout(() => show(null), stays);
  }, []);
  const placeOf = (all: Playlist[], id?: string) => Math.max(0, all.findIndex((list) => list.id === id));

  const open = useCallback(() => {
    const { lists: all, spotify: state } = latest.current;
    if (state.phase !== 'connected') { notify(t('Najpierw połącz Spotify w zakładce Integracje.')); return; }
    const id = state.playlist ?? last.current;
    show({ id, index: all ? placeOf(all, id) : 0 });
    if (all && Date.now() - readAt.current < LIST_VALID) return;
    listPlaylists().then((fresh) => {
      readAt.current = Date.now();
      latest.current.lists = fresh;
      setLists(fresh);
      const { shown: now } = latest.current;
      if (now) show({ id: now.id, index: placeOf(fresh, now.id) });
    }, (error) => {
      notify(errorText(error));
      if (latest.current.shown && !latest.current.lists) show({ index: 0, failed: true }, PROBLEM_TIME);
    });
  }, [notify, show]);

  const choose = useCallback(() => {
    const { lists: all, shown: now } = latest.current;
    const list = now && all?.[now.index];
    if (!list) return;
    last.current = list.id;
    show(null);
    tryAction({ type: 'spotifyPlay', param: list.id, name: list.name }).catch((error) => notify(errorText(error)));
  }, [notify, show]);

  const move = useCallback((change: PlaylistMove) => {
    const { lists: all, shown: now } = latest.current;
    const still = change.by === null && change.to === null;
    // The first step only shows where the list is now.
    if (!now) { open(); return; }
    if (still) { choose(); return; }
    if (!all?.length) return;
    const index = movedTo(now.index, all.length, change);
    show({ id: all[index].id, index });
  }, [open, choose, show]);

  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribePlaylists(move);
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [move, notify]);
  useEffect(() => () => { window.clearTimeout(closing.current); window.clearTimeout(pressed.current); }, []);

  const receive = useCallback((input: GuestInput) => {
    if (input.type === 'turn') { move({ by: input.steps, to: null }); return; }
    const held = pressed.current;
    window.clearTimeout(held);
    pressed.current = 0;
    if (input.type === 'down') pressed.current = window.setTimeout(() => { pressed.current = 0; show(null); }, PUT_AWAY);
    else if (held) choose();
  }, [move, choose, show]);

  const index = shown?.index ?? -1;
  useEffect(() => {
    if (index < 0 || !lists?.length) return;
    let current = true;
    for (let away = 0; away <= Math.min(AHEAD, lists.length - 1); away += 1) for (const at of away ? [index + away, index - away] : [index]) {
      const { id, cover } = lists[((at % lists.length) + lists.length) % lists.length];
      // A list without an address has nothing to load.
      if (cover && !isFresh(id)) loadCover(id, cover).then(() => { if (current) setLoaded((count) => count + 1); }, () => {});
    }
    return () => { current = false; };
  }, [index, lists]);

  const list = shown ? lists?.[shown.index] : undefined;
  return { open: shown !== null, receive, ...(shown ? { face: playlistFace(lists, shown.index, { cover: list && readyCover(list.id), playing: spotify.playlist, failed: shown.failed, turn }) } : {}) };
}
