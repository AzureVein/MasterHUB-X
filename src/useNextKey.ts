import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { spotOf, type Deck } from './deck';
import { inDesktopApp, subscribeControls } from './lib';
import { LIT, answered, happened, likely, markOf, type Habits, type Open, type Shown } from './nextKey';
import { keepHabits, loadHabits as known, saveHabits } from './storage';

/** What was learnt is written at most this often. */
const SAVE_AFTER = 60_000;

/** The key that the user mostly presses after what has just happened, by the base. */
export function useNextKey(enabled: boolean, decks: Deck[], owners: string[], call: boolean, front: string | undefined): { hub: number; control: string } | undefined {
  const active = enabled && inDesktopApp();
  const [lit, setLit] = useState<{ place: string; hub: number; control: string }>();
  const open = useRef<Open[]>([]);
  const timers = useRef<{ light?: number; save?: number }>({});
  const latest = useRef({ decks, owners });
  latest.current = { decks, owners };
  const places = decks.map(({ pageId }, hub) => `${owners[hub]}/${pageId}`);

  const keep = (next: Habits) => {
    keepHabits(next);
    timers.current.save ??= window.setTimeout(() => { timers.current.save = undefined; saveHabits(); }, SAVE_AFTER);
  };
  const keysOn = (hub: number): Shown => Object.fromEntries(Object.entries(latest.current.decks[hub].view.bindings).flatMap(([control, { press }]) => control.startsWith('button-') && press ? [[control, markOf(press)]] : []));
  const light = (hub: number, control: string | undefined) => {
    window.clearTimeout(timers.current.light);
    const { decks, owners } = latest.current;
    setLit(control ? { hub, control, place: `${owners[hub]}/${decks[hub].pageId}` } : undefined);
    if (control) timers.current.light = window.setTimeout(() => setLit(undefined), LIT);
  };
  /** Every base learns for itself, but only one key is lit. */
  const note = useCallback((name: string, only?: number) => {
    let found: [number, string] | undefined;
    latest.current.owners.forEach((profile, hub) => {
      if ((only !== undefined && only !== hub) || latest.current.owners.indexOf(profile) !== hub && only === undefined) return;
      const best = likely(known()[profile]?.[name], keysOn(hub));
      if (best) found ??= [hub, best];
      keep(happened(known(), profile, name));
      open.current = [...open.current.filter((item) => item.name !== name || item.profile !== profile), { profile, name, at: Date.now() }];
    });
    if (found) light(...found);
  }, []);

  useEffect(() => { if (active && call) note('call'); }, [active, call, note]);
  useEffect(() => { if (active && front) note(`app:${front}`); }, [active, front, note]);
  useEffect(() => {
    if (!active) return;
    const stop = subscribeControls(({ controlType, controlIndex, eventType }) => {
      if (eventType !== 'buttonPressed' || controlType !== 'button') return;
      const spot = spotOf(latest.current.decks, `button-${controlIndex}`);
      if (!spot) return;
      const profile = latest.current.owners[spot.deck];
      const does = keysOn(spot.deck)[spot.control];
      light(spot.deck, undefined);
      if (does) keep(answered(known(), open.current, profile, spot.control, does, Date.now()));
      open.current = [];
      // Another page may have other keys in the same places.
      if (does) note(`key:${spot.control}@${spot.pageId}`, spot.deck);
    });
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [active, note]);
  // A key on the page that has just been opened may be the usual next one.
  const seen = places.join('\n');
  useEffect(() => {
    if (!active) return;
    const last = open.current.at(-1);
    const hub = last ? latest.current.owners.indexOf(last.profile) : -1;
    if (!last || hub < 0 || !last.name.startsWith('key:') || Date.now() - last.at > 2000) return;
    const habit = known()[last.profile]?.[last.name];
    // This time is counted already.
    const best = likely(habit, keysOn(hub), (habit?.times ?? 1) - 1);
    if (best) light(hub, best);
  }, [active, seen]);
  useEffect(() => () => { window.clearTimeout(timers.current.light); window.clearTimeout(timers.current.save); if (timers.current.save) saveHabits(); }, []);
  useEffect(() => { if (!active) { setLit(undefined); open.current = []; } }, [active]);
  return useMemo(() => active && lit && places[lit.hub] === lit.place ? { hub: lit.hub, control: lit.control } : undefined, [active, lit, seen]);
}
