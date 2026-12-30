import { dialFunctions, dialSlot, isMenuSlot, lookKey, type DialState } from './dialMenu.ts';
import { turnOf } from './orientation.ts';
import { isDial, moduleWith, partOf } from './units.ts';
import { DIAL_IDLE_IMAGE, actionTitle, defaultCaption, isTimer, keyColor, paramText, type NameLookup } from './model.ts';
import type { Face } from './ScreenFace.tsx';
import type { Action, Backdrop, Gesture, KeyLook, KeyStyle, Profile, Show, Skin, SongDetail } from './types.ts';
import type { ObsStatus } from './obs.ts';
import type { Song } from './useSurroundings.ts';
import { hiddenDetails, keysWithin, songPart, songTime, tileOf } from './songTile.ts';
import { spreadOver, wallOf } from './wallpaper.ts';
import type { Widget } from './widgets.ts';
import { t } from './i18n.ts';

/** Range of both sizes in percent. */
export const SIZE_RANGE = { min: 60, max: 180 };
/** How much of the cover is seen under the song on the dial, and of another picture under an icon or a gauge, in percent. */
export const SEEN = 70;
export const SEEN_UNDER_ICON = 31;
/** The song on the dial can be faint but not invisible. */
export const INFO_MIN = 20;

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
  const slot: Gesture = isDial(control) ? dialSlot(profile, state, control) : 'press';
  const bindings = profile.bindings[control] ?? {};
  const look = profile.looks[lookKey(control, slot)] ?? {};
  const action = bindings[slot];
  const show: Show | undefined = look.show ?? (action?.type === 'screen' ? { type: 'clock' } : action?.type === 'song' ? { type: 'song' } : undefined);
  const gestures: Gesture[] = isMenuSlot(slot) ? [slot] : ['press', 'double', 'hold'];
  const timer = gestures.find((gesture) => isTimer(bindings[gesture]));
  const wanted = show ? show.type === 'timer' : isTimer(action) || !action;
  return { look, action, show, ...(wanted && timer ? { timer } : {}) };
}

/** Timers that are not chosen for the screen. They cover the icon of another action once they are started. */
export function hiddenTimers(profile: Profile, control: string, state: DialState): Gesture[] {
  const { show, timer } = screenContent(profile, control, state);
  if (timer || (show && show.type !== 'icon') || (isDial(control) && isMenuSlot(dialSlot(profile, state, control)))) return [];
  return (['press', 'double', 'hold'] as const).filter((gesture) => isTimer(profile.bindings[control]?.[gesture]));
}

/** What changes on a screen by itself. */
export interface Live { /** Which look with a condition is on now. */ met?: number; widget?: Widget; status?: ObsStatus; /** Icon of the program that the action starts or controls. */ picture?: string; /** The action has just failed. */ failed?: boolean; /** Shown instead of the usual caption. */ caption?: string; /** A state in words, under the caption. */ note?: string; song?: Song; /** Picture of the playlist that the action plays. */ cover?: string; /** Color of a state, behind everything while the user has not chosen a background. */ tint?: string; /** Puts values into a text that the user has typed. */ fill?: (text: string) => string; /** The color of a frame that calls the user. */ calls?: string; /** The caption is all that the screen shows, and it may take several lines. */ bare?: true }

/** The style and the background that the theme gives to a screen. The place of the picture belongs to the keys, so the dial has it in the middle. */
function themed({ background, keys, dial }: Skin, onDial: boolean): { style: KeyStyle; backdrop: Backdrop } {
  if (!onDial) return { style: keys, backdrop: background };
  if (!dial.same) return { style: dial.color ? { color: dial.color, textColor: dial.color } : {}, backdrop: dial.background };
  const { frame: _, round: __, ...style } = keys;
  const { x: ___, y: ____, ...placing } = background.placing ?? {};
  return { style, backdrop: { ...background, ...(background.placing ? { placing } : {}) } };
}

/** The style that the theme gives to a screen, under the changes made by hand. */
export const themeStyle = (profile: Profile, control: string): KeyStyle => profile.skin ? themed(profile.skin, isDial(control)).style : {};

/** Length of the bar on a key in pixels. A smaller step would not be seen. */
const KEY_BAR = 64;

/** Closer to black, so that the color of a function that is on stays easy to see. */
const calm = (hex: string) => `#${[1, 3, 5].map((at) => Math.round(parseInt(hex.slice(at, at + 2), 16) * 0.3 + 7).toString(16).padStart(2, '0')).join('')}`;

/** Percent of black over the cover: while the song is paused, and under the text. */
const PAUSED = 45;
const BEHIND_TEXT = 80;
const NO_COVER = '#17131f';

/** One key of a song that takes several of them. The key keeps its action. */
function tileFace(profile: Profile, control: string, song: Song, failed?: boolean): Face | undefined {
  const tile = tileOf(profile, control);
  if (!tile) return undefined;
  const turn = turnOf(profile, moduleWith(control));
  const { side, onCover, ...part } = songPart(tile, song, Boolean(song.picture));
  const look: KeyLook = { ...themeStyle(profile, control), ...profile.looks[tile.anchor] };
  const index = partOf(control)!.element;
  const area = onCover ? keysWithin(tile, side, side, turn) : keysWithin(tile, tile.cols, tile.rows, turn);
  return {
    screen: 'key', turn, part, ...(song.picture ? { wall: spreadOver(song.picture, area, index, turn, onCover ? (song.playing ? 0 : PAUSED) : BEHIND_TEXT) } : { fill: NO_COVER }),
    color: look.color ?? keyColor(undefined, look), textColor: look.textColor, gaugeColor: look.gaugeColor ?? look.color, font: look.font, textSize: profile.looks[tile.anchor]?.textSize, ...(look.round ? { round: true } : {}), ...(failed ? { failed } : {}),
  };
}

/** Words that have come for a while. They take the whole screen, whatever the user has put on it. */
function textFace(profile: Profile, control: string, { look, action }: ScreenContent, text: string, fill?: string): Face {
  const dial = isDial(control);
  const style = { ...themeStyle(profile, control), ...look };
  return { screen: dial ? 'dial' : 'key', turn: turnOf(profile, moduleWith(control)), title: text, own: true, place: 'middle', ...(fill ? { fill } : {}), color: keyColor(action, look), font: style.font, textSize: style.textSize, ...(look.frame && look.frame !== 'none' ? { frame: look.frame } : {}), ...(style.round && !dial ? { round: true } : {}) };
}

const filledLook = (look: KeyLook, fill: (text: string) => string): KeyLook => look.label || look.on?.label || look.when ? { ...look, ...(look.when ? { when: look.when.map((item) => item.look.label ? { ...item, look: { ...item.look, label: fill(item.look.label) } } : item) } : {}), ...(look.label ? { label: fill(look.label) } : {}), ...(look.on?.label ? { on: { ...look.on, label: fill(look.on.label) } } : {}) } : look;

/** Their picture comes from outside and takes the whole screen. */
const WITH_COVER: Action['type'][] = ['spotifyPlay', 'windowView', 'screenPart', 'clips', 'game', 'tabs'];

export function faceOf(profile: Profile, control: string, state: DialState, names: NameLookup, { widget, status, picture, failed, caption, note, song, cover: playlist, tint, bare, fill: fillIn, calls, met }: Live = {}): Face {
  const tile = song && !isDial(control) ? tileFace(profile, control, song, failed) : undefined;
  if (tile) return tile;
  const written = screenContent(profile, control, state);
  const content = fillIn ? { ...written, look: filledLook(written.look, fillIn) } : written;
  if (bare && caption && !content.show) return textFace(profile, control, content, caption, tint);
  // The look of a function that is on lies over the usual one.
  const chosen = (met === undefined ? undefined : content.look.when?.[met]?.look) ?? (status === 'on' ? content.look.on : undefined);
  const dial = isDial(control);
  const { style, backdrop } = profile.skin ? themed(profile.skin, dial) : { style: {} as KeyStyle, backdrop: undefined };
  const usual: KeyLook = chosen ? { ...content.look, ...chosen, ...(chosen.image ? { animation: chosen.animation, placing: chosen.placing } : {}) } : content.look;
  const resting = dial && content.show?.type === 'song' && !song ? usual.idle : undefined;
  const own: KeyLook = resting ? { ...usual, image: resting.image, animation: resting.animation, placing: resting.placing, smooth: resting.smooth } : usual;
  // The color of a state comes before the theme, and what the user has changed on this screen comes before both.
  const isOn = status === 'on' && !chosen;
  const look: KeyLook = { ...style, ...own };
  const frame = own.frame ?? (isOn ? undefined : style.frame);
  const playing = content.show?.type === 'song' ? song : undefined;
  // While nothing plays, the screen looks as if nothing had been chosen for it.
  const show = chosen?.show?.type === 'icon' && !widget && !playing ? chosen.show : content.show?.type === 'song' && !playing ? undefined : content.show;
  const silent = content.show?.type === 'song' && !playing && (!content.action || content.action.type === 'screen');
  const action = silent ? undefined : content.action;
  const count = dial ? dialFunctions(profile, control).length : 0;
  const icon = show?.type === 'icon' ? show : undefined;
  // A picture speaks for itself, so it gets an icon or a caption only when the user asked for one.
  const described = action && !look.image && (!show || icon) ? action : undefined;
  const cover = described && !icon && !widget && WITH_COVER.includes(described.type) ? playlist : undefined;
  const hidden = dial && playing ? hiddenDetails(look) : [];
  const shows = (detail: SongDetail) => !hidden.includes(detail);
  // Words would cover what the part is for, and a cover of a game has its title.
  const captioned = !widget && !playing && look.place !== 'none' && !(cover && (described?.type === 'screenPart' || described?.type === 'game') && !look.label);
  const name = captioned ? look.label || ((silent && !resting) || (action?.type === 'song' && !dial) ? t('Nic nie gra') : described && (dial && !cover && !(caption && described.type === 'spotifyQueue') ? actionTitle(described) : caption ?? defaultCaption(described, names))) : undefined;
  const noted = Boolean(name && note && described && !dial);
  const title = noted ? `${name}\n${note}` : name;
  const covered = Boolean(own.image || own.fill || tint || !backdrop);
  const wall = !covered && (backdrop!.kind === 'image' || backdrop!.kind === 'scene') ? wallOf({ ...backdrop!, shade: isOn ? Math.min(85, backdrop!.shade + 40) : backdrop!.shade }, control, turnOf(profile, moduleWith(control))) : undefined;
  const paint = (color: string) => isOn ? calm(color) : color;
  const fill = own.fill === 'none' || wall ? {} : tint && !own.fill && !own.image ? { fill: tint } : own.fill ? { fill: own.fill, ...(own.fill2 ? { fill2: own.fill2, ...(own.angle === undefined ? {} : { angle: own.angle }) } : {}) }
    : backdrop?.kind === 'color' ? { fill: paint(backdrop.color) } : backdrop?.kind === 'gradient' ? { fill: paint(backdrop.color), fill2: paint(backdrop.color2), angle: backdrop.angle } : {};
  return {
    screen: dial ? 'dial' : 'key', turn: turnOf(profile, moduleWith(control)),
    action: show || widget || cover ? undefined : described, icon: widget ? undefined : icon, widget, ...(picture && described && !icon && !widget ? { picture } : {}),
    ...(playing ? { song: { title: shows('title') ? playing.title : '', artist: shows('artist') || (shows('title') && !playing.title) ? playing.artist : '', playing: playing.playing, ...(hidden.length ? { track: `${playing.title}\n${playing.artist}` } : {}), ...(dial && look.song?.info !== undefined ? { info: look.song.info } : {}), ...(dial ? playing.liked === undefined || !shows('like') ? {} : { liked: playing.liked } : playing.liked ? { liked: true } : {}), ...(dial && shows('time') && playing.time && playing.time[1] > 0 ? { time: `${songTime(playing.time[0])} / ${songTime(playing.time[1])}` } : {}), ...(shows('bar') && playing.time && playing.time[1] > 0 ? { fraction: dial ? playing.time[0] / playing.time[1] : Math.round(playing.time[0] / playing.time[1] * KEY_BAR) / KEY_BAR } : {}) } } : {}),
    ...(look.filled ? { filled: true } : {}), ...(chosen ? { chosen: true } : {}), ...(calls ? { frame: calls } : frame && frame !== 'none' ? { frame } : {}),
    ...(wall ? { wall } : fill),
    ...(look.seen === undefined ? {} : { seen: look.seen }),
    image: look.image ?? playing?.picture ?? cover ?? (dial && !action && !show && !silent && !widget && !look.label && !wall ? DIAL_IDLE_IMAGE : undefined),
    ...(look.image && look.placing ? { placing: look.placing } : {}),
    ...(look.image && look.animation ? { animation: look.animation, ...(look.smooth ? { smooth: true } : {}) } : {}),
    ...(look.round && !dial ? { round: true } : {}),
    title: title || undefined, subtitle: dial && captioned && described && !cover ? note ?? (look.label ? undefined : paramText(described, names)) : undefined,
    color: own.color ?? (action?.type === 'record' ? keyColor(action) : keyColor(action, look)), textColor: look.textColor, gaugeColor: look.gaugeColor ?? style.color, place: dial && playing && look.place === 'none' ? undefined : look.place, font: look.font, textSize: look.textSize, mainSize: look.mainSize, ...(look.textY === undefined ? {} : { textY: look.textY }), ...(look.label || noted || (title && described?.icon) ? { own: true } : {}),
    ...(status ? { status } : {}), ...(failed ? { failed } : {}),
    ...(count ? { menu: { count, index: Math.min(state.index, count - 1), active: state.active } } : {}),
  };
}

/** An undefined value removes the setting. */
export function changeLook(look: KeyLook | undefined, change: Partial<KeyLook>): KeyLook {
  return Object.fromEntries(Object.entries({ ...look, ...change }).filter(([, value]) => value !== undefined));
}
