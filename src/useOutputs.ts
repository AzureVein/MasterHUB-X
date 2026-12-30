import { useEffect, useRef } from 'react';
import type { Displays } from './useDisplays';
import { isDial, screensOf, stateOf, type Deck, type DialStates } from './deck';
import { globalOf } from './hubs';
import { controlsIn, moduleName, moduleWith, numberOfModule, onFirst } from './units';
import { renderFace } from './faces';
import { filmOf, sendFilm } from './animations';
import { inDesktopApp, playAnimation, playCountdown, turnPage, setLight, setScreen, setScreenBrightness } from './lib';
import { faceOf } from './looks';
import { SWEEPS } from './momentStyles';
import { MOTION_TIME, goesBack, onShowMotion, originKey, type PageMotion } from './pageMotion';
import { turnOf } from './orientation';
import type { Face } from './ScreenFace';
import { EFFECT, toRgb } from './light';
import { DEFAULT_LIGHT, DEFAULT_SCREEN, lightsAfter, lightsNow, screenLevel, type ModuleLevels } from './moduleLights';
import type { Light, Profile, ScreenDevice } from './types';
import { errorText, t } from './i18n';

/** Dragging a slider or typing a caption must not send every step. */
const SCREEN_DELAY = 150;

/** A base with what it shows. */
export interface OutDeck extends Deck { /** The profile and the page. */ place: string }
type Shown = [name: string, face: Face];
const BLACK = { screen: 'key', color: '', turn: 0, blank: true } satisfies Face;
/** Shown instead of everything while the user asks which base is which. */
const numberFace = (view: Profile, control: string, number: number): Face => ({ screen: isDial(control) ? 'dial' : 'key', turn: turnOf(view, moduleWith(control)), color: '#ffffff', textColor: '#ffffff', fill: '#6a3fd8', sign: { text: String(number) } });
const POINTED: Light = { ...DEFAULT_LIGHT, effect: EFFECT.breathing, color: '#ffffff', brightness: 100, speed: 90 };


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

/** Keeps the real screens and lights the same as the open pages. `notices` are faces for a moment, by the names of the dials. The app sends them again after a reconnection. */
export function useOutputs(decks: OutDeck[], dialStates: DialStates, { live, warning, dark, cover }: Displays, levels: ModuleLevels, notices: Record<string, Face>, motion: PageMotion, /** The base that shows its number. */ pointed: string | undefined, notify: (message: string) => void) {
  const desktop = inDesktopApp();
  const shown = useRef(new Map<string, string>());
  const place = decks.map((deck) => deck.place).join('\n');
  const views = useStableList(decks.map(({ view }) => view));
  const moving = useRef({ motion, decks });
  moving.current = { motion, decks };
  /** The page that each module with keys shows. */
  const shownPlaces = useRef(new Map<string, string>());
  const faceFor = ({ hub, view, names }: OutDeck, index: number, control: string, name: string): Face => pointed !== undefined && hub.unit === pointed ? numberFace(view, control, index + 1) : dark ? { ...BLACK, screen: isDial(control) ? 'dial' : 'key' } : cover ? cover.faces[name] ?? { ...BLACK, screen: isDial(control) ? 'dial' : 'key' } : notices[name] ?? faceOf(view, control, stateOf(dialStates, name), names, live(name));
  const signature = !desktop ? '' : JSON.stringify(decks.flatMap((deck, index) => screensOf(deck.hub).map((control): Shown => { const name = globalOf(deck.hub, control)!; return [name, faceFor(deck, index, control, name)]; })));
  const wanted = useRef(signature);
  wanted.current = signature;
  const sending = useRef(false);
  /** Films that could not be read. Their still picture stays. */
  const broken = useRef(new Set<string>());
  const lastView = useRef<Profile[] | null>(null);
  const lastPlace = useRef(place);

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
    /** Modules with keys under the names that the hardware uses, with the bases that they stand on. */
    const keyModules = () => moving.current.decks.flatMap((deck) => deck.hub.seats.keys.flatMap((seat) => seat === null ? [] : [{ module: moduleName('keys', seat), deck }]));
    const isFilm = (face: Face) => Boolean(face.animation ?? face.wall?.animation ?? face.wall?.scene) && !broken.current.has(filmOf(face));
    /** All keys at once, moving from the old page to the new one. */
    const changePage = async (list: Shown[], module: string, options: { back?: boolean; fresh?: boolean }) => {
      const own = new Set(controlsIn(module));
      const keys = list.filter(([screen]) => own.has(screen));
      if (keys.length !== own.size) return;
      const pictures = await Promise.all(keys.map(([, face]) => renderFace(face)));
      const pixels = new Uint8Array(pictures.length * pictures[0].length);
      pictures.forEach((picture, index) => pixels.set(picture, index * picture.length));
      const { motion } = moving.current;
      const number = numberOfModule(module);
      await turnPage(pixels, { module: number, motion, from: originKey(number), turned: keys[0][1].turn, ...options });
      for (const [screen, face] of keys) {
        const key = JSON.stringify(face);
        shown.current.set(screen, key);
        if (isFilm(face)) void startFilm(screen, face, key, MOTION_TIME);
      }
    };
    onShowMotion(() => {
      if (sending.current || moving.current.motion === 'none') return;
      Promise.all(keyModules().map(({ module }) => changePage(JSON.parse(wanted.current), module, { fresh: true }))).catch((error) => notify(t('Nie udało się przygotować ekranu: {0}', errorText(error))));
    });
    /** One at a time. A change that comes meanwhile is sent next, so a running clock never holds back the other screens. */
    const send = async () => {
      if (sending.current) return;
      sending.current = true;
      // React cannot draw the icons while it still runs this effect.
      await Promise.resolve();
      for (let done = ''; done !== wanted.current;) {
        done = wanted.current;
        const list = JSON.parse(done) as Shown[];
        const animated = moving.current.motion !== 'none';
        const turned = new Set<string>();
        for (const { module, deck } of keyModules()) {
          const from = shownPlaces.current.get(module);
          shownPlaces.current.set(module, deck.place);
          if (!animated || from === undefined || from === deck.place) continue;
          for (const key of controlsIn(module)) turned.add(key);
          // One at a time is still possible when this fails.
          await changePage(list, module, { back: goesBack(from, deck.place, deck.view.pages) }).catch((error) => notify(t('Nie udało się przygotować ekranu: {0}', errorText(error))));
        }
        for (const [screen, face] of list) {
          const key = JSON.stringify(face);
          if (shown.current.get(screen) === key) continue;
          try {
            const film = isFilm(face);
            const moves = await startCountdown(screen, face) || film && await playAnimation(screen, filmOf(face), await renderFace(face, true));
            if (!moves) await setScreen(screen, await renderFace(face), turned.has(screen) || (isDial(screen) && turned.size > 0) || (animated && otherSong(shown.current.get(screen), face)));
            if (film && !moves) void startFilm(screen, face, key, 400);
          } catch (error) { notify(t('Nie udało się przygotować ekranu: {0}', errorText(error))); }
          // Also after a failure, so that the same problem is not reported on every change.
          shown.current.set(screen, key);
        }
      }
      sending.current = false;
    };
    // The dial and the clocks do not wait: Windows slows down timeouts of a minimized window.
    const edited = lastView.current !== views && lastPlace.current === place;
    lastView.current = views;
    lastPlace.current = place;
    if (!edited || document.hidden) { void send(); return; }
    const timeout = window.setTimeout(() => void send(), SCREEN_DELAY);
    return () => window.clearTimeout(timeout);
  }, [signature, views, place, notify]);

  /** Everything on each base that has got a light so far: from a theme, from a warning, or from the level of a program on a free knob. */
  const lit = useRef(new Map<string, Set<string>>());
  /** What each module has got last. */
  const sent = useRef(new Map<string, string>());
  /** Only what has changed since the last time. After a failure it goes again with the next change. */
  const sendOnce = (key: string, value: unknown, send: () => Promise<void>, failed: (error: unknown) => string) => {
    const text = JSON.stringify(value);
    if (sent.current.get(key) === text) return;
    sent.current.set(key, text);
    send().catch((error) => { sent.current.delete(key); notify(failed(error)); });
  };
  useEffect(() => {
    if (!desktop) return;
    for (const { hub, view } of moving.current.decks) {
      const known = lit.current.get(hub.unit) ?? new Set<string>();
      lit.current.set(hub.unit, known);
      const plain = lightsNow(cover ? cover.lights(view.lights) : view.lights, levels, warning, dark);
      const now = pointed === hub.unit && pointed !== undefined ? { ...plain, base: POINTED } : plain;
      // The modules do not go back to their own light, so the usual one comes after these.
      const lights = lightsAfter(known, now, { levels, dark });
      for (const id of Object.keys(now)) known.add(id);
      const modules = [...(hub.base || hub.unit === '' ? [{ device: hub.base ?? 'base', ids: ['base'] }] : []), ...(['knobs', 'faders'] as const).flatMap((kind) => hub.seats[kind].flatMap((seat, module) => seat === null ? [] : [{ device: moduleName(kind, seat), ids: controlsIn(moduleName(kind, module)) }]))];
      for (const { device, ids } of modules) {
        const elements = ids.flatMap((id, index) => {
          // The theme has one set of lights for all modules of a kind.
          const light = lights[id] ?? lights[onFirst(id)];
          return light ? [{ ...light, element: index + 1, color: toRgb(light.color), color2: toRgb(light.color2) }] : [];
        });
        if (elements.length) sendOnce(`light-${device}`, elements, () => setLight(device, elements), (error) => t('Nie udało się ustawić oświetlenia: {0}', errorText(error)));
      }
    }
  }, [desktop, views, place, levels, warning, dark, cover?.lights, pointed, notify]);

  const dimmed = useRef(false);
  useEffect(() => {
    if (!desktop) return;
    dimmed.current ||= levels.screens < 100 || cover?.brightness !== undefined;
    for (const { hub, view } of moving.current.decks) for (const kind of ['keys', 'dial'] as const satisfies ScreenDevice[]) {
      const percent = screenLevel(cover?.brightness ?? view.screens[kind] ?? (dimmed.current ? DEFAULT_SCREEN : undefined), levels);
      if (percent === undefined) continue;
      for (const seat of hub.seats[kind]) if (seat !== null) { const device = moduleName(kind, seat); sendOnce(`brightness-${device}`, percent, () => setScreenBrightness(device, percent), (error) => t('Nie udało się ustawić jasności: {0}', errorText(error))); }
    }
  }, [desktop, views, place, levels.screens, cover?.brightness, notify]);
}

/** The same list as before while it has the same items. */
function useStableList<T>(items: T[]): T[] {
  const kept = useRef(items);
  if (kept.current.length !== items.length || items.some((item, index) => item !== kept.current[index])) kept.current = items;
  return kept.current;
}
