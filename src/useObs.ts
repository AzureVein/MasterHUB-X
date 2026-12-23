import { createContext, useEffect, useState } from 'react';
import { errorText } from './i18n';
import { inDesktopApp, setObsConnection, subscribeObs } from './lib';
import { NO_OBS, type ObsState } from './obs';
import type { Settings } from './storage';

/** For the fields that let the user choose a scene or a source. */
export const ObsContext = createContext<ObsState>(NO_OBS);

/** Keeps the connection the same as the settings and follows the state of OBS. */
export function useObs({ enabled, host, port }: Settings['obs'], notify: (message: string) => void): ObsState {
  const [state, setState] = useState(NO_OBS);
  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribeObs(setState);
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [notify]);
  useEffect(() => {
    if (inDesktopApp()) setObsConnection(enabled, host, port).catch((error) => notify(errorText(error)));
  }, [enabled, host, port, notify]);
  return state;
}
