import { useCallback, useEffect, useState } from 'react';
import { errorText, t } from './i18n';
import { canUpdate, checkUpdate, inDesktopApp, installVersion, type AppVersion } from './lib';
import { isNews, type UpdateState } from './updates';
import type { Backups } from './useBackups';

/** Milliseconds. The application may stay next to the clock for days. */
const CHECK_PAUSE = 6 * 60 * 60 * 1000;
/** The modules are connected first. */
const FIRST_CHECK = 15_000;

export interface Updates {
  /** False in a build without the key that checks installers. */
  possible: boolean;
  /** A newer version. */
  found: AppVersion | null;
  state: UpdateState;
  check: () => void;
  /** Ends the application. */
  install: (version: AppVersion, older: boolean) => void;
}

export function useUpdates(automatic: boolean, backups: Backups, notify: (message: string) => void): Updates {
  const [possible, setPossible] = useState(false);
  const [found, setFound] = useState<AppVersion | null>(null);
  const [state, setState] = useState<UpdateState>('idle');
  useEffect(() => { if (inDesktopApp()) canUpdate().then(setPossible, () => {}); }, []);

  useEffect(() => {
    if (!possible || !automatic) return;
    // No connection is not worth a message here.
    const look = () => checkUpdate().then((version) => {
      setFound(version);
      if (version && isNews(version)) notify(t('Jest nowa wersja: {0}. Znajdziesz ją w Ustawieniach.', version.version));
    }, () => {});
    const first = window.setTimeout(look, FIRST_CHECK);
    const timer = window.setInterval(look, CHECK_PAUSE);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [possible, automatic, notify]);

  const check = useCallback(() => {
    setState('checking');
    checkUpdate().then((version) => { setFound(version); if (!version) notify(t('Masz najnowszą wersję.')); }, (error) => notify(errorText(error))).finally(() => setState('idle'));
  }, [notify]);
  const { make } = backups;
  const install = useCallback((version: AppVersion, older: boolean) => {
    setState('installing');
    // The other version reads the same profiles.
    make('manual').then((made) => made ? installVersion(version.version, older) : undefined).catch((error) => notify(errorText(error))).finally(() => setState('idle'));
  }, [make, notify]);
  return { possible, found, state, check, install };
}
