import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { dialAction, dialSlot, type DialState } from './dialMenu';
import { ROOT_PAGE } from './keyPages';
import { inDesktopApp, setAlarm, subscribeDisplays, watchDisplays } from './lib';
import type { Action, Gesture, Profile } from './types';
import { clock, gauge, isMetric, isOver, pressTimer, timer, timerLength, type Metric, type Readings, type TimerState, type Widget } from './widgets';

/** Asks this many times before saying that the computer does not provide a value. */
const PATIENCE = 4;
const KEYS = Array.from({ length: 15 }, (_, index) => `button-${index + 1}`);
const isTimer = (action?: Action): action is Action => action?.type === 'timer' || action?.type === 'stopwatch';

export interface Displays {
  /** What the screen of the dial or of a key shows, if it is not an ordinary icon. */
  widget: (control: string) => Widget | undefined;
  /** Starts, pauses or resets a timer. */
  press: (control: string, slot: Gesture, reset: boolean) => void;
  isMissing: (metric: string) => boolean;
}

/** Runs the gauges, clocks and timers. Timers of other pages and profiles go on in the background. */
export function useDisplays(profiles: Profile[], view: Profile, pageId: string, dialState: DialState, notify: (message: string) => void): Displays {
  const desktop = inDesktopApp();
  const [now, setNow] = useState(Date.now);
  const [readings, setReadings] = useState<Readings>({});
  const [misses, setMisses] = useState<Partial<Record<Metric, number>>>({});
  const [timers, setTimers] = useState<Record<string, TimerState>>({});

  const idOf = (control: string, slot: Gesture) => [view.id, control === 'dial' ? '' : pageId, control, slot].join('/');
  const actionOf = (control: string) => control === 'dial' ? dialAction(view, dialState) : view.bindings[control]?.press;
  const slotOf = (control: string): Gesture => control === 'dial' ? dialSlot(view, dialState) : 'press';

  const press = (control: string, slot: Gesture, reset: boolean) => {
    const action = view.bindings[control]?.[slot];
    if (!isTimer(action)) return;
    const id = idOf(control, slot);
    const time = Date.now();
    if (isOver(action, timers[id], time)) void setAlarm(false);
    setNow(time);
    setTimers(({ [id]: old, ...rest }) => {
      const next = pressTimer(action, old, time, reset);
      return next ? { ...rest, [id]: next } : rest;
    });
  };

  const onPress = useRef((_control: string, _reset: boolean) => {});
  onPress.current = (control, reset) => press(control, slotOf(control), reset);
  useEffect(() => {
    if (!desktop) return;
    const stop = subscribeDisplays((new_) => {
      setNow(Date.now());
      if (!new_) return;
      setReadings(new_);
      setMisses((old) => Object.fromEntries(Object.entries(new_).map(([metric, reading]) => [metric, reading ? 0 : (old[metric as Metric] ?? 0) + 1])));
    }, (control, reset) => onPress.current(control, reset));
    stop.catch((error) => notify(`Nie udało się uruchomić wskaźników: ${String(error)}`));
    return () => { void stop.then((unlisten) => unlisten()); };
  }, [desktop, notify]);

  // The sound comes also when the timer is on another page or in another profile.
  useEffect(() => {
    for (const [id, state] of Object.entries(timers)) {
      const [profileId, page, control, slot] = id.split('/');
      const profile = profiles.find((item) => item.id === profileId);
      const bindings = page && page !== ROOT_PAGE ? profile?.pages.find((item) => item.id === page)?.bindings : profile?.bindings;
      const action = bindings?.[control]?.[slot as Gesture];
      if (!isTimer(action)) setTimers(({ [id]: _, ...rest }) => rest);
      else if (!state.rung && isOver(action, state, now)) {
        setTimers((all) => ({ ...all, [id]: { ...state, rung: true } }));
        void setAlarm(true);
        notify(`Minutnik: minęło ${timerLength(action) / 60_000} min.`);
      }
    }
  }, [timers, now, profiles, notify]);

  const shown = ['dial', ...KEYS].map(actionOf);
  const metrics = [...new Set(shown.map((action) => action?.type === 'gauge' ? action.param : undefined).filter(isMetric))].sort().join();
  const ticks = shown.some((action) => action?.type === 'clock') || Object.values(timers).some((state) => state.since !== undefined);
  useEffect(() => {
    if (desktop) watchDisplays({ metrics: metrics ? metrics.split(',') : [], ticks }).catch((error) => notify(`Nie udało się uruchomić wskaźników: ${String(error)}`));
  }, [desktop, metrics, ticks, notify]);

  const widget = (control: string): Widget | undefined => {
    const action = actionOf(control);
    if (!action) return undefined;
    const label = view.looks[control]?.label;
    const named = (result: Widget) => label && !result.state ? { ...result, label } : result;
    if (action.type === 'gauge' && isMetric(action.param)) return named(gauge(action.param, readings[action.param]));
    if (action.type === 'clock') return named(clock(now, action.param));
    if (isTimer(action)) return named(timer(action, timers[idOf(control, slotOf(control))], now));
    return undefined;
  };
  const isMissing = useCallback((metric: string) => isMetric(metric) && (misses[metric] ?? 0) >= PATIENCE, [misses]);
  return useMemo(() => ({ widget, press, isMissing }), [now, readings, timers, view, pageId, dialState, isMissing]);
}
