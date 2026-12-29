import { useEffect, useMemo, useRef, useState } from 'react';
import { errorText } from './i18n';
import { currentTurn, turnKey, withTurns, type Turned } from './knobTurns';
import { inDesktopApp, subscribeNextTurn } from './lib';
import { actionTitle, paramText, type NameLookup } from './model';
import type { MomentStyle } from './momentStyles';
import { turnOf } from './orientation';
import type { Face } from './ScreenFace';
import type { Profile } from './types';
import type { LiveStates } from './useHardware';
import { volumeFace } from './volumeNotice';

/** Long enough to read the name of the function. */
const NOTICE_TIME = 1600;

/** What each knob turns now. A press goes to the next function and the dial says which one it is. */
export function useKnobTurns(view: Profile, names: NameLookup, live: LiveStates, style: MomentStyle, notify: (message: string) => void): { view: Profile; notice?: Face } {
  const [turned, setTurned] = useState<Turned>({});
  const [changed, setChanged] = useState<{ control: string; count: number } | null>(null);
  const latest = useRef(view);
  latest.current = view;
  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribeNextTurn((control) => {
      const key = turnKey(latest.current, control);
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
  const result = useMemo(() => withTurns(view, turned), [view, turned]);
  const control = changed?.control;
  const level = control ? live[control]?.value : undefined;
  const notice = useMemo((): Face | undefined => {
    const action = control ? result.bindings[control]?.turn : undefined;
    if (!control || !action) return undefined;
    const { index, count } = currentTurn(view, control, turned);
    const face = volumeFace(result, control, names, level, style) ?? { screen: 'dial', turn: turnOf(result, 'dial'), color: '#ffffff', textColor: '#ffffff', textSize: 110, action, title: actionTitle(action), subtitle: paramText(action, names) } satisfies Face;
    return count > 1 ? { ...face, menu: { index, count, active: false } } : face;
  }, [control, level, result, style]);
  return { view: result, notice };
}
