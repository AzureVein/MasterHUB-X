import { useEffect, useMemo, useRef, useState } from 'react';
import { errorText } from './i18n';
import { currentTurn, turnKey, withTurns, type Turned } from './knobTurns';
import { inDesktopApp, subscribeNextTurn } from './lib';
import { actionTitle, paramText } from './model';
import { spotOf, type Deck } from './deck';
import { useEach } from './useHubs';
import type { MomentStyle } from './momentStyles';
import { turnOf } from './orientation';
import type { Face } from './ScreenFace';
import type { Profile } from './types';
import type { LiveStates } from './useHardware';
import { volumeFace } from './volumeNotice';

/** Long enough to read the name of the function. */
const NOTICE_TIME = 1600;

/** What each knob turns now. A press goes to the next function and the dial says which one it is. */
export function useKnobTurns(decks: Deck[], live: LiveStates, style: MomentStyle, notify: (message: string) => void): { views: Profile[]; notice?: { hub: number; face: Face } } {
  const [turned, setTurned] = useState<Turned>({});
  const [changed, setChanged] = useState<{ control: string; count: number } | null>(null);
  const latest = useRef(decks);
  latest.current = decks;
  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribeNextTurn((control) => {
      const spot = spotOf(latest.current, control);
      if (!spot) return;
      const key = turnKey(spot.view, spot.control);
      setTurned((all) => ({ ...all, [key]: (all[key] ?? 0) + 1 }));
      setChanged((old) => ({ control, count: (old?.count ?? 0) + 1 }));
    });
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [notify]);
  useEffect(() => {
    if (!changed) return;
    const timeout = window.setTimeout(() => setChanged(null), NOTICE_TIME);
    return () => window.clearTimeout(timeout);
  }, [changed]);
  const views = useEach(decks, ({ view }) => [view, turned], ({ view }) => withTurns(view, turned));
  const level = changed ? live[changed.control]?.value : undefined;
  const spot = changed ? spotOf(decks, changed.control) : undefined;
  const [control, view, result] = spot ? [spot.control, spot.view, views[spot.deck]] : [];
  const names = spot && decks[spot.deck].names;
  const face = useMemo((): Face | undefined => {
    const action = control ? result!.bindings[control]?.turn : undefined;
    if (!control || !action || !result || !view || !names) return undefined;
    const { index, count } = currentTurn(view, control, turned);
    const face = volumeFace(result, control, names, level, style) ?? { screen: 'dial', turn: turnOf(result, 'dial'), color: '#ffffff', textColor: '#ffffff', textSize: 110, action, title: actionTitle(action), subtitle: paramText(action, names) } satisfies Face;
    return count > 1 ? { ...face, menu: { index, count, active: false } } : face;
  }, [control, level, result, style]);
  return { views, ...(spot && face ? { notice: { hub: spot.deck, face } } : {}) };
}
