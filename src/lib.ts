import { isTauri } from '@tauri-apps/api/core';
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { DialState } from './dialMenu';
import type { Readings } from './widgets';
import type { ObsState } from './obs';
import type { NativeRule } from './rules';
import type { Rgb } from './light';
import type { Action, ActionType, DeviceStatus, HardwareEventPayload, Macro, MacroStep, Profile, ScreenDevice } from './types';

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
  /** Keyed by id. */
  macros: Record<string, Macro>;
  /** Shows the volume window of Windows. */
  volumePopup: boolean;
}
export const setActionBindings = (setup: ActionSetup) => invoke<void>('set_action_bindings', { ...setup });
/** Performs the action now. Problems arrive through `subscribeActions`. */
export const tryAction = (action: Action) => invoke<void>('try_action', { action });
/** Watches for the events of the rules from now on. */
export const setRules = (rules: NativeRule[]) => invoke<void>('set_rules', { rules });
/** Performs the action of a rule now. The result comes through `subscribeRules`. */
export const tryRule = (id: string, action: Action, level?: number) => invoke<void>('try_rule', { id, action, level });
export async function subscribeRules(onStart: (id: string) => void, onProblem: (id: string, message: string) => void, onReadings: (readings: Readings) => void): Promise<UnlistenFn> {
  const stops = await Promise.all([
    listen<string>('rule-started', (event) => onStart(event.payload)),
    listen<{ id: string; message: string }>('rule-problem', ({ payload }) => onProblem(payload.id, payload.message)),
    listen<Readings>('rule-readings', (event) => onReadings(event.payload)),
  ]);
  return () => stops.forEach((stop) => stop());
}
export const stopMacro = (id: string) => invoke<void>('stop_macro', { id });
/** Left, top, right and bottom in pixels of the window. */
export type ClickArea = [number, number, number, number];
/** Records keys, and clicks in the given part of the window, until it is stopped, also with Ctrl + Shift + F9. The events arrive through `subscribeRecording`. */
export const startRecording = (area: ClickArea) => invoke<void>('start_recording', { area });
export const setRecordingArea = (area: ClickArea) => invoke<void>('set_recording_area', { area });
export const stopRecording = () => invoke<void>('stop_recording');
export const subscribeRecording = (onEvent: (event: unknown) => void, onEnd: (events: unknown) => void): Promise<UnlistenFn[]> => Promise.all([
  listen<unknown>('recording-event', (event) => onEvent(event.payload)),
  listen<unknown>('recording-ended', (event) => onEnd(event.payload)),
]);
/** What is wrong with each step, or null. Starts nothing. */
export const checkSteps = (steps: MacroStep[]) => invoke<(string | null)[]>('check_steps', { steps });
/** What is wrong with the action, or null. Starts nothing. */
export const checkAction = (action: Action) => invoke<string | null>('check_action', { action });
/** Shows the system file dialog. Null means that the user cancelled. */
export const pickPath = (kind: ActionType) => invoke<string | null>('pick_path', { kind });

/** Tells which readings the screens need, and whether something counts time. */
export const watchDisplays = (watched: { metrics: string[]; ticks: boolean }) => invoke<void>('watch_displays', { watched });
export const setAlarm = (on: boolean) => inDesktopApp() ? invoke<void>('set_alarm', { on }).catch(() => {}) : Promise.resolve();
/** Names of the installed fonts. */
export const listFonts = () => invoke<string[]>('list_fonts');
export async function subscribeDisplays(onTick: (readings: Readings | null) => void, onTimer: (control: string, action: Action, reset: boolean) => void): Promise<UnlistenFn> {
  const stops = await Promise.all([
    listen<Readings | null>('display-tick', (event) => onTick(event.payload)),
    listen<{ control: string | null; action: Action; reset: boolean }>('action-timer', ({ payload }) => { if (payload.control) onTimer(payload.control, payload.action, payload.reset); }),
  ]);
  return () => stops.forEach((stop) => stop());
}

/** Percent of the volume that each knob controls. Null when there is nothing to read, for example the program is closed. */
export type ControlLevels = Record<string, number | null>;
export async function subscribeLevels(onLevels: (levels: ControlLevels) => void): Promise<UnlistenFn> {
  const unlisten = await listen<ControlLevels>('control-levels', (event) => onLevels(event.payload));
  onLevels(await invoke<ControlLevels>('get_control_levels'));
  return unlisten;
}

export const setObsConnection = (enabled: boolean, host: string, port: number) => invoke<void>('set_obs_connection', { enabled, host, port });
export const hasObsPassword = () => invoke<boolean>('has_obs_password');
/** Null removes it. */
export const setObsPassword = (password: string | null) => invoke<void>('set_obs_password', { password });
export async function subscribeObs(onState: (state: ObsState) => void): Promise<UnlistenFn> {
  const unlisten = await listen<ObsState>('obs-state', (event) => onState(event.payload));
  onState(await invoke<ObsState>('get_obs_state'));
  return unlisten;
}

/** Fails when the port is taken. */
export const setApi = (enabled: boolean, port: number) => invoke<void>('set_api', { enabled, port });
export const setApiMacros = (macros: { id: string; name: string }[]) => invoke<void>('set_api_macros', { macros });
/** Only for copying. */
export const getApiToken = () => invoke<string>('get_api_token');
export const renewApiToken = () => invoke<void>('renew_api_token');

/** `start` is what the action for starting a program needs, `program` is the file name in lower case. */
export interface InstalledProgram { name: string; start: string; program: string | null }
/** Programs of the Start menu. `again` searches for them once more. */
export const listInstalledPrograms = (again: boolean) => invoke<InstalledProgram[]>('list_installed_programs', { again });
/** Width, height and RGBA pixels, or nothing. */
export const getProgramIcon = (source: string) => invoke<ArrayBuffer>('get_program_icon', { source });
/** Asks only the home page of the site. Empty when it has no icon. */
export const getSiteIcon = (address: string) => invoke<ArrayBuffer>('get_site_icon', { address });
export const listAudioPrograms = () => invoke<string[]>('list_audio_programs');
/** File names of the programs that have a window. */
export const listOpenPrograms = () => invoke<string[]>('list_open_programs');
export const watchPrograms = (on: boolean, titles: boolean) => invoke<void>('watch_programs', { on, titles });
/** `retitled` means that only the title of the window has changed. The title is empty unless it was asked for. */
export interface FrontProgram { program: string; title: string; retitled: boolean }
/** Tells each time another program is in front. */
export const subscribeProgram = (onProgram: (front: FrontProgram) => void): Promise<UnlistenFn> => listen<FrontProgram>('active-program', (event) => onProgram(event.payload));

export interface Startup {
  /** Started by Windows, without the window. */
  background: boolean;
  /** Null in a development build, which cannot start with Windows. */
  autostart: boolean | null;
}
export const getStartup = () => invoke<Startup>('get_startup');
export const setAutostart = (on: boolean) => invoke<boolean>('set_autostart', { on });
/** What closing the window does. */
export const setCloseMode = (mode: 'exit' | 'explain' | 'hide') => invoke<void>('set_close_mode', { mode });
/** Texts of the menu next to the clock and of the file dialogs. */
export interface NativeLabels { open: string; profile: string; quit: string; allFiles: string; programs: string; scripts: string; sounds: string; profiles: string }
export const setNativeLabels = (labels: NativeLabels) => invoke<void>('set_native_labels', { labels });
export const setTrayProfiles = (profiles: { id: string; name: string }[], active: string) => invoke<void>('set_tray_profiles', { profiles, active });
export const hideWindow = () => invoke<void>('hide_window');
export const subscribeCloseExplain = (onClose: () => void): Promise<UnlistenFn> => listen('close-explain', onClose);

/** Both show a system dialog. Null means that the user cancelled. `name` is the proposed name of the file. */
export const saveProfilesFile = (content: string, name = 'profile') => invoke<string | null>('save_profiles_file', { content, name });
export const openProfilesFile = () => invoke<string | null>('open_profiles_file');

export type BackupReason = 'daily' | 'manual' | 'import' | 'delete' | 'restore';
/** `time` is in milliseconds since 1970. */
export interface Backup { id: string; time: number; reason: BackupReason }
/** The newest first. */
export const listBackups = () => invoke<Backup[]>('list_backups');
/** Returns the new list. Nothing is added when the newest copy is the same. */
export const createBackup = (reason: BackupReason, content: string) => invoke<Backup[]>('create_backup', { reason, content });
export const readBackupFile = (id: string) => invoke<string>('read_backup', { id });

/** `screen` is `dial` or a key such as `button-1`, `pixels` are RGBA. */
export const setScreen = (screen: string, pixels: Uint8Array) => invoke<void>('set_screen', pixels, { headers: { screen } });
export interface ElementLight { element: number; effect: number; color: Rgb; color2: Rgb; reverse: boolean; brightness: number; speed: number }
export const setLight = (device: string, elements: ElementLight[]) => invoke<void>('set_light', { device, elements });
export const setScreenBrightness = (device: ScreenDevice, percent: number) => invoke<void>('set_screen_brightness', { device, percent });

/** An action whose next press does the second thing. */
export interface Switched { control: string; action: Action }

export const subscribeActions = (onSwitchProfile: (id: string) => void, onOpenPage: (target: string) => void, onDial: (state: DialState) => void, onMacros: (running: string[]) => void, onSwitched: (switched: Switched[]) => void, onError: (error: { control: string | null; message: string }) => void): Promise<UnlistenFn[]> => Promise.all([
  listen<string>('action-switch-profile', (event) => onSwitchProfile(event.payload)),
  listen<string>('action-open-page', (event) => onOpenPage(event.payload)),
  listen<DialState>('dial-menu', (event) => onDial(event.payload)),
  listen<string[]>('macros-running', (event) => onMacros(event.payload)),
  listen<Switched[]>('actions-switched', (event) => onSwitched(event.payload)),
  listen<{ control: string | null; message: string }>('action-error', (event) => onError(event.payload)),
]);

export const subscribeControls = (onEvent: (event: HardwareEventPayload) => void): Promise<UnlistenFn> => listen<HardwareEventPayload>('hardware-event', (event) => onEvent(event.payload));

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
