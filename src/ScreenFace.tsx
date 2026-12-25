import { Bell, Camera, Download, Mic, MicOff, Music, type LucideIcon } from 'lucide-react';
import { ActionIcon } from './icons';
import type { MomentFace, MomentKind } from './moments';
import type { ObsStatus } from './obs';
import type { Action, IconShape, TextPlace } from './types';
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
  title?: string;
  subtitle?: string;
  widget?: Widget;
  /** The song that plays. Its cover is in `image`. */
  song?: { title: string; artist: string; playing: boolean; fraction?: number };
  /** Something that has just happened, with what a press of the dial does about it. A picture is in `image`. */
  moment?: MomentFace;
  color: string;
  textColor?: string;
  gaugeColor?: string;
  place?: TextPlace;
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

/** Pixels of the real screens. */
export const SCREEN_SIZE = { key: 72, dial: 240 };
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

function clip(text: string, size: number, room: number, font: string, weight: number): string {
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

/** The same drawing for the preview and for the real screen. */
export function ScreenFace({ face, size, x, y, withImage }: ScreenFaceProps) {
  const { screen, image, widget, icon, action, menu, moment } = face;
  const side = SCREEN_SIZE[screen];
  const layers = (widget || icon) && image;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" className="screen-face" width={size} height={size} x={x} y={y} viewBox={`0 0 ${side} ${side}`}>
      {withImage && image && <image href={image} width={side} height={side} preserveAspectRatio="xMidYMid slice" style={{ clipPath: screen === 'dial' ? 'circle(50%)' : 'inset(0 round 10px)' }} />}
      {layers && (screen === 'dial' ? <circle cx={side / 2} cy={side / 2} r={side / 2} fill={SHADE} /> : <rect width={side} height={side} rx="10" fill={SHADE} />)}
      <g opacity={face.status === 'missing' ? 0.35 : 1}>{moment ? <MomentBody face={face} moment={moment} /> : face.song ? <SongBody face={face} song={face.song} /> : widget ? <WidgetBody face={face} widget={widget} /> : (icon || action || face.title) && <IconBody face={face} />}</g>
      {face.status === 'on' && <Frame screen={screen} />}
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

function IconBody({ face }: { face: Face }) {
  const { screen, action, icon, image, title, subtitle, place = 'bottom' } = face;
  const family = familyOf(face);
  const dial = screen === 'dial';
  const middle = dial ? 120 : 36;
  const text = title && scaled(dial ? 24 : 12.5, face.textSize);
  const small = subtitle && scaled(dial ? 18 : 0, face.textSize);
  /** Top and bottom of the space for the icon together with the text. */
  const [top, bottom] = dial ? [34, 196] : [5, 67];
  const gap = dial ? 10 : 3;
  const textHeight = (text ? text * 1.2 : 0) + (small ? small * 1.25 : 0);
  const drawn = icon || action;
  const beside = drawn && text && place !== 'middle';
  const iconSize = Math.min(scaled(dial ? 62 : 30, face.mainSize), bottom - top - (beside ? textHeight + gap : 0));
  let iconY = middle;
  let textTop = middle - textHeight / 2;
  if (beside) {
    // On the dial they stand together in the middle, on a key the text stays at the edge.
    const start = dial ? middle - (iconSize + gap + textHeight) / 2 - 2 : top;
    const end = dial ? start + iconSize + gap + textHeight : bottom;
    textTop = place === 'top' ? start : end - textHeight;
    iconY = place === 'top' ? (start + textHeight + gap + end) / 2 : (start + end - textHeight - gap) / 2;
  } else if (text && place !== 'middle' && (image || dial)) textTop = place === 'top' ? top : bottom - textHeight;
  else if (text && place !== 'middle' && face.place) textTop = place === 'top' ? top : bottom - textHeight;
  const titleY = textTop + (text || 0) * 0.6;
  const smallY = textTop + textHeight - (small || 0) * 0.6;
  const room = (y: number, size: number) => dial ? Math.min(196, chord(y, size)) : 66;
  const corner = { x: middle - iconSize / 2, y: iconY - iconSize / 2 };
  return (
    <>
      {drawn && <g opacity={text && place === 'middle' ? 0.3 : 1}>
        {face.picture ? <image {...corner} href={face.picture} width={iconSize} height={iconSize} /> : icon ? <svg {...corner} width={iconSize} height={iconSize} viewBox={`0 0 ${icon.width} ${icon.height}`}><path d={icon.path} fill={face.color} /></svg>
          : <ActionIcon action={action!} status={face.status} {...corner} size={iconSize} color={face.color} />}
      </g>}
      {image && text && !dial && <rect y={textTop - 2} width="72" height={textHeight + 4} fill="#000000a8" />}
      {text && <Text x={middle} y={titleY} size={text} family={family} fill={face.textColor ?? '#ffffff'}>{clip(title, text, room(titleY, text), family, 600)}</Text>}
      {small && <Text x={middle} y={smallY} size={small} weight={400} family={family} fill={face.textColor ?? QUIET}>{clip(subtitle, small, room(smallY, small), family, 400)}</Text>}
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
  const top = dial ? (place === 'top' ? 54 : 186 - height) : place === 'top' ? 3 : 69 - height;
  const [titleY, artistY] = [top + large * 0.6, top + height - small * 0.6];
  const room = (y: number, size: number) => dial ? Math.min(180, chord(y, size) - 16) : 66;
  const picture = named ? (place === 'top' ? (top + height + (dial ? 200 : 69)) / 2 : (top + (dial ? 40 : 3)) / 2) : middle;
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
  const [top, bottom] = dial ? [48, fraction === undefined ? 196 : 190] : [5, fraction === undefined ? 67 : 58];
  const room = dial ? 166 : 64;

  const percent = !dial && unit === '%';
  const lines: { text: string; size: number; weight?: number }[] = [];
  if (label) lines.push({ text: label, size: scaled(dial ? 21 : 11.5, face.textSize) });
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
const Frame = ({ screen }: Pick<Face, 'screen'>) => screen === 'dial' ? <circle className="state-frame" cx="120" cy="120" r="116" fill="none" stroke={STATE_ON} strokeWidth="5" />
  : <rect className="state-frame" x="1.5" y="1.5" width="69" height="69" rx="9" fill="none" stroke={STATE_ON} strokeWidth="3" />;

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
