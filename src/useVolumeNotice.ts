import { useEffect, useMemo, useRef, useState } from 'react';
import { inDesktopApp, subscribeControls } from './lib';
import { spotOf, type Deck } from './deck';
import type { Face } from './ScreenFace';
import type { LiveStates } from './useHardware';
import { MovementWatch, NOTICE_TIME, volumeFace } from './volumeNotice';
import { errorText, t } from './i18n';
import type { MomentStyle } from './momentStyles';
import { songPlace } from './songTile';
import type { Song } from './useSurroundings';

/** For a moment replaces the screen of the dial with the name and the volume of the program whose fader or knob is moved. */
export function useVolumeNotice(decks: Deck[], live: LiveStates, enabled: boolean, style: MomentStyle, song: Song | undefined, notify: (message: string) => void): { hub: number; face: Face } | undefined {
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

  const spot = moved ? spotOf(decks, moved) : undefined;
  const [view, control] = [spot?.view, spot?.control];
  const lookup = useRef(decks);
  lookup.current = decks;
  const level = moved ? live[moved]?.value : undefined;
  const face = useMemo(() => view && control ? volumeFace(view, control, lookup.current[spot!.deck].names, level, style, songPlace(song)) : undefined, [view, control, level, style, control && view?.bindings[control]?.turn?.type === 'seek' ? song : undefined]);
  return spot && face ? { hub: spot.deck, face } : undefined;
}
