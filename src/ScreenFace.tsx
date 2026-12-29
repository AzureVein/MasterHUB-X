import { useEffect, useMemo, useState, type ComponentType, type ReactElement } from 'react';
import { Bell, Bot, Camera, Download, Heart, Mic, MicOff, Music, type LucideIcon } from 'lucide-react';
import { blockTop, captionBlock, freePlace, wrapText } from './caption';
import { ActionIcon } from './icons';
import { timeLeft, type Countdown, type MomentFace, type MomentKind } from './moments';
import type { MomentStyle } from './momentStyles';
import type { ObsStatus } from './obs';
import type { Action, IconShape, TextPlace, Placing, Scene } from './types';
import { SEEN, SEEN_UNDER_ICON } from './looks';
import { SCREEN_SIZE } from './screenSize';
import { useAnimation } from './animations';
import { useScene } from './scenePictures';
import { sceneLook } from './scenes';
import { DIAL_IDLE_IMAGE } from './model';
import { aspectOf, gradientLine, placePicture } from './placing';
import { wallPicture, type Wall } from './wallpaper';
import { CELL, fitSize, flowText, type SongPart } from './songTile';
import { WEATHER_ICONS } from './weatherIcons';
import type { Widget } from './widgets';

/** Everything that a screen shows, except the pixels of the picture. */
export interface Face {
  screen: 'key' | 'dial';
  action?: Action;
  /** Chosen from the icon library. It replaces the icon of the action. */
  icon?: IconShape;
  /** Icon of a program. It replaces the icon of the action. */
  picture?: string;
  image?: string;
  placing?: Placing;
  /** The moving version of the picture. */
  animation?: string;
  smooth?: true;
  /** Round corners of everything in the background of a key. */
  round?: true;
  title?: string;
  subtitle?: string;
  widget?: Widget;
  /** The song that plays. Its cover is in `image`. */
  /** Percent of the picture that is seen under what lies on it. */
  seen?: number;
  song?: { /** Which one it is, when some of its texts are left out. */ track?: string; /** Percent of the texts, the ring and the heart. */ info?: number; title: string; artist: string; playing: boolean; fraction?: number; /** The time now and of the whole song. */ time?: string; liked?: boolean };
  /** One key of a song that takes several of them. */
  part?: SongPart;
  /** Something that has just happened, with what a press of the dial does about it. A picture is in `image`. */
  moment?: MomentFace;
  /** Part of the picture that is spread over all keys. */
  wall?: Wall;
  /** One sign of the clock that all keys show together. */
  sign?: { text: string; small?: true };
  /** The clock with hands on the dial. */
  hands?: { hours: number; minutes: number; date?: string };
  fill?: string;
  fill2?: string;
  angle?: number;
  frame?: string;
  filled?: true;
  /** The user has chosen how the screen looks while the function is on. */
  chosen?: true;
  color: string;
  textColor?: string;
  gaugeColor?: string;
  place?: TextPlace;
  /** Middle of the caption in pixels. */
  textY?: number;
  /** The user has typed the caption, so it may take several lines. */
  own?: true;
  font?: string;
  /** Percent of the usual size of the caption, and of the icon or the value. */
  textSize?: number;
  mainSize?: number;
  /** State of the action in OBS. */
  status?: ObsStatus;
  /** The action has just failed. */
  failed?: boolean;
  /** Place on the list of functions of the dial. */
  menu?: { count: number; index: number; active: boolean };
  /** Nothing at all, only black. */
  blank?: boolean;
  /** The modules stand on their side. */
  turn: number;
}

export const DEFAULT_FONT = 'Segoe UI';

const ACCENT = '#a98bff';
const ALERT = '#ff5a62';
const FAILED = '#e5323c';
const STATE_ON = '#5fc78e';
const LIKED = '#ff5c8a';
const QUIET = '#b9b4cc';
/** Over a picture behind an icon or a gauge, so they stay readable. */
const SHADE = '#07060b';
const veil = (seen: number) => Math.round(100 - seen) / 100;

const measured = new Map<string, number>();
let context: CanvasRenderingContext2D | null = null;
/** Width of a text for a font size of 1. */
function widthOf(text: string, font: string, weight: number): number {
  const key = `${weight}/${font}/${text}`;
  const known = measured.get(key);
  if (known !== undefined) return known;
  if (measured.size > 1000) measured.clear();
  context ??= document.createElement('canvas').getContext('2d')!;
  context.font = `${weight} 100px ${font}`;
  const width = context.measureText(text).width / 100;
  measured.set(key, width);
  return width;
}

export function clip(text: string, size: number, room: number, font: string, weight: number): string {
  if (widthOf(text, font, weight) * size <= room) return text;
  let shown = text;
  while (shown.length > 1 && widthOf(`${shown}…`, font, weight) * size > room) shown = shown.slice(0, -1);
  return `${shown.trimEnd()}…`;
}

interface ScreenFaceProps {
  face: Face;
  size: number;
  /** Position inside another SVG. */
  x?: number;
  y?: number;
  /** Draws the picture as well. The real screen has it under this drawing already. */
  withImage?: boolean;
}

/** The preview of a key has a round edge, so sharp corners would stick out of it. */
const SQUARE = 3;
/** What lies outside of the round corners. The real screen has the picture under this drawing, so it is covered and not cut. */
const CORNERS = 'M0 0H10A10 10 0 0 0 0 10ZM72 0V10A10 10 0 0 0 62 0ZM72 72H62A10 10 0 0 0 72 62ZM0 72V62A10 10 0 0 0 10 72Z';

/** The same drawing for the preview and for the real screen. */
export function ScreenFace({ face, size, x, y, withImage }: ScreenFaceProps) {
  const { screen, image, widget, icon, action, menu, moment } = face;
  const side = SCREEN_SIZE[screen];
  const blank = !moment && !face.song && !face.part && !widget && !icon && !action && !face.title && !face.sign && !face.hands && (!image || image === DIAL_IDLE_IMAGE);
  const moving = useAnimation(withImage ? face.animation : undefined);
  const movingWall = useAnimation(withImage ? face.wall?.animation : undefined);
  const corner = face.round ? 10 : SQUARE;
  const layers = (widget || icon) && image;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" className="screen-face" width={size} height={size} x={x} y={y} viewBox={`0 0 ${side} ${side}`}>
      {withImage && <clipPath id={`shape-${screen}-${corner}`}>{screen === 'dial' ? <circle cx="120" cy="120" r="120" /> : <rect width={side} height={side} rx={corner} />}</clipPath>}
      {face.fill && !blank && (withImage || !image) && <Fill screen={screen} from={face.fill} to={face.fill2} angle={face.angle} corner={withImage ? corner : 0} />}
      {withImage && image && <g clipPath={`url(#shape-${screen}-${corner})`}><image href={moving ?? image} {...placePicture(face.placing ?? {}, side, side)} preserveAspectRatio={aspectOf(face.placing)} /></g>}
      {withImage && face.wall?.scene && <g clipPath={`url(#shape-${screen}-${corner})`}><SceneView scene={face.wall.scene} wall={face.wall} side={side} moves={size >= 50} /></g>}
      {withImage && face.wall && !face.wall.scene && <g clipPath={`url(#shape-${screen}-${corner})`}><svg width={side} height={side} viewBox={`${face.wall.x} ${face.wall.y} ${side} ${side}`}><image href={movingWall ?? wallPicture(face.wall.id)} {...placePicture(face.wall.placing ?? {}, face.wall.width, face.wall.height)} preserveAspectRatio={aspectOf(face.wall.placing)} /></svg></g>}
      {face.wall && face.wall.shade > 0 && <rect width={side} height={side} rx={screen === 'dial' ? side / 2 : withImage ? corner : 0} fill="#07060b" fillOpacity={face.wall.shade / 100} />}
      {layers && (screen === 'dial' ? <circle cx={side / 2} cy={side / 2} r={side / 2} fill={SHADE} fillOpacity={veil(face.seen ?? SEEN_UNDER_ICON)} /> : <rect width={side} height={side} rx={withImage ? corner : 0} fill={SHADE} fillOpacity={veil(face.seen ?? SEEN_UNDER_ICON)} />)}
      {face.round && !withImage && (!blank || face.wall) && screen === 'key' && <path d={CORNERS} fill="#07060b" />}
      <g opacity={face.status === 'missing' ? 0.35 : 1}>{face.sign ? <Sign {...face.sign} middle={side / 2} family={familyOf(face)} /> : face.hands ? <Hands {...face.hands} family={familyOf(face)} /> : moment ? <MomentBody face={face} moment={moment} /> : face.part ? <SongPartBody face={face} part={face.part} /> : face.song ? <SongBody face={face} song={face.song} /> : widget?.rows ? <RowsBody face={face} rows={widget.rows} /> : widget ? <WidgetBody face={face} widget={widget} /> : (icon || action || face.title) && <IconBody face={face} />}</g>
      {face.frame && !blank ? <Frame screen={screen} color={face.frame} /> : face.status === 'on' && !face.chosen && <Frame screen={screen} />}
      {menu && <Menu {...menu} />}
      {face.failed && <Failure screen={screen} />}
    </svg>
  );
}

function SceneView({ scene, wall, side, moves }: { scene: Scene; wall: Wall; side: number; moves: boolean }) {
  const ref = useScene(sceneLook(scene, wall), { x: wall.x, y: wall.y, moves });
  return <foreignObject width={side} height={side}><canvas ref={ref} width={side} height={side} /></foreignObject>;
}

/** The background may be bright, so everything of the clock has a dark edge. */
const Sign = ({ text, small, middle, family }: { text: string; small?: true; middle: number; family: string }) => <Text x={middle} y={middle} size={small ? 22 : text.length > 1 ? 44 : 58} weight={small ? 600 : 300} fill="#f6f4fc" family={family} edge>{text}</Text>;

function Hands({ hours, minutes, date, family }: { hours: number; minutes: number; date?: string; family: string }) {
  const hand = (turn: number, length: number, width: number) => <g transform={`rotate(${turn} 120 120)`}><path d={`M120 132V${120 - length}`} stroke={SHADE} strokeOpacity=".62" strokeWidth={width + 5} strokeLinecap="round" /><path d={`M120 132V${120 - length}`} stroke="#f6f4fc" strokeWidth={width} strokeLinecap="round" /></g>;
  const turns = [hours * 30 + minutes / 2, minutes * 6];
  // The date stands where no hand covers it: below the middle, above it or at a side.
  const [, x, y] = [[180, 120, 166], [0, 120, 74], [270, 68, 120], [90, 172, 120]].find(([side]) => turns.every((turn) => Math.abs((turn - side + 540) % 360 - 180) > 40)) ?? [180, 120, 166];
  return (
    <g fill="none">
      {Array.from({ length: 12 }, (_, index) => <path key={index} d={index % 3 ? 'M120 14V22' : 'M120 14V30'} stroke="#f6f4fc" strokeWidth={index % 3 ? 2 : 4} strokeLinecap="round" transform={`rotate(${index * 30} 120 120)`} />)}
      {date && <Text x={x} y={y} size={17} fill="#f6f4fc" family={family} edge>{date}</Text>}
      {hand(turns[0], 52, 7)}{hand(turns[1], 82, 4)}
      <circle cx="120" cy="120" r="6" fill="#f6f4fc" />
    </g>
  );
}

const familyOf = ({ font }: Face) => font ? `'${font.replaceAll("'", '')}', '${DEFAULT_FONT}', sans-serif` : `'Segoe UI Variable Text', '${DEFAULT_FONT}', sans-serif`;
const scaled = (size: number, percent = 100) => size * percent / 100;
/** Puts the middle of the letters on the given height. */
const Text = ({ y, x, size, weight = 600, fill, family, edge, children }: { y: number; x: number; size: number; weight?: number; fill: string; family: string; /** A dark edge, for a text on a bright picture. */ edge?: boolean; children: string }) => (
  <text x={x} y={y + size * 0.35} textAnchor="middle" fontFamily={family} fontSize={size} fontWeight={weight} fill={fill} {...(edge ? { stroke: SHADE, strokeOpacity: 0.62, strokeWidth: size * 0.22, strokeLinejoin: 'round', paintOrder: 'stroke' } as const : {})}>{children}</text>
);

/** Room for a text at this height of a round screen. */
const chord = (y: number, size: number) => 2 * Math.sqrt(Math.max(0, 108 ** 2 - (Math.abs(y - 120) + size / 2) ** 2));

/** A caption typed by the user is wrapped. The other ones stay in one line. */
function captionOf(face: Face, text: string) {
  const dial = face.screen === 'dial';
  const family = familyOf(face);
  const wanted = scaled(dial ? 24 : 12.5, face.textSize);
  const measure = (part: string) => widthOf(part, family, 600);
  const width = (height: number) => dial ? Math.min(196, chord(face.textY ?? 120, height)) : 66;
  if (!face.own) return { lines: [clip(text, wanted, width(wanted), family, 600)], size: wanted, step: wanted * 1.2, height: wanted * 1.2 };
  return captionBlock(text, wanted, dial ? 180 : 68, width, measure);
}

function Lines({ block, top, x, family, fill, edge }: { block: ReturnType<typeof captionOf>; top: number; x: number; family: string; fill: string; edge?: boolean }) {
  return <>{block.lines.map((line, index) => <Text key={index} x={x} y={top + block.step * (index + 0.5)} size={block.size} family={family} fill={fill} edge={edge}>{line}</Text>)}</>;
}

/** Where the caption stands while the user has not moved it. */
export function captionMiddle(face: Face): number {
  const dial = face.screen === 'dial';
  if (face.textY !== undefined) return face.textY;
  if (face.widget || face.song) return Math.round((face.place ?? (face.song ? 'bottom' : 'top')) === 'bottom' ? (dial ? 176 : 58) : dial ? 64 : 12);
  if (face.place === 'middle') return dial ? 120 : 36;
  const height = face.title ? captionOf(face, face.title).height : 0;
  const lone = !face.icon && !face.action;
  if (dial) return Math.round(face.place === 'top' ? (lone ? 34 : 90) + height / 2 : lone ? 196 - height / 2 : 150 + height / 2);
  if (lone && !face.image && !face.place) return 36;
  return Math.round(face.place === 'top' ? 5 + height / 2 : 67 - height / 2);
}

function IconBody({ face }: { face: Face }) {
  const { screen, action, icon, image, title, subtitle, place = 'bottom' } = face;
  const family = familyOf(face);
  const dial = screen === 'dial';
  const middle = dial ? 120 : 36;
  const block = title ? captionOf(face, title) : undefined;
  const small = subtitle && scaled(dial ? 18 : 0, face.textSize);
  /** Top and bottom of the space for the icon together with the text. */
  const [top, bottom] = dial ? [34, 196] : [5, 67];
  const gap = dial ? 10 : 3;
  const textHeight = (block?.height ?? 0) + (small ? small * 1.25 : 0);
  const drawn = icon || action;
  const placed = block && face.textY !== undefined;
  const beside = drawn && block && place !== 'middle' && !placed;
  let iconSize = Math.min(scaled(dial ? 62 : 30, face.mainSize), bottom - top - (beside ? textHeight + gap : 0));
  let iconY = middle;
  let textTop = middle - textHeight / 2;
  /** The icon is under the text. */
  let behind = Boolean(block) && place === 'middle' && !placed;
  if (placed) {
    textTop = blockTop(face.textY!, textHeight, middle * 2);
    const [from, to] = freePlace(textTop, textHeight, [top, bottom], gap);
    behind = to - from < iconSize * 0.45;
    if (!behind) { iconSize = Math.min(iconSize, to - from); iconY = dial ? Math.min(Math.max(middle, from + iconSize / 2), to - iconSize / 2) : (from + to) / 2; }
  } else if (beside) {
    // On the dial they stand together in the middle, on a key the text stays at the edge.
    const start = dial ? middle - (iconSize + gap + textHeight) / 2 - 2 : top;
    const end = dial ? start + iconSize + gap + textHeight : bottom;
    textTop = place === 'top' ? start : end - textHeight;
    iconY = place === 'top' ? (start + textHeight + gap + end) / 2 : (start + end - textHeight - gap) / 2;
  } else if (block && place !== 'middle' && (image || dial)) textTop = place === 'top' ? top : bottom - textHeight;
  else if (block && place !== 'middle' && face.place) textTop = place === 'top' ? top : bottom - textHeight;
  const smallY = textTop + textHeight - (small || 0) * 0.6;
  const corner = { x: middle - iconSize / 2, y: iconY - iconSize / 2 };
  return (
    <>
      {drawn && iconSize >= (dial ? 28 : 11) && <g opacity={behind ? 0.3 : 1}>
        {face.picture ? <image {...corner} href={face.picture} width={iconSize} height={iconSize} /> : icon ? <svg {...corner} width={iconSize} height={iconSize} viewBox={`0 0 ${icon.width} ${icon.height}`}><path d={icon.path} fill={face.color} /></svg>
          : <ActionIcon action={action!} status={face.status} filled={face.filled} {...corner} size={iconSize} color={face.color} />}
      </g>}
      {image && block && !dial && <rect y={textTop - 2} width="72" height={textHeight + 4} fill="#000000a8" />}
      {block && <Lines block={block} top={textTop} x={middle} family={family} fill={face.textColor ?? '#ffffff'} edge={dial && Boolean(image)} />}
      {small && <Text x={middle} y={smallY} size={small} weight={400} family={family} fill={face.textColor ?? QUIET}>{clip(subtitle, small, Math.min(196, chord(smallY, small)), family, 400)}</Text>}
    </>
  );
}

/** The title and the artist over the cover. On the dial a ring shows how much has played. */
function SongBody({ face, song }: { face: Face; song: NonNullable<Face['song']> }) {
  const { screen, image, place = 'bottom' } = face;
  const family = familyOf(face);
  const dial = screen === 'dial';
  const middle = dial ? 120 : 36;
  const named = place !== 'none' && Boolean(song.title || song.artist);
  const seen = face.seen ?? SEEN;
  // The weaker the shade, the more the texts need an edge of their own.
  const edge = dial && Boolean(image) && seen > 35;
  const [large, small] = [scaled(dial ? 24 : 12, face.textSize), scaled(dial ? 18 : 10, face.textSize)];
  const title = song.title || song.artist;
  const artist = song.title ? song.artist : '';
  const bar = !dial && song.fraction !== undefined;
  const height = large * 1.2 + (artist ? small * 1.25 : 0);
  const top = face.textY !== undefined ? blockTop(face.textY, height, middle * 2) : dial ? (place === 'top' ? 54 : 186 - height) : place === 'top' ? 3 : (bar ? 64 : 69) - height;
  const [titleY, artistY] = [top + large * 0.6, top + height - small * 0.6];
  const room = (y: number, size: number) => dial ? Math.min(180, chord(y, size) - 16) : 66;
  const picture = named ? ((face.textY === undefined ? place === 'top' : top + height / 2 < middle) ? (top + height + (dial ? 200 : 69)) / 2 : (top + (dial ? 40 : 3)) / 2) : middle;
  const note = scaled(dial ? 56 : 26, face.mainSize);
  const filled = Math.min(1, Math.max(0, song.fraction ?? 0));
  return (
    <>
      {image && (dial ? <circle cx="120" cy="120" r="120" fill={SHADE} fillOpacity={veil(seen)} /> : named && <rect y={top - 3} width="72" height={height + 6} fill="#000000b0" />)}
      {bar && image && <rect y="63" width="72" height="9" fill="#000000b0" />}
      {!image && song.playing && <Music x={middle - note / 2} y={picture - note / 2} size={note} color={face.color} strokeWidth={1.8} aria-hidden />}
      {!song.playing && <Paused x={middle} y={picture} size={dial ? 50 : 26} />}
      <g opacity={(song.info ?? 100) / 100}>
      {dial && song.fraction !== undefined && <>
        {edge && <path d={RING} fill="none" stroke={SHADE} strokeOpacity="0.5" strokeWidth="13" strokeLinecap="round" />}
        <path d={RING} fill="none" stroke="#2b2738" strokeWidth="8" strokeLinecap="round" />
        {filled > 0 && <path d={RING} pathLength="100" strokeDasharray={`${filled * 100} 200`} fill="none" stroke={face.gaugeColor ?? ACCENT} strokeWidth="8" strokeLinecap="round" />}
      </>}
      {dial && song.time && <Text x={middle} y={207} size={18} edge={edge} family={family} fill={face.textColor ?? '#ffffff'}>{song.time}</Text>}
      {song.liked !== undefined && (dial ? <Like x={middle} y={39} size={24} on={song.liked} dark={edge} /> : <Like x={61} y={named && place === 'top' && face.textY === undefined ? 52 : 11} size={13} on={song.liked} dark />)}
      {bar && <Bar x={4} y={66} width={64} height={4} filled={(song.fraction ?? 0) * 64} color={face.gaugeColor ?? ACCENT} />}
      {named && <Text x={middle} y={titleY} size={large} edge={edge} family={family} fill={face.textColor ?? '#ffffff'}>{clip(title, large, room(titleY, large), family, 600)}</Text>}
      {named && artist && <Text x={middle} y={artistY} size={small} weight={400} edge={edge} family={family} fill={face.textColor ?? (edge ? '#ffffff' : '#d6d2e4')}>{clip(artist, small, room(artistY, small), family, 400)}</Text>}
      </g>
    </>
  );
}

/** A full heart for a liked track, and an outline for another one. */
const Like = ({ x, y, size, on, dark }: { x: number; y: number; size: number; on: boolean; /** With a background of its own. */ dark?: boolean }) => (
  <>{dark && <circle cx={x} cy={y} r={size * 0.78} fill="#07060bc0" />}<Heart x={x - size / 2} y={y - size / 2} size={size} color={on ? LIKED : '#ffffff'} fill={on ? LIKED : 'none'} strokeWidth={on ? 1.5 : 2} aria-hidden /></>
);

/** A progress bar. The ends are round only where the bar really begins and ends. */
function Bar({ x, y, width, height, filled, color }: { x: number; y: number; width: number; height: number; filled: number; color: string }) {
  return <><rect x={x} y={y} width={width} height={height} rx={height / 2} fill="#ffffff38" />{filled > 0 && <rect x={x} y={y} width={Math.max(height, filled)} height={height} rx={height / 2} fill={color} />}</>;
}

/** Sizes on one key of the text: with one row everything is on it, otherwise the title comes first and the bar last. */
function rowLayout(rows: number, title: string, artist: string, fit: (text: string, size: number, weight: number) => number, flow: (text: string, size: number, lines: number, weight: number) => ReturnType<typeof flowText>) {
  const block = (text: string, wanted: number, most: number, weight: number, middle: number) => {
    const size = fit(text, wanted, weight);
    const lines = flow(text, size, most, weight);
    return lines.map((pieces, index) => ({ pieces, size, weight, y: middle + (index - (lines.length - 1) / 2) * size * 1.18 }));
  };
  if (rows === 1) return { texts: [[...block(title, 17, 1, 600, 15), ...block(artist, 13, 1, 400, 34)]], bar: { y: 48, height: 5, times: 63, size: 11 } };
  if (rows === 2) {
    const lines = flow(title, fit(title, 20, 600), 2, 600).length;
    return { texts: [[...block(title, 20, 2, 600, artist ? (lines > 1 ? 25 : 24) : 36), ...block(artist, 14, 1, 400, lines > 1 ? 61 : 48)]], bar: { y: 26, height: 6, times: 46, size: 13 } };
  }
  return { texts: [block(title, 20, 3, 600, 36), block(artist, 16, 3, 400, 34)], bar: { y: 30, height: 6, times: 50, size: 13 } };
}

/** A part of the tile. Texts are laid out for all its keys, and the drawing is moved to this one. */
function SongPartBody({ face, part }: { face: Face; part: SongPart }) {
  const family = familyOf(face);
  const { text, mark, over, bar, start, end, liked } = part;
  // Larger letters would run over the edge of the row.
  const scale = Math.min(130, face.textSize ?? 100) / 100;
  const wide = (item: string, weight: number) => (item === ' ' ? 0.27 : widthOf(item, family, weight)) * scale;
  const layout = text && rowLayout(text.rows, text.title, text.artist, (words, size, weight) => fitSize(words, size, (item) => wide(item, weight)), (words, size, lines, weight) => flowText(words, text.cols, lines, (item) => wide(item, weight) * size));
  const light = face.textColor ?? '#ffffff';
  const quiet = face.textColor ?? '#d6d2e4';
  const [from, to] = text ? [text.col === 0 ? 4 : 0, text.col === text.cols - 1 ? CELL - 4 : CELL] : [0, 0];
  return (
    <>
      {over && <rect width={CELL} height={CELL} fill="#07060bb8" />}
      {mark === 'note' && <Music x={22} y={22} size={28} color={face.color} strokeWidth={1.8} aria-hidden />}
      {mark === 'paused' && <Paused x={36} y={36} size={34} />}
      {liked && <Like x={58} y={14} size={16} on dark />}
      {text && layout!.texts[text.row]?.map(({ pieces, size, weight, y }, line) => pieces.map((piece, index) => <text key={`${line}-${index}`} x={piece.x - text.col * CELL} y={y + size * scale * 0.35} fontFamily={family} fontSize={size * scale} fontWeight={weight} fill={weight === 600 ? light : quiet}>{piece.text}</text>))}
      {bar !== undefined && <>
        <PartOfBar from={from} to={to} y={layout!.bar.y} height={layout!.bar.height} filled={bar} first={text!.col === 0} last={text!.col === text!.cols - 1} color={face.gaugeColor ?? ACCENT} />
        {start && <text x={4} y={layout!.bar.times + layout!.bar.size * 0.35} fontFamily={family} fontSize={layout!.bar.size} fill={quiet}>{start}</text>}
        {end && <text x={CELL - 4} y={layout!.bar.times + layout!.bar.size * 0.35} textAnchor="end" fontFamily={family} fontSize={layout!.bar.size} fill={quiet}>{end}</text>}
      </>}
    </>
  );
}

/** The bar runs over the edge of the screen where it goes on to the next key, so that only its real ends are round. */
function PartOfBar({ from, to, y, height, filled, first, last, color }: { from: number; to: number; y: number; height: number; filled: number; first: boolean; last: boolean; color: string }) {
  const start = first ? from : from - height;
  const full = filled >= to - from;
  return (
    <>
      <rect x={start} y={y} width={(last ? to : to + height) - start} height={height} rx={height / 2} fill="#ffffff38" />
      {filled > 0 && <rect x={start} y={y} width={Math.max(height, (full && !last ? to + height : from + filled) - start)} height={height} rx={height / 2} fill={color} />}
    </>
  );
}

const MOMENT_ICONS: Record<MomentKind, LucideIcon> = { call: Mic, screenshot: Camera, download: Download, timer: Bell, claude: Bot, song: Music };

/** What is left of the time, for the previews. On the module the native part draws it. */
function useTimeLeft(countdown?: Countdown): number | undefined {
  const [now, setNow] = useState(Date.now);
  const [came, stays] = [countdown?.came, countdown?.stays];
  useEffect(() => {
    if (came === undefined || stays === undefined) return;
    let frame = 0;
    const next = () => { setNow(Date.now()); if (Date.now() < came + stays) frame = requestAnimationFrame(next); };
    frame = requestAnimationFrame(next);
    return () => cancelAnimationFrame(frame);
  }, [came, stays]);
  return countdown && timeLeft(countdown, now);
}

type MomentIcon = ComponentType<{ x: number; y: number; size: number; color?: string; strokeWidth?: number }>;
interface MomentParts { face: Face; moment: MomentFace; left: number; family: string; Icon: MomentIcon; /** From the title to the detail. */ gap?: number; /** Titles of songs are longer than the other ones. */ large: number; /** A screenshot speaks for itself, so it is not darkened. */ clear: boolean }

function MomentBody({ face, moment }: { face: Face; moment: MomentFace }) {
  const { kind, muted, style, ring, count, at } = moment;
  const running = useTimeLeft(moment.countdown);
  const Body = MOMENT_BODIES[style];
  const { type, param } = moment.action ?? {};
  const Icon = useMemo((): MomentIcon => type ? (props) => <ActionIcon action={{ type, param }} {...props} /> : muted ? MicOff : MOMENT_ICONS[kind as MomentKind], [type, param, muted, kind]);
  // A level has to be read at a glance.
  const level = kind === 'level';
  if (kind === 'question') return <QuestionBody face={face} moment={moment} left={Math.min(1, Math.max(0, running ?? 1))} />;
  const dots = style === 'cover' ? 24 : style === 'minimal' ? 224 : 219;
  return (
    <>
      <Body face={face} moment={moment} left={Math.min(1, Math.max(0, running ?? ring ?? 1))} family={familyOf(face)} Icon={Icon} gap={level ? 34 : undefined} large={level ? moment.title.length > 5 ? 32 : 44 : kind === 'song' ? 23 : 27} clear={kind === 'screenshot' && Boolean(face.image)} />
      {count > 1 && Array.from({ length: count }, (_, index) => <circle key={index} cx={120 + (index - (count - 1) / 2) * 13} cy={dots} r="3.6" fill={index === at ? '#ffffff' : '#8b86a0'} />)}
    </>
  );
}

const DARK = '#07060b';
/** The whole question with one of its answers. The time runs on the same ring as in the `ring` style, because the native part moves it. */
function QuestionBody({ face, moment: { title, lines: page, detail, color, count, at }, left }: { face: Face; moment: MomentFace; left: number }) {
  const family = familyOf(face);
  const measure = (weight: number) => (text: string) => widthOf(text, family, weight);
  const asked = page ? [] : wrapText(detail, 170 / 17, measure(400), 3);
  const answer = captionBlock(title, 24, 58, () => 164, measure(600));
  const lines = answer.lines.slice(0, 3);
  const top = 146 - lines.length * answer.step / 2;
  return (
    <>
      <circle cx="120" cy="120" r="120" fill={DARK} />
      <path d={RING} fill="none" stroke="#2b2738" strokeWidth="7" strokeLinecap="round" />
      {left > 0 && <path d={RING} pathLength="100" strokeDasharray={`${left * 100} 200`} fill="none" stroke={color} strokeWidth="7" strokeLinecap="round" />}
      {asked.map((line, index) => <Text key={index} x={120} y={76 + (index - (asked.length - 1) / 2) * 21} size={17} weight={400} family={family} fill="#d6d2e4">{line}</Text>)}
      {page?.map((line, index) => <text key={index} x={37} y={125 + (index - (page.length - 1) / 2) * 20} fontFamily="Consolas, monospace" fontSize={15} fill="#ffffff" xmlSpace="preserve">{line}</text>)}
      {!page && <rect x="30" y="112" width="180" height="68" rx="16" fill={color} fillOpacity="0.22" />}
      {!page && lines.map((line, index) => <Text key={index} x={120} y={top + answer.step * (index + 0.5)} size={answer.size} family={family} fill="#ffffff">{line}</Text>)}
      {Array.from({ length: count }, (_, index) => <circle key={index} cx={120 + (index - (count - 1) / 2) * 15} cy={200} r="4" fill={index === at ? '#ffffff' : '#6d6880'} />)}
    </>
  );
}

/** A part of a closed ring that starts at the top. */
const closedRing = (radius: number, left: number) => ({ d: `M120 ${120 - radius}a${radius} ${radius} 0 1 1 -0.01 0`, pathLength: 100, strokeDasharray: `${left * 100} 200`, fill: 'none' });
const Shade = ({ id, from, to }: { id: string; from: number; to: number }) => (
  <><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset={from} stopColor={DARK} stopOpacity="0" /><stop offset={to} stopColor={DARK} stopOpacity="0.9" /></linearGradient><circle cx="120" cy="120" r="120" fill={`url(#${id})`} /></>
);
/** The title and the detail in the middle of the screen, cut to the room that the circle leaves. */
const Words = ({ title, detail, y, size, family, color = '#ffffff', quiet = '#d6d2e4', gap = 29, room = 190 }: { title: string; detail: string; y: number; size: number; family: string; color?: string; quiet?: string; gap?: number; room?: number }) => (
  <>
    <Text x={120} y={y} size={size} family={family} fill={color}>{clip(title, size, Math.min(room, chord(y, size) - 12), family, 600)}</Text>
    {detail && <Text x={120} y={y + gap} size={18} weight={400} family={family} fill={quiet}>{clip(detail, 18, Math.min(room, chord(y + gap, 18) - 12), family, 400)}</Text>}
  </>
);

/** The icon, the title and a detail, with a ring around them. */
function RingMoment({ face, moment: { title, detail, press, color }, left, family, Icon, large, clear }: MomentParts) {
  const middle = detail ? 104 : 116;
  return (
    <>
      {clear ? <Shade id="moment-shade" from={0.6} to={0.78} /> : face.image && <circle cx="120" cy="120" r="120" fill="#07060ba0" />}
      <path d={RING} fill="none" stroke="#2b2738" strokeWidth="7" strokeLinecap="round" />
      {left > 0 && <path d={RING} pathLength="100" strokeDasharray={`${left * 100} 200`} fill="none" stroke={color} strokeWidth="7" strokeLinecap="round" />}
      {!clear && <Icon x={97} y={middle - 62} size={46} color={color} strokeWidth={1.8} aria-hidden />}
      {!clear && <Text x={120} y={middle + 14} size={large} family={family} fill="#ffffff">{clip(title, large, 184, family, 600)}</Text>}
      {detail && <Text x={120} y={middle + 44} size={19} weight={400} family={family} fill="#d6d2e4">{clip(detail, 19, 168, family, 400)}</Text>}
      {press && <Text x={120} y={194} size={18} family={family} fill={color}>{clip(press, 18, 120, family, 600)}</Text>}
    </>
  );
}

/** The whole picture with the words at the bottom and a ring on the edge. The arrangement comes from HubDeck (see THIRD_PARTY_NOTICES.md). */
function CoverMoment({ face, moment: { title, detail, press, color }, left, family, Icon, large, gap = 26 }: MomentParts) {
  const pill = press && clip(press, 17, 112, family, 600);
  const width = pill ? widthOf(pill, family, 600) * 17 + 26 : 0;
  return (
    <>
      {face.image ? <Shade id="moment-cover" from={0.36} to={0.66} /> : <><circle cx="120" cy="120" r="120" fill={DARK} /><circle cx="120" cy="120" r="120" fill={color} opacity="0.16" /><circle cx="120" cy="84" r="40" fill={color} opacity="0.2" /><Icon x={94} y={58} size={52} color="#ffffff" strokeWidth={1.7} aria-hidden /></>}
      <circle cx="120" cy="120" r="111" fill="none" stroke="#07060b" strokeOpacity="0.55" strokeWidth="8" />
      {left > 0 && <path {...closedRing(111, left)} stroke={color} strokeWidth="8" />}
      <Words title={title} detail={detail} y={detail ? press ? 143 : 154 : 158} size={large + 1} gap={gap} family={family} />
      {pill && <><rect x={120 - width / 2} y="184" width={width} height="27" rx="13.5" fill={color} /><Text x={120} y={197} size={17} family={family} fill="#0d0e12">{pill}</Text></>}
    </>
  );
}

/** Glowing lines on black. */
function NeonMoment({ face, moment: { title, detail, press, color }, left, family, Icon, large, gap }: MomentParts) {
  const ring = closedRing(106, left);
  return (
    <>
      <filter id="moment-glow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="5" result="far" /><feMerge><feMergeNode in="far" /><feMergeNode in="far" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
      <circle cx="120" cy="120" r="120" fill="#040309" opacity={face.image ? 0.8 : 1} />
      <circle cx="120" cy="120" r="106" fill="none" stroke={color} strokeOpacity="0.16" strokeWidth="2" />
      {left > 0 && <><path {...ring} stroke={color} strokeOpacity="0.14" strokeWidth="20" /><path {...ring} stroke={color} strokeOpacity="0.3" strokeWidth="10" /><path {...ring} stroke={color} strokeWidth="4" /><path {...ring} stroke="#ffffff" strokeOpacity="0.75" strokeWidth="1.4" /></>}
      <g filter="url(#moment-glow)"><Icon x={97} y={42} size={46} color={color} strokeWidth={1.6} aria-hidden /></g>
      <g filter="url(#moment-glow)"><Text x={120} y={detail ? 118 : 126} size={large} family={family} fill={color}>{clip(title, large, 176, family, 600)}</Text></g>
      <Words title={title} detail={detail} y={detail ? 118 : 126} size={large} gap={gap} family={family} room={176} />
      {press && <Text x={120} y={188} size={18} family={family} fill={color}>{clip(press, 18, 120, family, 600)}</Text>}
    </>
  );
}

/** Black, with a small picture, the words and a thin line. */
function MinimalMoment({ face, moment: { title, detail, press, color }, left, family, Icon, large, gap }: MomentParts) {
  return (
    <>
      <circle cx="120" cy="120" r="121" fill="#000000" />
      {face.image ? <><clipPath id="moment-small"><rect x="86" y="26" width="68" height="68" rx="10" /></clipPath><image href={face.image} x="86" y="26" width="68" height="68" preserveAspectRatio="xMidYMid slice" clipPath="url(#moment-small)" /></>
        : <Icon x={98} y={42} size={44} color="#ffffff" strokeWidth={1.5} aria-hidden />}
      <Words title={title} detail={detail} y={detail ? 119 : 128} size={large} gap={gap} family={family} quiet="#9a95ac" room={196} />
      <rect x="60" y="172" width="120" height="4" fill="#26232f" />
      {left > 0 && <rect x="60" y="172" width={120 * left} height="4" fill={color} />}
      {press && <Text x={120} y={198} size={17} family={family} fill="#ffffff">{clip(press, 17, 120, family, 600)}</Text>}
    </>
  );
}

const TICKS = Array.from({ length: 60 }, (_, index) => {
  // In the middle of its part, so that the ticks go out one after another.
  const angle = (index + 0.5) * Math.PI / 30;
  const [x, y] = [Math.sin(angle), -Math.cos(angle)];
  return `M${(120 + x * 99).toFixed(2)} ${(120 + y * 99).toFixed(2)}L${(120 + x * 113).toFixed(2)} ${(120 + y * 113).toFixed(2)}`;
});
/** Ticks around the edge, as on a watch. */
function TicksMoment({ face, moment: { title, detail, press, color }, left, family, Icon, large, gap }: MomentParts) {
  const lit = Math.round(left * 60);
  return (
    <>
      <circle cx="120" cy="120" r="120" fill={DARK} opacity={face.image ? 0.72 : 1} />
      <path d={TICKS.slice(lit).join('')} stroke="#ffffff" strokeOpacity="0.16" strokeWidth="4" />
      {lit > 0 && <path d={TICKS.slice(0, lit).join('')} stroke={color} strokeWidth="4" />}
      <Icon x={101} y={46} size={38} color={color} strokeWidth={1.8} aria-hidden />
      <Words title={title} detail={detail} y={detail ? 114 : 122} size={large} gap={gap} family={family} room={172} />
      {press && <Text x={120} y={180} size={18} family={family} fill={color}>{clip(press, 18, 120, family, 600)}</Text>}
    </>
  );
}

/** The color fills the screen and goes down with the time. */
function FillMoment({ face, moment: { title, detail, press, color }, left, family, Icon, large, gap }: MomentParts) {
  const top = 240 * (1 - left);
  return (
    <>
      <circle cx="120" cy="120" r="121" fill={DARK} opacity={face.image ? 0.66 : 1} />
      <clipPath id="moment-round"><circle cx="120" cy="120" r="120" /></clipPath>
      {left > 0 && <g clipPath="url(#moment-round)"><rect x="0" y={top} width="240" height={240 - top} fill={color} opacity="0.42" /></g>}
      <Icon x={99} y={44} size={42} color="#ffffff" strokeWidth={1.8} aria-hidden />
      <Words title={title} detail={detail} y={detail ? 116 : 124} size={large + 1} gap={gap} family={family} quiet="#ffffff" room={200} />
      {press && <Text x={120} y={190} size={18} family={family} fill="#ffffff">{clip(press, 18, 130, family, 600)}</Text>}
    </>
  );
}

const MOMENT_BODIES = { ring: RingMoment, cover: CoverMoment, neon: NeonMoment, minimal: MinimalMoment, ticks: TicksMoment, fill: FillMoment } satisfies Record<MomentStyle, (parts: MomentParts) => ReactElement>;

const Paused = ({ x, y, size }: { x: number; y: number; size: number }) => (
  <g><circle cx={x} cy={y} r={size / 2} fill="#07060bb8" /><path d={`M${x - size * 0.11} ${y - size * 0.18}v${size * 0.36}M${x + size * 0.11} ${y - size * 0.18}v${size * 0.36}`} stroke="#fff" strokeWidth={size * 0.11} strokeLinecap="round" /></g>
);

const RING = 'M46.5 193.5A104 104 0 1 1 193.5 193.5';

const WARN = '#ffb84d';

/** The same room for each value, with its name over it. */
function RowsBody({ face, rows }: { face: Face; rows: [string, string][] }) {
  const dial = face.screen === 'dial';
  const family = familyOf(face);
  const [middle, room, name, value] = dial ? [120, 168, 20, 50] : [36, 66, 11, 21];
  const all = dial ? [44, 196] : [3, 69];
  const part = (all[1] - all[0]) / rows.length;
  return <>{rows.map(([label, text], index) => {
    const top = all[0] + part * index;
    const labelSize = label && face.place !== 'none' ? scaled(name, Math.min(130, face.textSize ?? 100)) : 0;
    const size = Math.max(8, Math.min(scaled(value, face.mainSize), room / widthOf(text, family, 700), part - labelSize * 1.2));
    const from = top + (part - labelSize * 1.2 - size) / 2;
    return <g key={index}>{labelSize > 0 && <Text x={middle} y={from + labelSize * 0.6} size={labelSize} family={family} fill={face.textColor ?? QUIET}>{clip(label, labelSize, room, family, 600)}</Text>}
      <Text x={middle} y={from + labelSize * 1.2 + size / 2} size={size} weight={700} family={family} fill={face.gaugeColor ?? '#ffffff'}>{text}</Text></g>;
  })}</>;
}

/** Room for the icon before the value, in the size of the value. */
const ICON_ROOM = 1.12;

function WidgetBody({ face, widget }: { face: Face; widget: Widget }) {
  const { label, value, unit, detail, fraction, alert, dim, more, oneLine } = widget;
  const icon = widget.icon && WEATHER_ICONS[widget.icon];
  const dial = face.screen === 'dial';
  const family = familyOf(face);
  const middle = dial ? 120 : 36;
  const quiet = face.textColor ?? QUIET;
  const main = alert ? ALERT : widget.warn ? WARN : face.gaugeColor ?? '#ffffff';
  const accent = alert ? ALERT : widget.warn ? WARN : face.gaugeColor ?? ACCENT;
  const filled = Math.min(1, Math.max(0, fraction ?? 0));
  let [top, bottom] = dial ? [48, fraction === undefined ? 196 : 190] : [5, fraction === undefined ? 67 : 58];
  const room = dial ? 166 : 64;

  const percent = !dial && unit === '%';
  const lines: { text: string; size: number; weight?: number }[] = [];
  const labelSize = scaled(dial ? 21 : 11.5, face.textSize);
  const wrapped = label ? wrapText(label, (dial ? 150 : 66) / labelSize, (part) => widthOf(part, family, 600)) : [];
  // A long title of a meeting would leave no room for the time.
  const most = oneLine ? dial ? 2 : 1 : wrapped.length;
  const labels = wrapped.length > most ? [...wrapped.slice(0, most - 1), clip(wrapped.slice(most - 1).join(' '), labelSize, dial ? 150 : 66, family, 600)] : wrapped;
  let labelTop: number | undefined;
  if (labels.length && face.textY !== undefined) {
    const tall = labels.length * labelSize * 1.16;
    labelTop = blockTop(face.textY, tall, middle * 2);
    const [from, to] = freePlace(labelTop, tall, [top, bottom], 1);
    // Without enough room the value stays where it was, and the label is over it.
    if (to - from >= (dial ? 60 : 20)) [top, bottom] = [from, to];
  } else lines.push(...labels.map((text) => ({ text, size: labelSize })));
  const under: typeof lines = [];
  if (dial && unit) under.push({ text: unit, size: scaled(21, face.textSize) });
  // A key has room for one line. The detail repeats the unit.
  const second = dial ? detail : detail ?? (percent ? undefined : unit);
  if (second) under.push({ text: second, size: scaled(dial ? (unit ? 17 : 21) : 11, face.textSize), weight: dial && unit ? 400 : 600 });
  if (dial && more) under.push({ text: more, size: scaled(17, face.textSize), weight: 400 });
  const height = (items: typeof lines) => items.reduce((sum, item) => sum + item.size * 1.25, 0);

  const wide = widthOf(value, family, 700) + (percent ? widthOf(' %', family, 600) * 0.55 : 0) + (icon ? ICON_ROOM : 0);
  const size = Math.max(8, Math.min(scaled(dial ? 62 : 26, face.mainSize), room / wide, (bottom - top - height(lines) - height(under)) / 1.05));
  const rows = face.place === 'bottom' ? [{ text: value, size, value: true }, ...under, ...lines] : [...lines, { text: value, size, value: true }, ...under];
  let y = (top + bottom - height(lines) - height(under) - size * 1.05) / 2;
  return (
    <g opacity={dim ? 0.25 : 1}>
      {fraction !== undefined && (dial ? <>
        <path d={RING} fill="none" stroke="#2b2738" strokeWidth="11" strokeLinecap="round" />
        {filled > 0 && <path d={RING} pathLength="100" strokeDasharray={`${filled * 100} 200`} fill="none" stroke={accent} strokeWidth="11" strokeLinecap="round" />}
      </> : <>
        <rect x="9" y="61" width="54" height="4" rx="2" fill="#332f42" /><rect x="9" y="61" width={54 * filled} height="4" rx="2" fill={accent} />
      </>)}
      {labelTop !== undefined && <Lines block={{ lines: labels, size: labelSize, step: labelSize * 1.16, height: 0 }} top={labelTop} x={middle} family={family} fill={quiet} />}
      {rows.map((row, index) => {
        const line = row.size * ('value' in row ? 1.05 : 1.25);
        const at = y + line / 2;
        y += line;
        if ('value' in row) return (<g key={index}>
          {icon && <svg x={middle - wide * size / 2} y={at - size * 0.42} width={size * 0.95} height={size * 0.84} viewBox={`0 0 ${icon.width} ${icon.height}`}><path d={icon.path} fill={face.gaugeColor ?? icon.color} /></svg>}
          <text x={middle + (icon ? ICON_ROOM * size / 2 : 0)} y={at + size * 0.35} textAnchor="middle" fontFamily={family} fontSize={size} fontWeight={700} fill={main}>{value}{percent && <tspan fontSize={size * 0.55} fontWeight={600}> %</tspan>}</text></g>
        );
        const weight = 'weight' in row ? row.weight : 600;
        return <Text key={index} x={middle} y={at} size={row.size} weight={weight} family={family} fill={quiet}>{clip(row.text, row.size, dial ? Math.min(176, chord(at, row.size) - 14) : 68, family, weight ?? 600)}</Text>;
      })}
    </g>
  );
}

/** The action is on: OBS records, the scene is live, or the source is visible or muted. */
const Frame = ({ screen, color = STATE_ON }: Pick<Face, 'screen'> & { color?: string }) => screen === 'dial' ? <circle className="state-frame" cx="120" cy="120" r="116" fill="none" stroke={color} strokeWidth="5" />
  : <rect className="state-frame" x="1.5" y="1.5" width="69" height="69" rx="9" fill="none" stroke={color} strokeWidth="3" />;

/** One color or a gradient. */
function Fill({ screen, from, to, angle, corner }: { screen: Face['screen']; from: string; to?: string; angle?: number; corner: number }) {
  const id = `fill-${from.slice(1)}-${to?.slice(1)}-${angle ?? ''}`;
  const paint = to ? `url(#${id})` : from;
  return <>
    {to && <linearGradient id={id} {...gradientLine(angle)}><stop offset="0" stopColor={from} /><stop offset="1" stopColor={to} /></linearGradient>}
    {screen === 'dial' ? <circle cx="120" cy="120" r="120" fill={paint} /> : <rect width="72" height="72" rx={corner} fill={paint} />}
  </>;
}

/** The corner is easy to see also over a picture. On the dial it is a badge at the top. */
const Failure = ({ screen }: Pick<Face, 'screen'>) => screen === 'dial'
  ? <g className="failure"><circle cx="120" cy="24" r="17" fill={FAILED} /><path d="M120 14v12M120 31.5v.5" stroke="#fff" strokeWidth="4" strokeLinecap="round" /></g>
  : <g className="failure"><path d="M44 0H62a10 10 0 0 1 10 10V28Z" fill={FAILED} /><path d="M61.5 6v7M61.5 17v.3" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" /></g>;

/** A ring when turning controls the function, dots when it chooses one. */
function Menu({ count, index, active }: NonNullable<Face['menu']>) {
  if (active) return <circle cx="120" cy="120" r="112" fill="none" stroke={ACCENT} strokeWidth="7" />;
  return <>{Array.from({ length: count }, (_, dot) => (
    <circle key={dot} className="dial-dot" cx={120 + (dot - (count - 1) / 2) * 13} cy="211" r={dot === index ? 5 : 3.2} fill={dot === index ? ACCENT : '#6d6780'} />
  ))}</>;
}
