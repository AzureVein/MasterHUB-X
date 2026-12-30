import { useCallback, useEffect, useRef, useState } from 'react';
import { errorText, t } from './i18n';
import { inDesktopApp, listTabs, subscribeTabMoves, tryAction, type GuestInput, type PlaylistMove } from './lib';
import { programName } from './model';
import { PUT_AWAY } from './moments';
import { PICK_TIME, movedTo } from './playlistPicker';
import type { Face } from './ScreenFace';
import { tabPicture, tabsListed } from './tabPictures';
import type { PlaylistPicker } from './usePlaylists';
import type { BrowserTab } from './windows';

const COLOR = '#8f6bff';

function tabFace(tabs: BrowserTab[] | undefined, index: number, turn: number): Face {
  const tab = tabs?.[index];
  const cover = tab && tabPicture(tab.id, tab.active);
  return {
    screen: 'dial', turn, color: '#ffffff', ...(cover ? { image: cover } : {}),
    moment: {
      kind: 'playlist', action: { type: 'tabs' }, style: 'cover', title: tab ? tab.title || t('Karta bez tytułu') : tabs ? t('Brak kart') : t('Wczytuję…'),
      detail: tab ? [`${index + 1} / ${tabs!.length}`, tab.active ? t('otwarta') : programName(tab.program)].join(' · ') : t('Przeglądarka'),
      ...(tab ? { press: t('przejdź') } : {}), ring: tab ? (index + 1) / tabs!.length : 0, color: COLOR, count: 1, at: 0,
    },
  };
}

/** Choosing a tab of a browser with the dial: turning goes to the next one, a press opens it and a longer press closes the list. */
export function useTabPicker(turn: number, notify: (message: string) => void): PlaylistPicker {
  const [picked, setPicked] = useState<{ tabs?: BrowserTab[]; index: number } | null>(null);
  const latest = useRef(picked);
  const closing = useRef(0);
  const pressed = useRef(0);
  // Movements may come faster than the window is drawn.
  const show = useCallback((next: typeof picked) => {
    latest.current = next;
    setPicked(next);
    window.clearTimeout(closing.current);
    if (next) closing.current = window.setTimeout(() => show(null), PICK_TIME);
  }, []);
  const move = useCallback((change: PlaylistMove) => {
    const now = latest.current;
    if (now) { if (now.tabs?.length) show({ ...now, index: movedTo(now.index, now.tabs.length, change) }); return; }
    // The first step only shows which tab is open.
    show({ index: 0 });
    listTabs().then((tabs) => { tabsListed(tabs); if (latest.current) show({ tabs, index: Math.max(0, tabs.findIndex(({ active }) => active)) }); }, (error) => { show(null); notify(errorText(error)); });
  }, [show, notify]);
  const choose = useCallback(() => {
    const now = latest.current;
    const tab = now?.tabs?.[now.index];
    if (!tab) return;
    show(null);
    tryAction({ type: 'tabs', param: `${tab.id}\n${tab.program}` }).catch((error) => notify(errorText(error)));
  }, [show, notify]);
  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribeTabMoves(move);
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
  return { open: picked !== null, receive, ...(picked ? { face: tabFace(picked.tabs, picked.index, turn) } : {}) };
}
