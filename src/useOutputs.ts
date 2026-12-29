import { useEffect, useRef } from 'react';
import type { Displays } from './useDisplays';
import type { DialState } from './dialMenu';
import { renderFace } from './faces';
import { filmOf, sendFilm } from './animations';
import { inDesktopApp, playAnimation, playCountdown, turnPage, setLight, setScreen, setScreenBrightness } from './lib';
import { faceOf } from './looks';
import { SWEEPS } from './momentStyles';
import { MOTION_TIME, goesBack, onShowMotion, originKey, type PageMotion } from './pageMotion';
import { turnOf } from './orientation';
import type { NameLookup } from './model';
import type { Face } from './ScreenFace';
import { LIGHT_IDS, toRgb } from './light';
import { DEFAULT_SCREEN, lightsAfter, lightsNow, screenLevel, type ModuleLevels } from './moduleLights';
import type { Profile, ScreenDevice } from './types';
import { errorText, t } from './i18n';

/** Dragging a slider or typing a caption must not send every step. */
const SCREEN_DELAY = 150;

const SCREENS = ['dial', ...Array.from({ length: 15 }, (_, index) => `button-${index + 1}`)];
const BLACK = { screen: 'key', color: '', turn: 0, blank: true } satisfies Face;
const faces = (view: Profile, names: NameLookup, state: DialState, live: Displays['live'], notice?: Face) => SCREENS.map((id): [string, Face] => [id, (id === 'dial' && notice) || faceOf(view, id, state, names, live(id))]);

const LIGHT_DEVICES: [device: string, prefix: string][] = [['base', 'base'], ['knobs', 'knob-'], ['faders', 'fader-']];

/** The native part moves what is left of the time, so the picture is sent only twice: full and empty. */
async function startCountdown(screen: string, face: Face): Promise<boolean> {
  const { countdown, ...moment } = face.moment ?? {};
  if (!countdown || !face.moment) return false;
  const [full, empty] = await Promise.all([1, 0].map((ring) => renderFace({ ...face, moment: { ...moment, ring } as Face['moment'] })));
  const pictures = new Uint8Array(full.length * 2);
  pictures.set(full);
  pictures.set(empty, full.length);
  await playCountdown(screen, pictures, { sweep: SWEEPS[face.moment.style], turn: face.turn, left: Math.max(0, countdown.came + countdown.stays - Date.now()), stays: countdown.stays });
  return true;
}

/** Another track than before on the same screen. */
function otherSong(before: string | undefined, face: Face): boolean {
  const trackOf = ({ song, part }: Face) => part?.track ?? song?.track ?? (song && `${song.title}\n${song.artist}`);
  const [old, track] = [before && trackOf(JSON.parse(before) as Face), trackOf(face)];
  return Boolean(old && track && old !== track);
}

/** `place` is the profile and the page. Keeps the real screens and lights the same as the active profile. The app sends them again after a reconnection. */
export function useOutputs(view: Profile, names: NameLookup, dialState: DialState, { live, warning, dark, cover }: Displays, levels: ModuleLevels, notice: Face | undefined, motion: PageMotion, place: string, notify: (message: string) => void) {
  const desktop = inDesktopApp();
  const shown = useRef(new Map<string, string>());
  const lookup = useRef(names);
  lookup.current = names;
  const wantedPlace = useRef(place);
  wantedPlace.current = place;
  const moving = useRef({ motion, view });
  moving.current = { motion, view };
  const shownPlace = useRef(place);
  const signature = !desktop ? '' : JSON.stringify(dark ? SCREENS.map((id) => [id, { ...BLACK, screen: id === 'dial' ? 'dial' : 'key' }]) : cover ? SCREENS.map((id) => [id, cover.faces[id]]) : faces(view, names, dialState, live, notice));
  const wanted = useRef(signature);
  wanted.current = signature;
  const sending = useRef(false);
  /** Films that could not be read. Their still picture stays. */
  const broken = useRef(new Set<string>());
  const lastView = useRef<Profile | null>(null);

  useEffect(() => {
    if (!signature) return;
    /** The frames may take a while, so the still picture is shown until then. */
    const startFilm = async (screen: string, face: Face, key: string, wait: number) => {
      const film = filmOf(face);
      const isShown = () => shown.current.get(screen) === key;
      try {
        // The picture may still be moved with a slider, or the page may still be changing.
        await new Promise((resolve) => setTimeout(resolve, wait));
        if (!isShown()) return;
        const cover = await renderFace(face, true);
        if (!isShown() || await playAnimation(screen, film, cover)) return;
        await sendFilm(face);
        if (isShown()) await playAnimation(screen, film, cover);
      } catch (error) { broken.current.add(film); notify(t('Nie udało się odtworzyć animacji: {0}', errorText(error))); }
    };
    const isFilm = (face: Face) => Boolean(face.animation ?? face.wall?.animation ?? face.wall?.scene) && !broken.current.has(filmOf(face));
    /** All keys at once, moving from the old page to the new one. */
    const changePage = async (list: [string, Face][], options: { back?: boolean; fresh?: boolean }) => {
      const keys = list.filter(([screen]) => screen !== 'dial');
      const pictures = await Promise.all(keys.map(([, face]) => renderFace(face)));
      const pixels = new Uint8Array(pictures.length * pictures[0].length);
      pictures.forEach((picture, index) => pixels.set(picture, index * picture.length));
      const { motion, view } = moving.current;
      await turnPage(pixels, { motion, from: originKey(), turned: turnOf(view, 'keys'), ...options });
      for (const [screen, face] of keys) {
        const key = JSON.stringify(face);
        shown.current.set(screen, key);
        if (isFilm(face)) void startFilm(screen, face, key, MOTION_TIME);
      }
    };
    onShowMotion(() => {
      if (sending.current || moving.current.motion === 'none') return;
      changePage(JSON.parse(wanted.current), { fresh: true }).catch((error) => notify(t('Nie udało się przygotować ekranu: {0}', errorText(error))));
    });
    /** One at a time. A change that comes meanwhile is sent next, so a running clock never holds back the other screens. */
    const send = async () => {
      if (sending.current) return;
      sending.current = true;
      // React cannot draw the icons while it still runs this effect.
      await Promise.resolve();
      for (let done = ''; done !== wanted.current;) {
        done = wanted.current;
        const [from, to] = [shownPlace.current, wantedPlace.current];
        const list = JSON.parse(done) as [string, Face][];
        const animated = moving.current.motion !== 'none';
        const turning = animated && from !== to;
        shownPlace.current = to;
        // One at a time is still possible when this fails.
        if (turning) await changePage(list, { back: goesBack(from, to, moving.current.view.pages) }).catch((error) => notify(t('Nie udało się przygotować ekranu: {0}', errorText(error))));
        for (const [screen, face] of list) {
          const key = JSON.stringify(face);
          if (shown.current.get(screen) === key) continue;
          try {
            const film = isFilm(face);
            const moves = await startCountdown(screen, face) || film && await playAnimation(screen, filmOf(face), await renderFace(face, true));
            if (!moves) await setScreen(screen, await renderFace(face), turning || (animated && otherSong(shown.current.get(screen), face)));
            if (film && !moves) void startFilm(screen, face, key, 400);
          } catch (error) { notify(t('Nie udało się przygotować ekranu: {0}', errorText(error))); }
          // Also after a failure, so that the same problem is not reported on every change.
          shown.current.set(screen, key);
        }
      }
      sending.current = false;
    };
    // The dial and the clocks do not wait: Windows slows down timeouts of a minimized window.
    const edited = lastView.current !== view && shownPlace.current === place;
    lastView.current = view;
    if (!edited || document.hidden) { void send(); return; }
    const timeout = window.setTimeout(() => void send(), SCREEN_DELAY);
    return () => window.clearTimeout(timeout);
  }, [signature, view, place, notify]);

  /** Everything that has got a light so far: from a theme, from a warning, or from the level of a program on a free knob. */
  const lit = useRef(new Set<string>());
  useEffect(() => {
    if (!desktop) return;
    const now = lightsNow(cover ? cover.lights(view.lights) : view.lights, levels, warning, dark);
    // The modules do not go back to their own light, so the usual one comes after these.
    const lights = lightsAfter(lit.current, now, { levels, dark });
    for (const id of Object.keys(now)) lit.current.add(id);
    for (const [device, prefix] of LIGHT_DEVICES) {
      const elements = LIGHT_IDS.filter((id) => id.startsWith(prefix) && lights[id]).map((id) => {
        const light = lights[id];
        return { ...light, element: Number(id.split('-')[1] ?? 1), color: toRgb(light.color), color2: toRgb(light.color2) };
      });
      if (elements.length) setLight(device, elements).catch((error) => notify(t('Nie udało się ustawić oświetlenia: {0}', errorText(error))));
    }
  }, [desktop, view.lights, levels, warning, dark, cover?.lights, notify]);

  const dimmed = useRef(false);
  useEffect(() => {
    if (!desktop) return;
    dimmed.current ||= levels.screens < 100 || cover?.brightness !== undefined;
    for (const device of ['keys', 'dial'] as const satisfies ScreenDevice[]) {
      const percent = screenLevel(cover?.brightness ?? view.screens[device] ?? (dimmed.current ? DEFAULT_SCREEN : undefined), levels);
      if (percent !== undefined) setScreenBrightness(device, percent).catch((error) => notify(t('Nie udało się ustawić jasności: {0}', errorText(error))));
    }
  }, [desktop, view.screens, levels.screens, cover?.brightness, notify]);
}
