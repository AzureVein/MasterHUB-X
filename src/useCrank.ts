import { useCallback, useEffect, useRef, useState } from 'react';
import { errorText, t } from './i18n';
import { inDesktopApp, stopCrank, subscribeCrank, turnCrank, type CrankState, type GuestInput } from './lib';
import type { PlaylistPicker } from './usePlaylists';

const [RECORDS, READY] = ['#ff5a63', '#8f6bff'];

/** While the keyboard is recorded, the dial says so. Then turning it repeats what was typed, turning back undoes it, and a press ends it. */
export function useCrank(turn: number, notify: (message: string) => void): { crank: CrankState | null; picker: PlaylistPicker } {
  const [crank, setCrank] = useState<CrankState | null>(null);
  const pressed = useRef(false);
  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribeCrank(setCrank);
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [notify]);
  const receive = useCallback((input: GuestInput) => {
    const failed = (error: unknown) => notify(errorText(error));
    if (input.type === 'turn') { for (let step = 0; step < Math.abs(input.steps); step += 1) turnCrank(Math.sign(input.steps)).catch(failed); return; }
    if (input.type === 'down') { pressed.current = true; return; }
    // The release of the press that has started it does not count.
    if (pressed.current) stopCrank().catch(failed);
    pressed.current = false;
  }, [notify]);
  if (!crank) return { crank, picker: { open: false, receive } };
  const [title, detail] = !crank.ready ? [t('Nagrywam'), t('Zrób to raz i naciśnij Korbę')]
    : crank.elsewhere ? [t('Wróć do okna'), t('Korba działa tam, gdzie nagrywano')]
      : [crank.done ? `${crank.done}×` : t('Obracaj'), t('w prawo powtarza, w lewo cofa')];
  return {
    crank,
    picker: { open: crank.ready, receive, face: { screen: 'dial', turn, color: '#ffffff', moment: { kind: 'question', style: 'ring', title, detail, ring: 1, color: crank.ready ? READY : RECORDS, count: 0, at: 0 } } },
  };
}
