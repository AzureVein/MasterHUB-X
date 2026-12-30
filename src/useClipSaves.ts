import { useEffect, useState } from 'react';
import type { ClipState } from './clipSave';
import { errorText } from './i18n';
import { inDesktopApp, subscribeClipSaves } from './lib';

/** Long enough to be noticed in a game. */
const SHOWN = 5000;

/** Clips that are being saved, or have just been saved, by the key that has started it. */
export function useClipSaves(notify: (message: string) => void): Record<string, ClipState> {
  const [clips, setClips] = useState<Record<string, ClipState>>({});
  useEffect(() => {
    if (!inDesktopApp()) return;
    const timers = new Map<string, number>();
    const stop = subscribeClipSaves((control, state) => {
      window.clearTimeout(timers.get(control));
      setClips((all) => ({ ...all, [control]: state }));
      if (state !== 'saving') timers.set(control, window.setTimeout(() => setClips(({ [control]: _, ...rest }) => rest), SHOWN));
    });
    stop.catch((error) => notify(errorText(error)));
    return () => { timers.forEach((timer) => window.clearTimeout(timer)); void stop.then((unlisten) => unlisten(), () => {}); };
  }, [notify]);
  return clips;
}
