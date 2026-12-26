import { createContext, useEffect, useState } from 'react';
import { errorText } from './i18n';
import { inDesktopApp, setSpotifyClient, subscribeSpotify } from './lib';
import { NO_SPOTIFY, type SpotifyState } from './spotify';

export const SpotifyContext = createContext<SpotifyState>(NO_SPOTIFY);

export function useSpotify(clientId: string, notify: (message: string) => void): SpotifyState {
  const [state, setState] = useState(NO_SPOTIFY);
  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribeSpotify(setState);
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [notify]);
  useEffect(() => {
    if (inDesktopApp()) setSpotifyClient(clientId).catch((error) => notify(errorText(error)));
  }, [clientId, notify]);
  return state;
}
