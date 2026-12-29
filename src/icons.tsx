import {
  Bot, Gamepad2, BotMessageSquare, ChartPie, CircleStop, MessageCircle, MessageCircleMore, MessageCircleReply, MessageSquareText, MessagesSquare,
  Blinds, Braces, CirclePlay, DoorOpen, Fan, Gauge, Heart, House, ListMinus, ListPlus, Power, SlidersHorizontal, Sparkles, Thermometer, User, VolumeOff,
  AlarmClock, Blend, AppWindow, ArrowLeftRight, AudioLines, Camera, CirclePause, Eye, EyeOff, Radio, SlidersVertical, Video, VolumeX, ChevronsDown, ChevronsUp, Clapperboard, ClipboardPaste, Copy, CornerLeftUp, Film, Folder, GalleryHorizontalEnd, Globe, HardDrive, History, Keyboard, Layers, ListMusic, ListOrdered, Mic, MicOff, Monitor, Mouse, Music, PanelsTopLeft, Play,
  Redo2, TextCursorInput, Scissors, Send, SkipBack, SkipForward, Square, SquareTerminal, Speaker, Rewind, Save, Cable, Lightbulb, SunDim, Lock, Moon, Sun, Timer, Undo2, Volume2, Webhook, ZoomIn, ZoomOut, type LucideIcon,
  Disc3, ListRestart, Repeat, Shuffle, ListEnd, MonitorSpeaker, FastForward, ListVideo, AppWindowMac, ClipboardList, ClipboardPen, Columns2, CalendarClock, CloudSun, Hourglass, Crop, LayoutDashboard, LayoutGrid, RefreshCw, ScanEye, Activity, BellOff, MonitorCog, SquareCode, Workflow,
  MonitorPlay, GalleryHorizontal, WandSparkles, LibraryBig, CircleUser, ImageDown, SquareSplitHorizontal, Bookmark, Command, CaseSensitive, Projector,
} from 'lucide-react';
import type { IconDefinition } from '@fortawesome/free-solid-svg-icons';
import { faClaude } from '@fortawesome/free-brands-svg-icons/faClaude';
import { faObsStudio } from '@fortawesome/free-brands-svg-icons/faObsStudio';
import { faSpotify } from '@fortawesome/free-brands-svg-icons/faSpotify';
import { faWhatsapp } from '@fortawesome/free-brands-svg-icons/faWhatsapp';
import { FILLED, FILLED_HOME, FILLED_STATE } from './filledIcons';
import { domainOf } from './home';
import type { IntegrationId } from './integrations';
import { PARENT_PAGE } from './keyPages';
import { RECORD_COLOR, TALK_WHILE_HELD } from './model';
import { SET_ICONS } from './setIcons';
import { DEVICE_KINDS, deviceParts } from './soundDevice';
import type { ObsStatus } from './obs';
import type { Action, ActionType } from './types';

const ICONS: Record<Exclude<ActionType, 'record'>, LucideIcon> = {
  app: AppWindow, game: Gamepad2, keys: Keyboard, text: TextCursorInput, copyText: ClipboardPen, macro: ListOrdered, folder: HardDrive, keyFolder: Folder, web: Globe, http: Send, script: SquareTerminal,
  obsStudio: Columns2, obsPreview: MonitorPlay, obsTransition: Blend, obsScenes: GalleryHorizontal, obsFilter: WandSparkles, obsCollection: LibraryBig, obsProfile: CircleUser, obsMedia: Film, obsScreenshot: ImageDown, obsSplit: SquareSplitHorizontal, obsChapter: Bookmark, obsRefresh: RefreshCw, obsHotkey: Command, obsText: CaseSensitive, obsProjector: Projector, obsStats: Activity,
  play: Play, song: Disc3, stop: Square, previous: SkipBack, next: SkipForward, shuffle: Shuffle, repeat: Repeat, sound: Music, stopSounds: BellOff, mute: MicOff, muteProgram: VolumeOff, soundDevice: Speaker, recordPause: CirclePause, stream: Radio, virtualCamera: Video, replayBuffer: Rewind, replaySave: Save, monitorInput: Cable, moduleLight: Lightbulb, away: DoorOpen, moduleBrightness: SunDim, scene: Clapperboard, sourceVisibility: Eye, obsMute: VolumeX, obsVolume: SlidersVertical, profile: Layers, autoProfiles: Workflow, page: PanelsTopLeft,
  undo: Undo2, redo: Redo2, copy: Copy, cut: Scissors, paste: ClipboardPaste, zoomIn: ZoomIn, zoomOut: ZoomOut, scrollUp: ChevronsUp, scrollDown: ChevronsDown,
  desktop: GalleryHorizontalEnd, screenshot: Camera, lock: Lock, sleep: Moon, shutdown: Power, placeWindow: Columns2, windowSet: LayoutDashboard, windows: LayoutGrid, windowView: AppWindowMac, peekWindow: ScanEye, screenPart: Crop, clips: ClipboardList, crank: RefreshCw, screen: Monitor, timer: AlarmClock, stopwatch: Timer, pomodoro: Hourglass, weather: CloudSun, calendar: CalendarClock, webValue: Gauge, scriptValue: SquareCode, gauges: Activity,
  volume: Volume2, appVolume: AudioLines, otherVolume: Blend, microphone: Mic, brightness: Sun, monitorVolume: MonitorSpeaker, nextTurn: ListRestart, turnInput: MonitorCog, scroll: Mouse, zoom: ZoomIn, timeline: Film,
  haSwitch: Power, haRun: Sparkles, haShow: Gauge, haService: Braces, haLevel: SlidersHorizontal, spotifyLike: Heart, spotifyAdd: ListPlus, spotifyRemove: ListMinus, spotifyPlay: CirclePlay, spotifyPick: ListVideo, spotifyBrowse: ListVideo, claudeSession: Bot, claudeAnswer: MessageCircleReply, claudeBrowse: Bot, claudePrompt: BotMessageSquare, claudePick: MessagesSquare, claudeStop: CircleStop, claudeNew: SquareTerminal, claudeLimit: ChartPie, whatsappUnread: MessageCircleMore, whatsappChat: MessageSquareText, whatsappKeys: MessageCircle, spotifyQueue: ListEnd, spotifyDevice: MonitorSpeaker, spotifyVolume: Volume2, seek: FastForward,
  turnTrack: ListMusic, turnUndo: History, turnDesktop: GalleryHorizontalEnd, turnKeys: ArrowLeftRight,
};

/** Things from Home Assistant by their kind. */
const HOME_ICONS: Record<keyof typeof FILLED_HOME, LucideIcon> = { light: Lightbulb, cover: Blinds, fan: Fan, climate: Thermometer, lock: Lock, binary_sensor: DoorOpen, media_player: Speaker, person: User, script: ListOrdered };
const homeKind = ({ type, param = '' }: Action) => { const kind = type.startsWith('ha') && type !== 'haService' ? domainOf(param) : ''; return Object.hasOwn(HOME_ICONS, kind) ? kind as keyof typeof FILLED_HOME : undefined; };

interface IconProps {
  action: Action;
  /** Some icons show the state. */
  status?: ObsStatus;
  /** Solid shapes instead of lines. */
  filled?: boolean;
  size?: number;
  color?: string;
  /** Position inside another SVG. */
  x?: number;
  y?: number;
}

/** A state or a setting that has an icon of its own. */
function stateIcon({ type, param }: Action, status?: ObsStatus): keyof typeof FILLED_STATE | undefined {
  if (type === 'page' && param === PARENT_PAGE) return 'up';
  if (type === 'keys' && /^ctrl\s*\+\s*z$/i.test(param?.trim() ?? '')) return 'undo';
  if (type === 'mute' && status) return status === 'off' ? 'microphone' : 'muted';
  if ((type === 'mute' && param === TALK_WHILE_HELD) || (type === 'soundDevice' && deviceParts(param).kind === DEVICE_KINDS[1])) return 'microphone';
  if (status === 'off' && type === 'sourceVisibility') return 'hidden';
  return status === 'off' && type === 'obsMute' ? 'volume' : undefined;
}
const STATE_ICONS: Record<keyof typeof FILLED_STATE, LucideIcon> = { up: CornerLeftUp, undo: Undo2, microphone: Mic, muted: MicOff, hidden: EyeOff, volume: Volume2 };

export function ActionIcon({ action, status, filled, size = 20, color, x, y }: IconProps) {
  const box = { width: size, height: size, x, y, viewBox: '0 0 24 24', 'aria-hidden': true };
  if (action.type === 'record') return <svg {...box}><circle cx="12" cy="12" r="7.5" fill={color ?? RECORD_COLOR} /></svg>;
  const own = action.icon ? SET_ICONS[action.icon] : undefined;
  const state = own ? undefined : stateIcon(action, status);
  const home = homeKind(action);
  // A full heart is a liked track.
  if (filled || own || (action.type === 'spotifyLike' && status === 'on')) {
    const { width, height, path } = own ?? (state ? FILLED_STATE[state] : home ? FILLED_HOME[home] : FILLED[action.type]);
    return <svg {...box} viewBox={`0 0 ${width} ${height}`}><path d={path} fill={color ?? 'currentColor'} /></svg>;
  }
  const Icon = state ? STATE_ICONS[state] : home ? HOME_ICONS[home] : ICONS[action.type];
  return <Icon x={x} y={y} size={size} color={color} strokeWidth={1.8} aria-hidden />;
}

export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 40 40" role="img" aria-label="MasterHUB X">
      <path d="M36 3h-9L4 37h9Z" fill="#6a48d8" />
      <path d="M4 3h9l23 34h-9Z" fill="#b39bff" />
    </svg>
  );
}

/** The signs of the programs, in their own colors. The others have a general picture. */
const BRAND_ICONS: Partial<Record<IntegrationId, [icon: IconDefinition, color: string]>> = {
  obs: [faObsStudio, '#e8e6ef'], spotify: [faSpotify, '#1ed760'], claude: [faClaude, '#d97757'], whatsapp: [faWhatsapp, '#25d366'],
};
export function IntegrationIcon({ id, size }: { id: IntegrationId; size: number }) {
  const brand = BRAND_ICONS[id];
  if (brand) {
    const [{ icon: [width, height, , , path] }, color] = brand;
    return <svg className="brand" width={size} height={size} viewBox={`0 0 ${width} ${height}`} fill={color} aria-hidden="true"><path d={String(path)} /></svg>;
  }
  const Icon = id === 'home' ? House : Webhook;
  return <Icon size={size} strokeWidth={1.7} />;
}
