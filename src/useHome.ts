import { createContext, useEffect, useState } from 'react';
import { NO_HOME, type HomeState } from './home';
import { errorText } from './i18n';
import { followHome, inDesktopApp, setHomeConnection, subscribeHome } from './lib';
import type { Settings } from './storage';

/** For the fields that let the user choose a device. */
export const HomeContext = createContext<HomeState>(NO_HOME);

/** Keeps the connection the same as the settings and follows the devices that the actions use. */
export function useHome({ enabled, address }: Settings['home'], used: string[], notify: (message: string) => void): HomeState {
  const [state, setState] = useState(NO_HOME);
  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribeHome((next) => setState((old) => ({ ...old, ...next })), (entities) => setState((old) => ({ ...old, entities })));
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [notify]);
  const followed = used.join();
  useEffect(() => {
    if (inDesktopApp()) followHome(followed ? followed.split(',') : []).catch((error) => notify(errorText(error)));
  }, [followed, notify]);
  useEffect(() => {
    if (inDesktopApp()) setHomeConnection(enabled, address).catch((error) => notify(errorText(error)));
  }, [enabled, address, notify]);
  return state;
}
