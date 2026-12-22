import { useEffect, useRef } from 'react';
import { dialAction, dialFunctions, type DialState } from './dialMenu';
import { type Face, renderFace } from './faces';
import { inDesktopApp, setLight, setScreen, setScreenBrightness } from './lib';
import { ACTIONS, DIAL_IDLE_IMAGE, defaultCaption, keyColor, paramText, type NameLookup } from './model';
import { LIGHT_IDS, toRgb } from './light';
import type { Profile, ScreenDevice } from './types';

/** Dragging a slider or typing a caption must not send every step. */
const SCREEN_DELAY = 150;
/** Turning the dial through its functions should show each of them. */
const DIAL_DELAY = 30;

function faces(view: Profile, names: NameLookup, state: DialState): [string, Face][] {
  const rotated = view.orientation === 'portrait';
  const keys = Array.from({ length: 15 }, (_, index): [string, Face] => {
    const id = `button-${index + 1}`;
    const look = view.looks[id] ?? {};
    const action = view.bindings[id]?.press;
    // A picture speaks for itself, so it gets a caption only when the user typed one.
    const title = look.label || (action && !look.image ? defaultCaption(action, names) : undefined);
    return [id, { screen: 'key', action, color: keyColor(action, look), image: look.image, title, rotated }];
  });
  const action = dialAction(view, state);
  const count = dialFunctions(view).length;
  // A picture would hide which function is chosen.
  const picture = view.dialMenu ? undefined : view.looks.dial?.image;
  return [...keys, ['dial', {
    screen: 'dial', action, color: '#ffffff', image: picture ?? (action ? undefined : DIAL_IDLE_IMAGE), title: action && ACTIONS[action.type].name, subtitle: action && paramText(action, names), rotated,
    ...(count ? { menu: { count, index: Math.min(state.index, count - 1), active: state.active } } : {}),
  }]];
}

const LIGHT_DEVICES: [device: string, prefix: string][] = [['base', 'base'], ['knobs', 'knob-'], ['faders', 'fader-']];

/** Keeps the real screens and lights the same as the active profile. The app sends them again after a reconnection. */
export function useOutputs(view: Profile, names: NameLookup, dialState: DialState, notify: (message: string) => void) {
  const desktop = inDesktopApp();
  const shown = useRef(new Map<string, string>());
  const lookup = useRef(names);
  lookup.current = names;
  const signature = desktop ? JSON.stringify(faces(view, names, dialState)) : '';
  const lastDial = useRef(dialState);

  useEffect(() => {
    if (!signature) return;
    let current = true;
    const delay = lastDial.current === dialState ? SCREEN_DELAY : DIAL_DELAY;
    lastDial.current = dialState;
    const timeout = window.setTimeout(async () => {
      for (const [screen, face] of JSON.parse(signature) as [string, Face][]) {
        const wanted = JSON.stringify(face);
        if (shown.current.get(screen) === wanted) continue;
        try {
          const pixels = await renderFace(face);
          if (!current) return;
          await setScreen(screen, pixels);
        } catch (error) { notify(`Nie udało się przygotować ekranu: ${String(error)}`); }
        // Also after a failure, so that the same problem is not reported on every change.
        shown.current.set(screen, wanted);
      }
    }, delay);
    return () => { current = false; window.clearTimeout(timeout); };
  }, [signature, dialState, notify]);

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
