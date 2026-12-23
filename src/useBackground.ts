import { useEffect, useState } from 'react';
import { inDesktopApp, setCloseMode, setNativeLabels, setTrayProfiles, subscribeCloseExplain } from './lib';
import type { Settings } from './storage';
import type { Profile } from './types';
import { errorText, t } from './i18n';

/** Connects the window with the icon next to the clock. Returns whether to explain what closing does. */
export function useBackground(profiles: Profile[], activeId: string, { background, backgroundExplained, language }: Settings, notify: (message: string) => void) {
  const desktop = inDesktopApp();
  const [explaining, setExplaining] = useState(false);

  useEffect(() => {
    if (!desktop) return;
    const stop = subscribeCloseExplain(() => setExplaining(true));
    // Only now can the explanation appear. Until then closing ends the application.
    stop.then(() => setCloseMode(!background ? 'exit' : backgroundExplained ? 'hide' : 'explain')).catch((error) => notify(t('Nie udało się włączyć pracy w tle: {0}', errorText(error))));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [desktop, background, backgroundExplained, notify]);

  const list = JSON.stringify(profiles.map(({ id, name }) => ({ id, name })));
  useEffect(() => {
    if (desktop) setTrayProfiles(JSON.parse(list), activeId).catch((error) => notify(t('Nie udało się zmienić menu przy zegarze: {0}', errorText(error))));
  }, [desktop, list, activeId, notify]);

  useEffect(() => {
    if (!desktop) return;
    const labels = {
      open: t('Otwórz MasterHUB X'), profile: t('Profil'), quit: t('Zakończ'),
      allFiles: t('Wszystkie pliki'), programs: t('Programy i skróty'), scripts: t('Skrypty'), sounds: t('Dźwięki'), profiles: t('Profile MasterHUB X'),
    };
    setNativeLabels(labels).catch((error) => notify(t('Nie udało się zmienić menu przy zegarze: {0}', errorText(error))));
  }, [desktop, language, notify]);

  return { explaining, closeExplanation: () => setExplaining(false) };
}
