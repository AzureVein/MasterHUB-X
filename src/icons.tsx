import {
  AlarmClock, AppWindow, AudioLines, Clapperboard, Clock, CornerLeftUp, Film, Folder, Gauge, Globe, HardDrive, Keyboard, Layers, ListOrdered, Mic, MicOff, Mouse, PanelsTopLeft, Play,
  SkipForward, SquareTerminal, Sun, Timer, Undo2, Volume2, ZoomIn, type LucideIcon,
} from 'lucide-react';
import { PARENT_PAGE } from './keyPages';
import { RECORD_COLOR } from './model';
import type { Action, ActionType } from './types';

const ICONS: Record<Exclude<ActionType, 'record'>, LucideIcon> = {
  app: AppWindow, keys: Keyboard, macro: ListOrdered, folder: HardDrive, keyFolder: Folder, web: Globe, script: SquareTerminal,
  play: Play, next: SkipForward, mute: MicOff, scene: Clapperboard, profile: Layers, page: PanelsTopLeft,
  gauge: Gauge, clock: Clock, timer: AlarmClock, stopwatch: Timer,
  volume: Volume2, appVolume: AudioLines, microphone: Mic, brightness: Sun, scroll: Mouse, zoom: ZoomIn, timeline: Film,
};

interface IconProps {
  action: Action;
  size?: number;
  color?: string;
  /** Position inside another SVG. */
  x?: number;
  y?: number;
}

export function ActionIcon({ action, size = 20, color, x, y }: IconProps) {
  const box = { width: size, height: size, x, y, viewBox: '0 0 24 24', 'aria-hidden': true };
  if (action.type === 'record') return <svg {...box}><circle cx="12" cy="12" r="7.5" fill={color ?? RECORD_COLOR} /></svg>;
  const Icon = action.type === 'page' && action.param === PARENT_PAGE ? CornerLeftUp
    : action.type === 'keys' && /^ctrl\s*\+\s*z$/i.test(action.param?.trim() ?? '') ? Undo2 : ICONS[action.type];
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
