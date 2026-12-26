import { useEffect, useMemo, useState } from 'react';
import { withCaught, type CaughtPrograms } from './freeKnobs';
import { errorText } from './i18n';
import { inDesktopApp, isAway, subscribeAway, subscribeHelp } from './lib';
import { actionName, paramText, type NameLookup } from './model';
import type { MomentStyle } from './momentStyles';
import type { ModuleLevels } from './moduleLights';
import type { Face } from './ScreenFace';
import type { Action, Profile } from './types';
import type { LiveStates } from './useHardware';
import { levelFace } from './volumeNotice';
import { turnOf } from './orientation';

/** Where the level of the lent value comes from. */
const LENT = 'dial-lent';

/** What the modules do on their own: programs on the free knobs, and the value that a held key lends to the dial. */
export function useHelp(view: Profile, names: NameLookup, live: LiveStates, { lights }: ModuleLevels, style: MomentStyle, notify: (message: string) => void) {
  const [caught, setCaught] = useState<CaughtPrograms>({});
  const [lent, setLent] = useState<Action | null>(null);
  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribeHelp(setCaught, setLent);
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten()); };
  }, [notify]);
  const turn = turnOf(view, 'dial');
  const level = lent?.type === 'moduleBrightness' ? lights : live[LENT]?.value;
  const lentFace = useMemo((): Face | undefined => lent ? levelFace(lent, (lent.type === 'appVolume' || lent.type === 'obsVolume' || lent.type === 'haLevel' ? paramText(lent, names) : undefined) ?? actionName(lent.type), turn, level, style) : undefined, [lent, level, turn, style]);
  return { shown: useMemo(() => withCaught(view, caught), [view, caught]), lentFace };
}

/** Whether the windows are hidden by the action for when somebody comes in. */
export function useAway(onBack: () => void, notify: (message: string) => void): boolean {
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribeAway(({ on, microphoneMuted }) => { setAway(on); if (microphoneMuted) onBack(); });
    stop.then(isAway).then(setAway).catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten()); };
  }, [onBack, notify]);
  return away;
}
