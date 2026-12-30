import { useEffect, useRef, useState } from 'react';
import { spotOf, type Deck } from './deck';
import { errorText } from './i18n';
import { inDesktopApp, subscribeOtherSide } from './lib';
import { sideAction, sideTime } from './sides';

/** Longer than a timer of the browser can wait. */
const FAR = 2 ** 31 - 1;

/** Keys that show their other side now, for each base. */
export function useOtherSide(decks: Deck[], notify: (message: string) => void): string[][] {
  const [turned, setTurned] = useState<Record<string, number>>({});
  const latest = useRef(decks);
  latest.current = decks;
  const placeOf = (deck: number, { view, pageId }: Deck) => `${deck}/${view.id}/${pageId}/`;
  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribeOtherSide((name) => {
      const spot = spotOf(latest.current, name);
      if (!spot) return;
      const key = placeOf(spot.deck, latest.current[spot.deck]) + spot.control;
      const until = Date.now() + sideTime(sideAction(spot.view.bindings[spot.control])?.param);
      setTurned(({ [key]: old, ...rest }) => old > Date.now() ? rest : { ...rest, [key]: until });
    });
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [notify]);
  useEffect(() => {
    const next = Math.min(...Object.values(turned));
    if (!Number.isFinite(next)) return;
    const timeout = window.setTimeout(() => setTurned((all) => Object.fromEntries(Object.entries(all).filter(([, until]) => until > Date.now()))), Math.min(FAR, Math.max(0, next - Date.now()) + 5));
    return () => window.clearTimeout(timeout);
  }, [turned]);
  return decks.map((deck, index) => { const place = placeOf(index, deck); return Object.keys(turned).filter((key) => key.startsWith(place)).map((key) => key.slice(place.length)); });
}
