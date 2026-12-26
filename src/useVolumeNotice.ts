import { useEffect, useMemo, useRef, useState } from 'react';
import { inDesktopApp, subscribeControls } from './lib';
import type { NameLookup } from './model';
import type { Face } from './ScreenFace';
import type { Profile } from './types';
import type { LiveStates } from './useHardware';
import { MovementWatch, NOTICE_TIME, volumeFace } from './volumeNotice';
import { errorText, t } from './i18n';
import type { MomentStyle } from './momentStyles';
import { songPlace } from './songTile';
import type { Song } from './useSurroundings';

/** For a moment replaces the screen of the dial with the name and the volume of the program whose fader or knob is moved. */
export function useVolumeNotice(view: Profile, names: NameLookup, live: LiveStates, enabled: boolean, style: MomentStyle, song: Song | undefined, notify: (message: string) => void): Face | undefined {
  const active = inDesktopApp() && enabled;
  const [moved, setMoved] = useState<string | null>(null);

  useEffect(() => {
    if (!active) return;
    const watch = new MovementWatch();
    let timeout: number | undefined;
    const stop = subscribeControls((event) => {
      const control = watch.next(event);
      if (control === undefined) return;
      setMoved(control);
      window.clearTimeout(timeout);
      if (control) timeout = window.setTimeout(() => { watch.stop(); setMoved(null); }, NOTICE_TIME);
    });
    stop.catch((error) => notify(t('Nie udało się śledzić faderów i pokręteł: {0}', errorText(error))));
    return () => { window.clearTimeout(timeout); setMoved(null); void stop.then((unlisten) => unlisten(), () => {}); };
  }, [active, notify]);

  const lookup = useRef(names);
  lookup.current = names;
  const level = moved ? live[moved]?.value : undefined;
  return useMemo(() => moved ? volumeFace(view, moved, lookup.current, level, style, songPlace(song)) : undefined, [view, moved, level, style, moved && view.bindings[moved]?.turn?.type === 'seek' ? song : undefined]);
}
