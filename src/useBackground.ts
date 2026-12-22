import { useEffect, useState } from 'react';
import { inDesktopApp, setCloseMode, setTrayProfiles, subscribeCloseExplain } from './lib';
import type { Settings } from './storage';
import type { Profile } from './types';

/** Connects the window with the icon next to the clock. Returns whether to explain what closing does. */
export function useBackground(profiles: Profile[], activeId: string, { background, backgroundExplained }: Settings, notify: (message: string) => void) {
  const desktop = inDesktopApp();
  const [explaining, setExplaining] = useState(false);

  useEffect(() => {
    if (!desktop) return;
    const stop = subscribeCloseExplain(() => setExplaining(true));
    // Only now can the explanation appear. Until then closing ends the application.
    stop.then(() => setCloseMode(!background ? 'exit' : backgroundExplained ? 'hide' : 'explain')).catch((error) => notify(`Nie udało się włączyć pracy w tle: ${String(error)}`));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [desktop, background, backgroundExplained, notify]);

  const list = JSON.stringify(profiles.map(({ id, name }) => ({ id, name })));
  useEffect(() => {
    if (desktop) setTrayProfiles(JSON.parse(list), activeId).catch((error) => notify(`Nie udało się zmienić menu przy zegarze: ${String(error)}`));
  }, [desktop, list, activeId, notify]);

  return { explaining, closeExplanation: () => setExplaining(false) };
}
