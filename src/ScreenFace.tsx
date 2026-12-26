import { Bell, Camera, Download, Mic, MicOff, Music, type LucideIcon } from 'lucide-react';
import { blockTop, captionBlock, freePlace, wrapText } from './caption';
import { ActionIcon } from './icons';
import type { MomentFace, MomentKind } from './moments';
import type { ObsStatus } from './obs';
import type { Action, IconShape, TextPlace, Placing } from './types';
import { SCREEN_SIZE } from './screenSize';
import { useAnimation } from './animations';
import { DIAL_IDLE_IMAGE } from './model';
import { aspectOf, gradientLine, placePicture } from './placing';
import { wallPicture, type Wall } from './wallpaper';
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
  song?: { title: string; artist: string; playing: boolean; fraction?: number };
  /** Something that has just happened, with what a press of the dial does about it. A picture is in `image`. */
  moment?: MomentFace;
  /** Part of the picture that is spread over all keys. */
  wall?: Wall;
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
const QUIET = '#b9b4cc';
/** Over a picture behind an icon or a gauge, so they stay readable. */
const SHADE = '#07060bb0';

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
  const blank = !moment && !face.song && !widget && !icon && !action && !face.title && (!image || image === DIAL_IDLE_IMAGE);
  const moving = useAnimation(withImage ? face.animation : undefined);
  const movingWall = useAnimation(withImage ? face.wall?.animation : undefined);
  const corner = face.round ? 10 : SQUARE;
  const layers = (widget || icon) && image;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" className="screen-face" width={size} height={size} x={x} y={y} viewBox={`0 0 ${side} ${side}`}>
      {withImage && <clipPath id={`shape-${screen}-${corner}`}>{screen === 'dial' ? <circle cx="120" cy="120" r="120" /> : <rect width={side} height={side} rx={corner} />}</clipPath>}
      {face.fill && !blank && (withImage || !image) && <Fill screen={screen} from={face.fill} to={face.fill2} angle={face.angle} corner={withImage ? corner : 0} />}
      {withImage && image && <g clipPath={`url(#shape-${screen}-${corner})`}><image href={moving ?? image} {...placePicture(face.placing ?? {}, side, side)} preserveAspectRatio={aspectOf(face.placing)} /></g>}
      {withImage && face.wall && <g clipPath={`url(#shape-${screen}-${corner})`}><svg width={side} height={side} viewBox={`${face.wall.x} ${face.wall.y} ${side} ${side}`}><image href={movingWall ?? wallPicture(face.wall.id)} {...placePicture(face.wall.placing ?? {}, face.wall.width, face.wall.height)} preserveAspectRatio={aspectOf(face.wall.placing)} /></svg></g>}
      {face.wall && face.wall.shade > 0 && <rect width={side} height={side} rx={screen === 'dial' ? side / 2 : withImage ? corner : 0} fill="#07060b" fillOpacity={face.wall.shade / 100} />}
      {layers && (screen === 'dial' ? <circle cx={side / 2} cy={side / 2} r={side / 2} fill={SHADE} /> : <rect width={side} height={side} rx={withImage ? corner : 0} fill={SHADE} />)}
      {face.round && !withImage && (!blank || face.wall) && screen === 'key' && <path d={CORNERS} fill="#07060b" />}
      <g opacity={face.status === 'missing' ? 0.35 : 1}>{moment ? <MomentBody face={face} moment={moment} /> : face.song ? <SongBody face={face} song={face.song} /> : widget ? <WidgetBody face={face} widget={widget} /> : (icon || action || face.title) && <IconBody face={face} />}</g>
      {face.frame && !blank ? <Frame screen={screen} color={face.frame} /> : face.status === 'on' && !face.chosen && <Frame screen={screen} />}
      {menu && <Menu {...menu} />}
      {face.failed && <Failure screen={screen} />}
    </svg>
  );
}

const familyOf = ({ font }: Face) => font ? `'${font.replaceAll("'", '')}', '${DEFAULT_FONT}', sans-serif` : `'Segoe UI Variable Text', '${DEFAULT_FONT}', sans-serif`;
const scaled = (size: number, percent = 100) => size * percent / 100;
/** Puts the middle of the letters on the given height. */
const Text = ({ y, x, size, weight = 600, fill, family, children }: { y: number; x: number; size: number; weight?: number; fill: string; family: string; children: string }) => (
  <text x={x} y={y + size * 0.35} textAnchor="middle" fontFamily={family} fontSize={size} fontWeight={weight} fill={fill}>{children}</text>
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

function Lines({ block, top, x, family, fill }: { block: ReturnType<typeof captionOf>; top: number; x: number; family: string; fill: string }) {
  return <>{block.lines.map((line, index) => <Text key={index} x={x} y={top + block.step * (index + 0.5)} size={block.size} family={family} fill={fill}>{line}</Text>)}</>;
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
      {block && <Lines block={block} top={textTop} x={middle} family={family} fill={face.textColor ?? '#ffffff'} />}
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
  const named = place !== 'none';
  const [large, small] = [scaled(dial ? 24 : 12, face.textSize), scaled(dial ? 18 : 10, face.textSize)];
  const title = song.title || song.artist;
  const artist = song.title ? song.artist : '';
  const height = large * 1.2 + (artist ? small * 1.25 : 0);
  const top = face.textY !== undefined ? blockTop(face.textY, height, middle * 2) : dial ? (place === 'top' ? 54 : 186 - height) : place === 'top' ? 3 : 69 - height;
  const [titleY, artistY] = [top + large * 0.6, top + height - small * 0.6];
  const room = (y: number, size: number) => dial ? Math.min(180, chord(y, size) - 16) : 66;
  const picture = named ? ((face.textY === undefined ? place === 'top' : top + height / 2 < middle) ? (top + height + (dial ? 200 : 69)) / 2 : (top + (dial ? 40 : 3)) / 2) : middle;
  const note = scaled(dial ? 56 : 26, face.mainSize);
  const filled = Math.min(1, Math.max(0, song.fraction ?? 0));
  return (
    <>
      {image && (dial ? <circle cx="120" cy="120" r="120" fill={named ? SHADE : '#07060b50'} /> : named && <rect y={top - 3} width="72" height={height + 6} fill="#000000b0" />)}
      {!image && song.playing && <Music x={middle - note / 2} y={picture - note / 2} size={note} color={face.color} strokeWidth={1.8} aria-hidden />}
      {!song.playing && <Paused x={middle} y={picture} size={dial ? 50 : 26} />}
      {dial && song.fraction !== undefined && <>
        <path d={RING} fill="none" stroke="#2b2738" strokeWidth="8" strokeLinecap="round" />
        {filled > 0 && <path d={RING} pathLength="100" strokeDasharray={`${filled * 100} 200`} fill="none" stroke={face.gaugeColor ?? ACCENT} strokeWidth="8" strokeLinecap="round" />}
      </>}
      {named && <Text x={middle} y={titleY} size={large} family={family} fill={face.textColor ?? '#ffffff'}>{clip(title, large, room(titleY, large), family, 600)}</Text>}
      {named && artist && <Text x={middle} y={artistY} size={small} weight={400} family={family} fill={face.textColor ?? '#d6d2e4'}>{clip(artist, small, room(artistY, small), family, 400)}</Text>}
    </>
  );
}

const MOMENT_ICONS: Record<MomentKind, LucideIcon> = { call: Mic, screenshot: Camera, download: Download, timer: Bell, song: Music };

/** The icon, the title and a detail, with a ring for the time that is left. At the bottom is what a press does. */
function MomentBody({ face, moment }: { face: Face; moment: MomentFace }) {
  const { kind, muted, title, detail, press, ring, color, count, at } = moment;
  const family = familyOf(face);
  const Icon = muted ? MicOff : MOMENT_ICONS[kind];
  const size = 46;
  // Titles of songs are longer than the other ones.
  const large = kind === 'song' ? 23 : 27;
  const middle = detail ? 104 : 116;
  // A screenshot speaks for itself, so only the place for the text below it is dark.
  const clear = kind === 'screenshot' && face.image;
  return (
    <>
      {clear ? <><linearGradient id="moment-shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0.6" stopColor="#07060b" stopOpacity="0" /><stop offset="0.78" stopColor="#07060b" stopOpacity="0.88" /></linearGradient><circle cx="120" cy="120" r="120" fill="url(#moment-shade)" /></>
        : face.image && <circle cx="120" cy="120" r="120" fill="#07060ba0" />}
      <path d={RING} fill="none" stroke="#2b2738" strokeWidth="7" strokeLinecap="round" />
      {(ring ?? 1) > 0 && <path d={RING} pathLength="100" strokeDasharray={`${(ring ?? 1) * 100} 200`} fill="none" stroke={color} strokeWidth="7" strokeLinecap="round" />}
      {!clear && <Icon x={120 - size / 2} y={middle - 62} size={size} color={color} strokeWidth={1.8} aria-hidden />}
      {!clear && <Text x={120} y={middle + 14} size={large} family={family} fill="#ffffff">{clip(title, large, 184, family, 600)}</Text>}
      {detail && <Text x={120} y={middle + 44} size={19} weight={400} family={family} fill="#d6d2e4">{clip(detail, 19, 168, family, 400)}</Text>}
      {press && <Text x={120} y={194} size={18} family={family} fill={color}>{clip(press, 18, 120, family, 600)}</Text>}
      {count > 1 && Array.from({ length: count }, (_, index) => <circle key={index} cx={120 + (index - (count - 1) / 2) * 13} cy="219" r="3.6" fill={index === at ? '#ffffff' : '#5b5670'} />)}
    </>
  );
}

const Paused = ({ x, y, size }: { x: number; y: number; size: number }) => (
  <g><circle cx={x} cy={y} r={size / 2} fill="#07060bb8" /><path d={`M${x - size * 0.11} ${y - size * 0.18}v${size * 0.36}M${x + size * 0.11} ${y - size * 0.18}v${size * 0.36}`} stroke="#fff" strokeWidth={size * 0.11} strokeLinecap="round" /></g>
);

const RING = 'M46.5 193.5A104 104 0 1 1 193.5 193.5';

function WidgetBody({ face, widget }: { face: Face; widget: Widget }) {
  const { label, value, unit, detail, fraction, alert, dim } = widget;
  const dial = face.screen === 'dial';
  const family = familyOf(face);
  const middle = dial ? 120 : 36;
  const quiet = face.textColor ?? QUIET;
  const main = alert ? ALERT : face.gaugeColor ?? '#ffffff';
  const accent = alert ? ALERT : face.gaugeColor ?? ACCENT;
  const filled = Math.min(1, Math.max(0, fraction ?? 0));
  let [top, bottom] = dial ? [48, fraction === undefined ? 196 : 190] : [5, fraction === undefined ? 67 : 58];
  const room = dial ? 166 : 64;

  const percent = !dial && unit === '%';
  const lines: { text: string; size: number; weight?: number }[] = [];
  const labelSize = scaled(dial ? 21 : 11.5, face.textSize);
  const labels = label ? wrapText(label, (dial ? 150 : 66) / labelSize, (part) => widthOf(part, family, 600)) : [];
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
  const height = (items: typeof lines) => items.reduce((sum, item) => sum + item.size * 1.25, 0);

  const wide = widthOf(value, family, 700) + (percent ? widthOf(' %', family, 600) * 0.55 : 0);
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
        if ('value' in row) return (
          <text key={index} x={middle} y={at + size * 0.35} textAnchor="middle" fontFamily={family} fontSize={size} fontWeight={700} fill={main}>{value}{percent && <tspan fontSize={size * 0.55} fontWeight={600}> %</tspan>}</text>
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
