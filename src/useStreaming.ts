import { createContext, useEffect, useState } from 'react';
import type { UnlistenFn } from '@tauri-apps/api/event';
import { errorText } from './i18n';
import { inDesktopApp, setStreamlabsConnection, setTwitchClient, subscribeStreamlabs, subscribeTwitch } from './lib';
import { NO_STREAMLABS, type StreamlabsState } from './streamlabs';
import { NO_TWITCH, type TwitchState } from './twitch';

/** For the fields and the settings. */
export const TwitchContext = createContext<TwitchState>(NO_TWITCH);
export const StreamlabsContext = createContext<StreamlabsState>(NO_STREAMLABS);

type Notify = (message: string) => void;

/** Follows the state of a program and keeps its connection the same as the setting. */
function useFollowed<State, Setting>(first: State, subscribe: (onState: (state: State) => void) => Promise<UnlistenFn>, connect: (setting: Setting) => Promise<void>, setting: Setting, notify: Notify): State {
  const [state, setState] = useState(first);
  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribe(setState);
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [subscribe, notify]);
  useEffect(() => {
    if (inDesktopApp()) connect(setting).catch((error) => notify(errorText(error)));
  }, [connect, setting, notify]);
  return state;
}

export const useTwitch = (clientId: string, notify: Notify) => useFollowed(NO_TWITCH, subscribeTwitch, setTwitchClient, clientId, notify);
export const useStreamlabs = (enabled: boolean, notify: Notify) => useFollowed(NO_STREAMLABS, subscribeStreamlabs, setStreamlabsConnection, enabled, notify);
