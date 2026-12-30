import { useEffect, useMemo, useState } from 'react';
import type { CameraLevel } from './camera';
import { spotOf, type Deck } from './deck';
import { errorText } from './i18n';
import { inDesktopApp, subscribeCamera } from './lib';
import type { MomentStyle } from './momentStyles';
import type { Face } from './ScreenFace';
import { cameraFace } from './volumeNotice';

/** Long enough to read the value when there is no picture. */
const NOTICE_TIME = 1600;

/** The camera on the dial, only while it is being set. `newsHub` is for what was not started by a control. */
export function useCameraNotice(decks: Deck[], newsHub: number, style: MomentStyle, notify: (message: string) => void): { hub: number; face: Face } | undefined {
  const [level, setLevel] = useState<CameraLevel | null>(null);
  const [picture, setPicture] = useState<string | null>(null);
  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribeCamera(setLevel, setPicture);
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [notify]);
  useEffect(() => {
    if (!level || picture) return;
    const timeout = window.setTimeout(() => setLevel(null), NOTICE_TIME);
    return () => window.clearTimeout(timeout);
  }, [level, picture]);
  const face = useMemo(() => level ? cameraFace(level, style, picture ?? undefined) : undefined, [level, picture, style]);
  return face && { hub: (level!.control && spotOf(decks, level!.control)?.deck) || newsHub, face };
}
