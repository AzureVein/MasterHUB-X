import { useEffect, useRef } from 'react';
import type { Displays } from './useDisplays';
import type { DialState } from './dialMenu';
import { renderFace } from './faces';
import { inDesktopApp, setLight, setScreen, setScreenBrightness } from './lib';
import { faceOf } from './looks';
import type { NameLookup } from './model';
import type { Face } from './ScreenFace';
import { LIGHT_IDS, toRgb } from './light';
import { DEFAULT_LIGHT, DEFAULT_SCREEN, lightsNow, screenLevel, type ModuleLevels } from './moduleLights';
import type { Profile, ScreenDevice } from './types';
import { errorText, t } from './i18n';

/** Dragging a slider or typing a caption must not send every step. */
const SCREEN_DELAY = 150;

const SCREENS = ['dial', ...Array.from({ length: 15 }, (_, index) => `button-${index + 1}`)];
const BLACK = { screen: 'key', color: '', turn: 0, blank: true } satisfies Face;
const faces = (view: Profile, names: NameLookup, state: DialState, live: Displays['live'], notice?: Face) => SCREENS.map((id): [string, Face] => [id, (id === 'dial' && notice) || faceOf(view, id, state, names, live(id))]);

const LIGHT_DEVICES: [device: string, prefix: string][] = [['base', 'base'], ['knobs', 'knob-'], ['faders', 'fader-']];

/** `onlyShown` are knobs whose light is only for a while. Keeps the real screens and lights the same as the active profile. The app sends them again after a reconnection. */
export function useOutputs(view: Profile, names: NameLookup, dialState: DialState, { live, warning, dark }: Displays, levels: ModuleLevels, notice: Face | undefined, onlyShown: string, notify: (message: string) => void) {
  const desktop = inDesktopApp();
  const shown = useRef(new Map<string, string>());
  const lookup = useRef(names);
  lookup.current = names;
  const signature = !desktop ? '' : JSON.stringify(dark ? SCREENS.map((id) => [id, { ...BLACK, screen: id === 'dial' ? 'dial' : 'key' }]) : faces(view, names, dialState, live, notice));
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
          try { await setScreen(screen, await renderFace(face)); } catch (error) { notify(t('Nie udało się przygotować ekranu: {0}', errorText(error))); }
          // Also after a failure, so that the same problem is not reported on every change.
          shown.current.set(screen, key);
        }
      }
      sending.current = false;
    };
    // The dial and the clocks do not wait: Windows slows down timeouts of a minimized window.
    const edited = lastView.current !== view;
    lastView.current = view;
    if (!edited || document.hidden) { void send(); return; }
    const timeout = window.setTimeout(() => void send(), SCREEN_DELAY);
    return () => window.clearTimeout(timeout);
  }, [signature, view, notify]);

  /** Lights that the profile does not have: a warning, or the level of a program on a free knob. */
  const lent = useRef(new Set<string>());
  useEffect(() => {
    if (!desktop) return;
    const now = lightsNow(view.lights, levels, warning, dark);
    // The modules do not go back to their own light, so the usual one comes after these.
    const lights = { ...Object.fromEntries([...lent.current].map((id) => [id, DEFAULT_LIGHT])), ...now };
    if (warning) lent.current.add('base');
    for (const id of onlyShown ? onlyShown.split(',') : []) lent.current.add(id);
    for (const [device, prefix] of LIGHT_DEVICES) {
      const elements = LIGHT_IDS.filter((id) => id.startsWith(prefix) && lights[id]).map((id) => {
        const light = lights[id];
        return { ...light, element: Number(id.split('-')[1] ?? 1), color: toRgb(light.color), color2: toRgb(light.color2) };
      });
      if (elements.length) setLight(device, elements).catch((error) => notify(t('Nie udało się ustawić oświetlenia: {0}', errorText(error))));
    }
  }, [desktop, view.lights, levels, warning, dark, onlyShown, notify]);

  const dimmed = useRef(false);
  useEffect(() => {
    if (!desktop) return;
    dimmed.current ||= levels.screens < 100;
    for (const device of ['keys', 'dial'] as const satisfies ScreenDevice[]) {
      const percent = screenLevel(view.screens[device] ?? (dimmed.current ? DEFAULT_SCREEN : undefined), levels);
      if (percent !== undefined) setScreenBrightness(device, percent).catch((error) => notify(t('Nie udało się ustawić jasności: {0}', errorText(error))));
    }
  }, [desktop, view.screens, levels.screens, notify]);
}
