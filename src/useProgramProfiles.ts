import { useEffect, useRef } from 'react';
import { errorText, t } from './i18n';
import { inDesktopApp, subscribeProgram, watchPrograms } from './lib';
import { followProgram, type AutoProfile, type Place } from './programProfiles';
import type { Profile } from './types';

/** Opens the profile and the page that belong to the program in front. */
export function useProgramProfiles(profiles: Profile[], place: Place, open: (place: Place) => void, notify: (message: string) => void) {
  const wanted = inDesktopApp() && profiles.some(({ programs }) => programs.length > 0);
  const auto = useRef<AutoProfile | null>(null);
  const follow = useRef((_: string) => {});
  follow.current = (program) => {
    const next = followProgram(profiles, place, auto.current, program);
    auto.current = next.auto;
    if (next.place.activeId !== place.activeId || next.place.page !== place.page) open(next.place);
  };
  useEffect(() => {
    if (!wanted) return;
    let stop: (() => void) | undefined;
    let disposed = false;
    // Listening first, because the program in front is told at once.
    subscribeProgram((program) => follow.current(program))
      .then((unlisten) => { if (disposed) unlisten(); else { stop = unlisten; return watchPrograms(true); } })
      .catch((error) => notify(t('Nie udało się sprawdzić aktywnego programu: {0}', errorText(error))));
    return () => { disposed = true; stop?.(); auto.current = null; watchPrograms(false).catch(() => {}); };
  }, [wanted, notify]);
}
