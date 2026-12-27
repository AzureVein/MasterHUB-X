import { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import { songCover } from './faces';
import { errorText, t } from './i18n';
import { getSongCover, inDesktopApp, subscribeSurroundings, watchSurroundings, type Computer, type SongState, type Watched } from './lib';
import type { SoundDevices } from './soundDevice';

export interface Song extends SongState {
  /** Data URL of a small square picture. */
  picture?: string;
  /** Unknown for music from other programs. */
  liked?: boolean;
}
export interface Surroundings { song?: Song; devices?: SoundDevices; computer?: Computer }

export interface WhatsApp { unread: number | null; /** Asks for the number as long as something shows it. */ watch: () => () => void }
export const WhatsAppContext = createContext<WhatsApp>({ unread: null, watch: () => () => {} });

/** For the page of the integration, which shows the number also without a key. */
export function useWhatsAppWatch(): { watched: boolean; watch: () => () => void } {
  const [count, setCount] = useState(0);
  const watch = useCallback(() => { setCount((old) => old + 1); return () => setCount((old) => old - 1); }, []);
  return useMemo(() => ({ watched: count > 0, watch }), [count, watch]);
}

/** What happens on the computer, as long as something needs it. */
export function useSurroundings(watched: Watched, notify: (message: string) => void): Surroundings {
  const desktop = inDesktopApp();
  const { song, devices } = watched;
  const wanted = JSON.stringify(watched);
  const [state, setState] = useState<{ song: SongState | null; devices?: SoundDevices; computer?: Computer }>({ song: null });
  const [picture, setPicture] = useState<{ cover: number; url?: string }>({ cover: 0 });
  useEffect(() => {
    if (!desktop) return;
    const stop = subscribeSurroundings((next) => setState((old) => ({ ...old, song: next })), (next) => setState((old) => ({ ...old, devices: next })), (next) => setState((old) => ({ ...old, computer: next })));
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten()); };
  }, [desktop, notify]);
  useEffect(() => {
    if (desktop) watchSurroundings(JSON.parse(wanted) as Watched).catch((error) => notify(t('Nie udało się odczytać stanu komputera: {0}', errorText(error))));
  }, [desktop, wanted, notify]);

  const cover = state.song?.cover ?? 0;
  useEffect(() => {
    if (!cover) return;
    let current = true;
    getSongCover().then(songCover).then((url) => { if (current) setPicture({ cover, url }); }, () => {});
    return () => { current = false; };
  }, [cover]);
  return {
    ...(song && state.song ? { song: { ...state.song, ...(cover && picture.cover === cover ? { picture: picture.url } : {}) } } : {}),
    ...(devices && state.devices ? { devices: state.devices } : {}),
    ...(state.computer ? { computer: state.computer } : {}),
  };
}
