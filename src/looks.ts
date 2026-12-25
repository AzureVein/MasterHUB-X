import { dialFunctions, dialSlot, isMenuSlot, lookKey, type DialState } from './dialMenu.ts';
import { turnOf } from './orientation.ts';
import { DIAL_IDLE_IMAGE, actionTitle, defaultCaption, isTimer, keyColor, paramText, type NameLookup } from './model.ts';
import type { Face } from './ScreenFace.tsx';
import type { Action, Gesture, KeyLook, Profile, Show } from './types.ts';
import type { ObsStatus } from './obs.ts';
import type { Song } from './useSurroundings.ts';
import { wallOf } from './wallpaper.ts';
import type { Widget } from './widgets.ts';
import { t } from './i18n.ts';

/** Range of both sizes in percent. */
export const SIZE_RANGE = { min: 60, max: 180 };

export interface ScreenContent {
  look: KeyLook;
  /** The action whose icon is shown while the user has not chosen anything else. */
  action?: Action;
  show?: Show;
  /** The gesture with the timer to show. */
  timer?: Gesture;
}

/** What the screen of a key or of the dial shows. It does not depend on what the control does, unless nothing was chosen. */
export function screenContent(profile: Profile, control: string, state: DialState): ScreenContent {
  const slot: Gesture = control === 'dial' ? dialSlot(profile, state) : 'press';
  const bindings = profile.bindings[control] ?? {};
  const look = profile.looks[lookKey(control, slot)] ?? {};
  const action = bindings[slot];
  const show: Show | undefined = look.show ?? (action?.type === 'screen' ? { type: 'clock' } : undefined);
  const gestures: Gesture[] = isMenuSlot(slot) ? [slot] : ['press', 'double', 'hold'];
  const timer = gestures.find((gesture) => isTimer(bindings[gesture]));
  const wanted = show ? show.type === 'timer' : isTimer(action) || !action;
  return { look, action, show, ...(wanted && timer ? { timer } : {}) };
}

/** Timers that are not chosen for the screen. They cover the icon of another action once they are started. */
export function hiddenTimers(profile: Profile, control: string, state: DialState): Gesture[] {
  const { show, timer } = screenContent(profile, control, state);
  if (timer || (show && show.type !== 'icon') || (control === 'dial' && isMenuSlot(dialSlot(profile, state)))) return [];
  return (['press', 'double', 'hold'] as const).filter((gesture) => isTimer(profile.bindings[control]?.[gesture]));
}

/** What changes on a screen by itself. */
export interface Live { widget?: Widget; status?: ObsStatus; /** Icon of the program that the action starts or controls. */ picture?: string; /** The action has just failed. */ failed?: boolean; /** Shown instead of the usual caption. */ caption?: string; song?: Song }

export function faceOf(profile: Profile, control: string, state: DialState, names: NameLookup, { widget, status, picture, failed, caption, song }: Live = {}): Face {
  const content = screenContent(profile, control, state);
  // The look of a function that is on lies over the usual one.
  const chosen = status === 'on' ? content.look.on : undefined;
  const look: KeyLook = chosen ? { ...content.look, ...chosen, ...(chosen.image ? { animation: chosen.animation, placing: chosen.placing } : {}) } : content.look;
  const dial = control === 'dial';
  const playing = content.show?.type === 'song' ? song : undefined;
  // While nothing plays, the screen looks as if nothing had been chosen for it.
  const show = content.show?.type === 'song' && !playing ? undefined : content.show;
  const silent = content.show?.type === 'song' && !playing && (!content.action || content.action.type === 'screen');
  const action = silent ? undefined : content.action;
  const count = dial ? dialFunctions(profile).length : 0;
  const icon = show?.type === 'icon' ? show : undefined;
  // A picture speaks for itself, so it gets an icon or a caption only when the user asked for one.
  const described = action && !look.image && (!show || icon) ? action : undefined;
  const captioned = !widget && !playing && look.place !== 'none';
  const title = captioned ? look.label || (silent ? t('Nic nie gra') : described && (dial ? actionTitle(described) : caption ?? defaultCaption(described, names))) : undefined;
  const wall = profile.wallpaper && !dial ? wallOf(profile.wallpaper, control, turnOf(profile, 'keys')) : undefined;
  return {
    screen: dial ? 'dial' : 'key', turn: turnOf(profile, dial ? 'dial' : 'keys'),
    action: show || widget ? undefined : described, icon: widget ? undefined : icon, widget, ...(picture && described && !icon && !widget ? { picture } : {}),
    ...(playing ? { song: { title: playing.title, artist: playing.artist, playing: playing.playing, ...(dial && playing.time ? { fraction: playing.time[0] / playing.time[1] } : {}) } } : {}),
    ...(look.filled ? { filled: true } : {}), ...(chosen ? { chosen: true } : {}), ...(look.frame ? { frame: look.frame } : {}),
    ...(wall && !look.image && !chosen?.fill ? { wall } : look.fill ? { fill: look.fill, ...(look.fill2 ? { fill2: look.fill2 } : {}) } : {}),
    image: look.image ?? playing?.picture ?? (dial && !action && !show && !silent && !widget && !look.label ? DIAL_IDLE_IMAGE : undefined),
    ...(look.image && look.placing ? { placing: look.placing } : {}),
    ...(look.image && look.animation ? { animation: look.animation, ...(look.smooth ? { smooth: true } : {}) } : {}),
    ...(look.round && !dial ? { round: true } : {}),
    title: title || undefined, subtitle: dial && captioned && !look.label && described ? paramText(described, names) : undefined,
    color: keyColor(action, look), textColor: look.textColor, gaugeColor: look.gaugeColor, place: look.place, font: look.font, textSize: look.textSize, mainSize: look.mainSize, ...(look.textY === undefined ? {} : { textY: look.textY }), ...(look.label || (title && described?.icon) ? { own: true } : {}),
    ...(status ? { status } : {}), ...(failed ? { failed } : {}),
    ...(count ? { menu: { count, index: Math.min(state.index, count - 1), active: state.active } } : {}),
  };
}

const STYLE = ['place', 'textY', 'font', 'textSize', 'mainSize', 'color', 'textColor', 'gaugeColor', 'fill', 'fill2', 'frame', 'filled', 'round'] as const satisfies (keyof KeyLook)[];

/** Colors, font and sizes of one look on the contents of another. */
export function withStyle(look: KeyLook | undefined, style: KeyLook): KeyLook {
  return changeLook(look, Object.fromEntries(STYLE.map((name) => [name, style[name]])));
}

const KEYS = Array.from({ length: 15 }, (_, index) => `button-${index + 1}`);
type Looks = Record<string, KeyLook>;
/** All keys of a page. A free key keeps the style for later. */
export function styleKeys(looks: Looks, style: KeyLook): Looks {
  const styled = Object.fromEntries(KEYS.map((id) => [id, withStyle(looks[id], { ...style, ...placeOf(looks[id]) })]).filter(([, look]) => Object.keys(look).length));
  return { ...Object.fromEntries(Object.entries(looks).filter(([id]) => !KEYS.includes(id))), ...styled };
}
/** A hidden or moved text stays so. */
const placeOf = (look?: KeyLook): KeyLook => ({ place: look?.place, textY: look?.textY });

/** All pages, and every function of the dial. */
export function styleProfile(profile: Profile, style: KeyLook): Profile {
  const dials = ['dial', ...Object.keys(profile.bindings.dial ?? {}).filter(isMenuSlot).map((slot) => lookKey('dial', slot as Gesture))];
  const looks = styleKeys(profile.looks, style);
  for (const id of dials) looks[id] = withStyle(looks[id], { ...style, ...placeOf(looks[id]) });
  return { ...profile, looks, pages: profile.pages.map((page) => ({ ...page, looks: styleKeys(page.looks, style) })) };
}

/** An undefined value removes the setting. */
export function changeLook(look: KeyLook | undefined, change: Partial<KeyLook>): KeyLook {
  return Object.fromEntries(Object.entries({ ...look, ...change }).filter(([, value]) => value !== undefined));
}
