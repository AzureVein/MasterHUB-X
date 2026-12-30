import {
  BookOpen, FileVideo, FlipHorizontal2,
  Bot, Gamepad2, BotMessageSquare, ChartPie, CircleStop, MessageCircle, MessageCircleMore, MessageCircleReply, MessageSquareText, MessagesSquare,
  Blinds, Braces, CirclePlay, DoorOpen, Fan, Gauge, Heart, House, ListMinus, ListPlus, Power, SlidersHorizontal, Sparkles, Thermometer, User, VolumeOff,
  AlarmClock, Blend, AppWindow, ArrowLeftRight, AudioLines, Camera, CirclePause, Eye, EyeOff, Radio, SlidersVertical, Video, VolumeX, ChevronsDown, ChevronsUp, Clapperboard, ClipboardPaste, Copy, CornerLeftUp, Film, Folder, GalleryHorizontalEnd, Globe, HardDrive, History, Keyboard, Layers, ListMusic, ListOrdered, Mic, MicOff, Monitor, Mouse, Music, PanelsTopLeft, Play,
  Redo2, TextCursorInput, Scissors, Send, SkipBack, SkipForward, Square, SquareTerminal, Speaker, Rewind, Save, Cable, Lightbulb, SunDim, Lock, Moon, Sun, Timer, Undo2, Volume2, Webhook, ZoomIn, ZoomOut, type LucideIcon,
  Disc3, SquareStack, ListRestart, Repeat, Shuffle, ListEnd, MonitorSpeaker, FastForward, ListVideo, AppWindowMac, ClipboardList, ClipboardPen, Columns2, CalendarClock, CloudSun, Hourglass, Crop, LayoutDashboard, LayoutGrid, RefreshCw, ScanEye, Activity, BellOff, MonitorCog, SquareCode, Workflow,
  MonitorPlay, GalleryHorizontal, MoonStar, MapPin, WandSparkles, LibraryBig, CircleUser, ImageDown, SquareSplitHorizontal, Bookmark, Command, CaseSensitive, Projector,
  Aperture, CircleDot, Eraser, Flag, Megaphone, MessageSquarePlus, PenLine, ShieldCheck, Users, Webcam,
} from 'lucide-react';
import type { IconDefinition } from '@fortawesome/free-solid-svg-icons';
import { faClaude } from '@fortawesome/free-brands-svg-icons/faClaude';
import { faMeta } from '@fortawesome/free-brands-svg-icons/faMeta';
import { faOpenai } from '@fortawesome/free-brands-svg-icons/faOpenai';
import { faObsStudio } from '@fortawesome/free-brands-svg-icons/faObsStudio';
import { faSpotify } from '@fortawesome/free-brands-svg-icons/faSpotify';
import { faTwitch } from '@fortawesome/free-brands-svg-icons/faTwitch';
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
  desktop: GalleryHorizontalEnd, screenshot: Camera, lock: Lock, sleep: Moon, shutdown: Power, placeWindow: Columns2, windowSet: LayoutDashboard, windows: LayoutGrid, windowView: AppWindowMac, peekWindow: ScanEye, screenPart: Crop, clips: ClipboardList, crank: RefreshCw, tabs: SquareStack, tabTurn: SquareStack, screen: Monitor, timer: AlarmClock, stopwatch: Timer, pomodoro: Hourglass, weather: CloudSun, calendar: CalendarClock, webValue: Gauge, scriptValue: SquareCode, gauges: Activity,
  volume: Volume2, appVolume: AudioLines, otherVolume: Blend, microphone: Mic, brightness: Sun, monitorVolume: MonitorSpeaker, nextTurn: ListRestart, otherSide: FlipHorizontal2, nightMode: MoonStar, keepPlace: MapPin, clipSave: FileVideo, pageTurn: BookOpen, turnInput: MonitorCog, scroll: Mouse, zoom: ZoomIn, timeline: Film,
  haSwitch: Power, haRun: Sparkles, haShow: Gauge, haService: Braces, haLevel: SlidersHorizontal, spotifyLike: Heart, spotifyAdd: ListPlus, spotifyRemove: ListMinus, spotifyPlay: CirclePlay, spotifyPick: ListVideo, spotifyBrowse: ListVideo, claudeSession: Bot, claudeAnswer: MessageCircleReply, claudeBrowse: Bot, claudePrompt: BotMessageSquare, claudePick: MessagesSquare, claudeStop: CircleStop, claudeNew: SquareTerminal, claudeLimit: ChartPie, assistant: MessagesSquare, assistantPick: MessagesSquare, whatsappUnread: MessageCircleMore, whatsappChat: MessageSquareText, whatsappKeys: MessageCircle, spotifyQueue: ListEnd, spotifyDevice: MonitorSpeaker, spotifyVolume: Volume2, seek: FastForward,
  camera: Webcam, cameraSet: Aperture, twitchViewers: Users, twitchChat: MessageSquarePlus, twitchClear: Eraser, twitchMode: ShieldCheck, twitchAd: Megaphone, twitchMarker: Flag, twitchClip: Scissors, twitchTitle: PenLine,
  streamlabsRecord: CircleDot, streamlabsStream: Radio, streamlabsReplay: Rewind, streamlabsReplaySave: Save, streamlabsStudio: Columns2, streamlabsTransition: Blend, streamlabsScene: Clapperboard, streamlabsSource: Eye, streamlabsMute: VolumeX, streamlabsVolume: SlidersVertical,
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
  if (status === 'off' && (type === 'sourceVisibility' || type === 'streamlabsSource')) return 'hidden';
  return status === 'off' && (type === 'obsMute' || type === 'streamlabsMute') ? 'volume' : undefined;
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
  obs: [faObsStudio, '#e8e6ef'], spotify: [faSpotify, '#1ed760'], claude: [faClaude, '#d97757'], whatsapp: [faWhatsapp, '#25d366'], twitch: [faTwitch, '#a970ff'],
};
export const drawn = ({ icon: [width, height, , , path] }: IconDefinition, color: string, size: number) => <svg className="brand" width={size} height={size} viewBox={`0 0 ${width} ${height}`} fill={color} aria-hidden="true"><path d={String(path)} /></svg>;
/** The signs of the AI programs, and of Muse for its avatar. The one of Gemini is a star with four arms. */
export function AiIcon({ id, size }: { id: 'claude' | 'codex' | 'gemini' | 'muse'; size: number }) {
  if (id === 'gemini') return <svg className="brand" width={size} height={size} viewBox="0 0 24 24" fill="#7aa2ff" aria-hidden="true"><path d="M12 0C12.6 6.6 17.4 11.4 24 12 17.4 12.6 12.6 17.4 12 24 11.4 17.4 6.6 12.6 0 12 6.6 11.4 11.4 6.6 12 0Z" /></svg>;
  return id === 'claude' ? drawn(faClaude, '#d97757', size) : id === 'codex' ? drawn(faOpenai, '#e8e6ef', size) : drawn(faMeta, '#4a93ff', size);
}
/** The sign of Google Drive has a color for each of its parts. */
export function GoogleDriveIcon({ size }: { size: number }) {
  return (
    <svg className="brand" width={size} height={size} viewBox="0 -4.65 87.3 87.3" aria-hidden="true">
      <path fill="#0066da" d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3L27.5 53H0c0 1.55.4 3.1 1.2 4.5Z" />
      <path fill="#00ac47" d="M43.65 25 29.9 1.2c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44A9.06 9.06 0 0 0 0 53h27.5Z" />
      <path fill="#ea4335" d="M73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75L86.1 57.5c.8-1.4 1.2-2.95 1.2-4.5H59.8l5.85 11.5Z" />
      <path fill="#00832d" d="M43.65 25 57.4 1.2C56.05.4 54.5 0 52.9 0H34.4c-1.6 0-3.15.45-4.5 1.2Z" />
      <path fill="#2684fc" d="M59.8 53H27.5L13.75 76.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2Z" />
      <path fill="#ffba00" d="m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3L43.65 25 59.8 53h27.45c0-1.55-.4-3.1-1.2-4.5Z" />
    </svg>
  );
}
/** From Simple Icons (CC0). */
const STREAMLABS = 'M8.6878 1.3459a1.365 1.365 0 0 0-.2734.0058c-.528.066-1.0133.1616-1.4843.3086A10.0568 10.0568 0 0 0 .3208 8.2697c-.147.471-.2445.9583-.3105 1.4863-.091.734.431 1.4041 1.166 1.4961.734.091 1.404-.43 1.496-1.164.05-.406.119-.7316.209-1.0196A7.3736 7.3736 0 0 1 7.727 4.221c.288-.09.6145-.157 1.0195-.207.735-.092 1.255-.7631 1.164-1.4981a1.3394 1.3394 0 0 0-1.2226-1.17Zm4.0488 5.2226c-2.629 0-3.9432.0007-4.9472.5117A4.684 4.684 0 0 0 5.7406 9.131c-.512 1.004-.5117 2.3183-.5117 4.9473v4.289c0 1.502-.001 2.2542.291 2.8282.257.505.6679.9149 1.1719 1.1719.574.292 1.326.291 2.828.291h6.9706c2.628 0 3.9442.0012 4.9472-.5098a4.6883 4.6883 0 0 0 2.0507-2.0508c.512-1.004.5117-2.3182.5117-4.9472v-1.0723c0-2.629.0003-3.9433-.5117-4.9473a4.6883 4.6883 0 0 0-2.0507-2.0508c-1.003-.511-2.3193-.5117-4.9472-.5117zm.537 6.7051c.741 0 1.3399.5998 1.3399 1.3398v2.6836c0 .74-.5988 1.3399-1.3398 1.3399-.74 0-1.3418-.5999-1.3418-1.3399v-2.6836c0-.74.6018-1.3398 1.3418-1.3398zm5.3632 0c.74 0 1.3399.5998 1.3399 1.3398v2.6836c0 .74-.5999 1.3399-1.3399 1.3399-.741 0-1.3398-.5999-1.3398-1.3399v-2.6836c0-.74.5989-1.3398 1.3398-1.3398z';
export function IntegrationIcon({ id, size }: { id: IntegrationId; size: number }) {
  if (id === 'codex' || id === 'gemini') return <AiIcon id={id} size={size} />;
  if (id === 'streamlabs') return <svg className="brand" width={size} height={size} viewBox="0 0 24 24" fill="#80f5d2" aria-hidden="true"><path d={STREAMLABS} /></svg>;
  const brand = BRAND_ICONS[id];
  if (brand) return drawn(...brand, size);
  const Icon = id === 'home' ? House : Webhook;
  return <Icon size={size} strokeWidth={1.7} />;
}
