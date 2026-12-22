import { useEffect, useRef } from 'react';
import type { Displays } from './useDisplays';
import { dialAction, dialFunctions, type DialState } from './dialMenu';
import { type Face, renderFace } from './faces';
import { inDesktopApp, setLight, setScreen, setScreenBrightness } from './lib';
import { ACTIONS, DIAL_IDLE_IMAGE, defaultCaption, keyColor, paramText, type NameLookup } from './model';
import { LIGHT_IDS, toRgb } from './light';
import type { Profile, ScreenDevice } from './types';

/** Dragging a slider or typing a caption must not send every step. */
const SCREEN_DELAY = 150;

function faces(view: Profile, names: NameLookup, state: DialState, widget: Displays['widget']): [string, Face][] {
  const rotated = view.orientation === 'portrait';
  const keys = Array.from({ length: 15 }, (_, index): [string, Face] => {
    const id = `button-${index + 1}`;
    const look = view.looks[id] ?? {};
    const action = view.bindings[id]?.press;
    // A picture speaks for itself, so it gets a caption only when the user typed one.
    const title = look.label || (action && !look.image ? defaultCaption(action, names) : undefined);
    return [id, { screen: 'key', action, color: keyColor(action, look), image: look.image, title, widget: widget(id), rotated }];
  });
  const action = dialAction(view, state);
  const count = dialFunctions(view).length;
  // A picture would hide which function is chosen.
  const picture = view.dialMenu ? undefined : view.looks.dial?.image;
  const shown = widget('dial');
  return [...keys, ['dial', {
    screen: 'dial', action, color: '#ffffff', image: picture ?? (action ? undefined : DIAL_IDLE_IMAGE), title: action && ACTIONS[action.type].name, subtitle: action && paramText(action, names), widget: shown, rotated,
    ...(count ? { menu: { count, index: Math.min(state.index, count - 1), active: state.active } } : {}),
  }]];
}

const LIGHT_DEVICES: [device: string, prefix: string][] = [['base', 'base'], ['knobs', 'knob-'], ['faders', 'fader-']];

/** Keeps the real screens and lights the same as the active profile. The app sends them again after a reconnection. */
export function useOutputs(view: Profile, names: NameLookup, dialState: DialState, widget: Displays['widget'], notify: (message: string) => void) {
  const desktop = inDesktopApp();
  const shown = useRef(new Map<string, string>());
  const lookup = useRef(names);
  lookup.current = names;
  const signature = desktop ? JSON.stringify(faces(view, names, dialState, widget)) : '';
  const wanted = useRef(signature);
  wanted.current = signature;
  const sending = useRef(false);
  const lastView = useRef<Profile | null>(null);

  useEffect(() => {
    if (!signature) return;
    /** One at a time. A change that comes meanwhile is sent next, so a running clock never holds back the other screens. */
    const send = async () => {
      if (sending.current) return;
      sending.current = true;
      // React cannot draw the icons while it still runs this effect.
      await Promise.resolve();
      for (let done = ''; done !== wanted.current;) {
        done = wanted.current;
        for (const [screen, face] of JSON.parse(done) as [string, Face][]) {
          const key = JSON.stringify(face);
          if (shown.current.get(screen) === key) continue;
          try { await setScreen(screen, await renderFace(face)); } catch (error) { notify(`Nie udało się przygotować ekranu: ${String(error)}`); }
          // Also after a failure, so that the same problem is not reported on every change.
          shown.current.set(screen, key);
        }
      }
      sending.current = false;
    };
    // The dial and the clocks do not wait: Windows slows down timeouts of a minimized window.
    const edited = lastView.current !== view;
    lastView.current = view;
    if (!edited) { void send(); return; }
    const timeout = window.setTimeout(() => void send(), SCREEN_DELAY);
    return () => window.clearTimeout(timeout);
  }, [signature, view, notify]);

  useEffect(() => {
    if (!desktop) return;
    for (const [device, prefix] of LIGHT_DEVICES) {
      const elements = LIGHT_IDS.filter((id) => id.startsWith(prefix) && view.lights[id]).map((id) => {
        const light = view.lights[id];
        return { ...light, element: Number(id.split('-')[1] ?? 1), color: toRgb(light.color), color2: toRgb(light.color2) };
      });
      if (elements.length) setLight(device, elements).catch((error) => notify(`Nie udało się ustawić oświetlenia: ${String(error)}`));
    }
  }, [desktop, view.lights, notify]);

  useEffect(() => {
    if (!desktop) return;
    for (const [device, percent] of Object.entries(view.screens)) {
      setScreenBrightness(device as ScreenDevice, percent).catch((error) => notify(`Nie udało się ustawić jasności: ${String(error)}`));
    }
  }, [desktop, view.screens, notify]);
}
