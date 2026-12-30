import { useEffect, useMemo, useRef, useState } from 'react';
import { hubsNow, localOf, rememberUnits, type Hub, type HubSetup } from './hubs';
import { inDesktopApp, subscribeControls } from './lib';
import { controlOfEvent } from './useHardware';
import type { DeviceStatus } from './types';

/** The same object as before while nothing in it has changed. */
export function useStable<T>(value: T): T {
  const kept = useRef(value);
  if (kept.current !== value && JSON.stringify(kept.current) !== JSON.stringify(value)) kept.current = value;
  return kept.current;
}

/** `useMemo` for every item of a list. The list stays the same while no item has changed. */
export function useEach<T, R>(items: T[], needs: (item: T, index: number) => unknown[], make: (item: T, index: number) => R): R[] {
  const kept = useRef<{ needs: unknown[]; result: R }[]>([]);
  const list = useRef<R[]>([]);
  kept.current = items.map((item, index) => {
    const [old, now] = [kept.current[index], needs(item, index)];
    return old && old.needs.length === now.length && old.needs.every((need, at) => Object.is(need, now[at])) ? old : { needs: now, result: make(item, index) };
  });
  if (list.current.length !== kept.current.length || kept.current.some(({ result }, index) => result !== list.current[index])) list.current = kept.current.map(({ result }) => result);
  return list.current;
}

/** The bases that are connected, and the one that was used last. New ones are remembered. */
export function useHubs(known: HubSetup[], devices: DeviceStatus[], onNew: (setups: HubSetup[]) => void): { setups: HubSetup[]; hubs: Hub[]; touched: number } {
  const setups = useMemo(() => rememberUnits(known, devices), [known, devices]);
  const save = useRef(onNew);
  save.current = onNew;
  useEffect(() => { if (setups !== known) save.current(setups); }, [setups, known]);
  const hubs = useStable(useMemo(() => hubsNow(setups, devices), [setups, devices]));
  const [touched, setTouched] = useState('');
  const several = hubs.length > 1;
  const latest = useRef(hubs);
  latest.current = hubs;
  useEffect(() => {
    if (!inDesktopApp() || !several) return;
    // A fader may move a little by itself.
    const stop = subscribeControls((event) => {
      if (event.controlType === 'fader' || event.controlType === 'base') return;
      const place = localOf(latest.current, controlOfEvent(event));
      if (place) setTouched(latest.current[place.hub].unit);
    });
    stop.catch(() => {});
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [several]);
  return { setups, hubs, touched: Math.max(0, hubs.findIndex(({ unit }) => unit === touched)) };
}
