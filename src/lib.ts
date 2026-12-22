import { isTauri } from '@tauri-apps/api/core';
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { DialState } from './dialMenu';
import type { Rgb } from './light';
import type { Action, ActionType, DeviceStatus, HardwareEventPayload, Profile, ScreenDevice } from './types';

export const inDesktopApp = () => isTauri();

export async function connectHardware(): Promise<DeviceStatus[]> {
  return invoke<DeviceStatus[]>('start_hardware_monitor');
}

export async function disconnectHardware(): Promise<void> {
  await invoke('stop_hardware_monitor');
}

export async function getHardwareStatus(): Promise<DeviceStatus[]> {
  return invoke<DeviceStatus[]>('get_hardware_status');
}

export interface ActionSetup {
  bindings: Profile['bindings'];
  dialMenu: Action[];
  timing: { holdMs: number; doubleMs: number };
}
export const setActionBindings = (setup: ActionSetup) => invoke<void>('set_action_bindings', { ...setup });
/** Performs the action now. Problems arrive through `subscribeActions`. */
export const tryAction = (action: Action) => invoke<void>('try_action', { action });
/** What is wrong with the action, or null. Starts nothing. */
export const checkAction = (action: Action) => invoke<string | null>('check_action', { action });
/** Shows the system file dialog. Null means that the user cancelled. */
export const pickPath = (kind: ActionType) => invoke<string | null>('pick_path', { kind });

/** Percent of the volume that each knob controls. Null when there is nothing to read, for example the program is closed. */
export type ControlLevels = Record<string, number | null>;
export async function subscribeLevels(onLevels: (levels: ControlLevels) => void): Promise<UnlistenFn> {
  const unlisten = await listen<ControlLevels>('control-levels', (event) => onLevels(event.payload));
  onLevels(await invoke<ControlLevels>('get_control_levels'));
  return unlisten;
}

export const listAudioPrograms = () => invoke<string[]>('list_audio_programs');

/** `screen` is `dial` or a key such as `button-1`, `pixels` are RGBA. */
export const setScreen = (screen: string, pixels: Uint8Array) => invoke<void>('set_screen', pixels, { headers: { screen } });
export interface ElementLight { element: number; effect: number; color: Rgb; color2: Rgb; reverse: boolean; brightness: number; speed: number }
export const setLight = (device: string, elements: ElementLight[]) => invoke<void>('set_light', { device, elements });
export const setScreenBrightness = (device: ScreenDevice, percent: number) => invoke<void>('set_screen_brightness', { device, percent });

export const subscribeActions = (onSwitchProfile: (id: string) => void, onOpenPage: (target: string) => void, onDial: (state: DialState) => void, onError: (error: { control: string | null; message: string }) => void): Promise<UnlistenFn[]> => Promise.all([
  listen<string>('action-switch-profile', (event) => onSwitchProfile(event.payload)),
  listen<string>('action-open-page', (event) => onOpenPage(event.payload)),
  listen<DialState>('dial-menu', (event) => onDial(event.payload)),
  listen<{ control: string | null; message: string }>('action-error', (event) => onError(event.payload)),
]);

export async function subscribeHardware(
  onEvent: (event: HardwareEventPayload) => void,
  onStatus: (devices: DeviceStatus[]) => void,
  onError: (message: string) => void,
  onTransportExit?: () => void,
): Promise<UnlistenFn[]> {
  const [unlistenEvent, unlistenStatus, unlistenError, unlistenExit] = await Promise.all([
    listen<HardwareEventPayload>('hardware-event', (event) => onEvent(event.payload)),
    listen<DeviceStatus[]>('hardware-status', (event) => onStatus(event.payload)),
    listen<string>('hardware-error', (event) => onError(event.payload)),
    listen('hardware-transport-exited', () => onTransportExit?.()),
  ]);
  return [unlistenEvent, unlistenStatus, unlistenError, unlistenExit];
}
