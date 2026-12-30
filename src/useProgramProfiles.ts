import { useEffect, useRef } from 'react';
import { errorText, t } from './i18n';
import { inDesktopApp, subscribeProgram, watchPrograms, type FrontProgram } from './lib';
import { followProgram, matchRule, titleOf, type AutoProfile, type Place } from './programProfiles';
import type { Profile } from './types';

/** Opens the profile and the page that belong to the program in front. */
/** `paused` leaves the choice to the user. `onFront` gets the program when somebody else needs it. */
export function useProgramProfiles(profiles: Profile[], place: Place, open: (place: Place) => void, paused: boolean, call: boolean, onFront: ((program: string) => void) | undefined, notify: (message: string) => void) {
  const follows = !paused && profiles.some(({ programs }) => programs.length > 0);
  const wanted = inDesktopApp() && (follows || onFront !== undefined);
  const titles = wanted && follows && profiles.some(({ programs }) => programs.some((key) => titleOf(key) !== null));
  /** The rule that was in force after the last change of the program or of the title. */
  const rule = useRef<string | undefined>(undefined);
  const auto = useRef<AutoProfile | null>(null);
  const last = useRef<FrontProgram>({ program: '', title: '', retitled: false });
  const follow = useRef((_: FrontProgram) => {});
  follow.current = (front) => {
    const { program, title, retitled } = front;
    last.current = front;
    onFront?.(program);
    if (!follows) return;
    const key = matchRule(profiles, program, title, call)?.key;
    const same = key === rule.current;
    rule.current = key;
    // A page of the browser with another title must not take back what the user has chosen meanwhile.
    if (retitled && same) return;
    const next = followProgram(profiles, place, auto.current, program, title, call);
    auto.current = next.auto;
    if (next.place.activeId !== place.activeId || next.place.page !== place.page) open(next.place);
  };
  // A call begins and ends in the program that is already in front.
  const talks = useRef(call);
  useEffect(() => {
    if (talks.current === call) return;
    talks.current = call;
    follow.current({ ...last.current, retitled: false });
  }, [call]);
  useEffect(() => {
    if (!wanted) return;
    let stop: (() => void) | undefined;
    let disposed = false;
    // Listening first, because the program in front is told at once.
    subscribeProgram((front) => follow.current(front))
      .then((unlisten) => { if (disposed) unlisten(); else { stop = unlisten; return watchPrograms(true, titles); } })
      .catch((error) => notify(t('Nie udało się sprawdzić aktywnego programu: {0}', errorText(error))));
    return () => { disposed = true; stop?.(); auto.current = null; watchPrograms(false, false).catch(() => {}); };
  }, [wanted, titles, follows, notify]);
}
