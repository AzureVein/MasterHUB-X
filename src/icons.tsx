import {
  DoorOpen, VolumeOff,
  AlarmClock, Blend, AppWindow, ArrowLeftRight, AudioLines, Camera, CirclePause, Eye, EyeOff, Radio, SlidersVertical, Video, VolumeX, ChevronsDown, ChevronsUp, Clapperboard, ClipboardPaste, Copy, CornerLeftUp, Film, Folder, GalleryHorizontalEnd, Globe, HardDrive, History, Keyboard, Layers, ListMusic, ListOrdered, Mic, MicOff, Monitor, Mouse, Music, PanelsTopLeft, Play,
  Redo2, TextCursorInput, Scissors, Send, SkipBack, SkipForward, Square, SquareTerminal, Speaker, Rewind, Save, Cable, Lightbulb, SunDim, Lock, Moon, Sun, Timer, Undo2, Volume2, Webhook, ZoomIn, ZoomOut, type LucideIcon,
} from 'lucide-react';
import { FILLED, FILLED_STATE } from './filledIcons';
import type { IntegrationId } from './integrations';
import { PARENT_PAGE } from './keyPages';
import { RECORD_COLOR, TALK_WHILE_HELD } from './model';
import { SET_ICONS } from './setIcons';
import { DEVICE_KINDS, deviceParts } from './soundDevice';
import type { ObsStatus } from './obs';
import type { Action, ActionType } from './types';

const ICONS: Record<Exclude<ActionType, 'record'>, LucideIcon> = {
  app: AppWindow, keys: Keyboard, text: TextCursorInput, macro: ListOrdered, folder: HardDrive, keyFolder: Folder, web: Globe, http: Send, script: SquareTerminal,
  play: Play, stop: Square, previous: SkipBack, next: SkipForward, sound: Music, mute: MicOff, muteProgram: VolumeOff, soundDevice: Speaker, recordPause: CirclePause, stream: Radio, virtualCamera: Video, replayBuffer: Rewind, replaySave: Save, monitorInput: Cable, moduleLight: Lightbulb, away: DoorOpen, moduleBrightness: SunDim, scene: Clapperboard, sourceVisibility: Eye, obsMute: VolumeX, obsVolume: SlidersVertical, profile: Layers, page: PanelsTopLeft,
  undo: Undo2, redo: Redo2, copy: Copy, cut: Scissors, paste: ClipboardPaste, zoomIn: ZoomIn, zoomOut: ZoomOut, scrollUp: ChevronsUp, scrollDown: ChevronsDown,
  desktop: GalleryHorizontalEnd, screenshot: Camera, lock: Lock, sleep: Moon, screen: Monitor, timer: AlarmClock, stopwatch: Timer,
  volume: Volume2, appVolume: AudioLines, otherVolume: Blend, microphone: Mic, brightness: Sun, scroll: Mouse, zoom: ZoomIn, timeline: Film,
  turnTrack: ListMusic, turnUndo: History, turnDesktop: GalleryHorizontalEnd, turnKeys: ArrowLeftRight,
};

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
  if (filled || own) {
    const { width, height, path } = own ?? (state ? FILLED_STATE[state] : FILLED[action.type]);
    return <svg {...box} viewBox={`0 0 ${width} ${height}`}><path d={path} fill={color ?? 'currentColor'} /></svg>;
  }
  const Icon = state ? STATE_ICONS[state] : ICONS[action.type];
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

const INTEGRATION_ICONS: Record<IntegrationId, LucideIcon> = { obs: Clapperboard, api: Webhook };
export function IntegrationIcon({ id, size }: { id: IntegrationId; size: number }) {
  const Icon = INTEGRATION_ICONS[id];
  return <Icon size={size} strokeWidth={1.7} />;
}
