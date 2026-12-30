import { isTauri } from '@tauri-apps/api/core';
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { SceneLook } from './scenes';
import type { DataBridge } from './dataFiles';
import type { SheetKind } from './sheet';
import type { ClipState } from './clipSave';
import type { FrontPlace } from './keepPlace';
import type { BrowserTab, Clip, OpenWindow } from './windows';
import type { DialState } from './dialMenu';
import type { Readings } from './widgets';
import type { HomeEntity, HomeState } from './home';
import type { ObsState } from './obs';
import type { CameraLevel, CameraValue } from './camera';
import type { StreamlabsState } from './streamlabs';
import type { TwitchState, TwitchWanted } from './twitch';
import type { Adjusting, OtherSetup, Provider } from './assistants';
import type { ClaudeSetup, ClaudeState } from './claude';
import type { Playlist, SpotifyDevice, SpotifyState, SpotifyWanted } from './spotify';
import type { LevelChange } from './moduleLights';
import type { SoundDevices } from './soundDevice';
import type { NativeRule } from './rules';
import type { Rgb } from './light';
import type { Action, ActionType, DeviceStatus, HardwareEventPayload, Macro, MacroStep, Profile } from './types';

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
  /** Lists of functions by the dials that have them. */
  dialMenus: Record<string, Action[]>;
  /** How many modules with knobs there are, the free ones too. */
  knobModules: number;
  timing: { holdMs: number; doubleMs: number };
  /** Keyed by id. */
  macros: Record<string, Macro>;
  /** Shows the volume window of Windows. */
  volumePopup: boolean;
  /** A knob without turning takes the program that plays. */
  freeKnobs: boolean;
  /** A held key lends its value to the dial. */
  lending: boolean;
}
export const setActionBindings = (setup: ActionSetup) => invoke<void>('set_action_bindings', { ...setup });
/** Performs the action now, with steps as a turned dial does. Problems arrive through `subscribeActions`. */
export const tryAction = (action: Action, steps?: number) => invoke<void>('try_action', { action, steps });
/** From now on the movements of the dial come through `subscribeMoments`, or start its own actions again. */
export const setDialGuest = (dial: string, here: boolean) => invoke<void>('set_dial_guest', { dial, here });
/** Programs on the free knobs, and the action whose value the dial changes for a held key. */
export async function subscribeHelp(onCaught: (caught: Record<string, string>) => void, onLent: (action: Action | null) => void): Promise<UnlistenFn> {
  const stops = await Promise.all([listen<Record<string, string>>('knobs-caught', (event) => onCaught(event.payload)), listen<Action | null>('dial-lends', (event) => onLent(event.payload))]);
  return () => stops.forEach((stop) => stop());
}
export type GuestInput = { type: 'down' } | { type: 'up' } | { type: 'turn'; steps: number };
/** `onScreenshot` gets false when something else has been copied. */
export async function subscribeMoments(onScreenshot: (isNew: boolean) => void, onDownload: (file: { path: string; name: string; document: boolean }) => void, onInput: (input: GuestInput) => void): Promise<UnlistenFn> {
  const stops = await Promise.all([
    listen<boolean>('screenshot', (event) => onScreenshot(event.payload)),
    listen<{ path: string; name: string; document: boolean }>('download', (event) => onDownload(event.payload)),
    listen<[string, GuestInput]>('dial-guest', (event) => onInput(event.payload[1])),
  ]);
  return () => stops.forEach((stop) => stop());
}
/** The last screenshot as a BMP file. */
export const takeScreenshot = () => invoke<ArrayBuffer>('take_screenshot');
export const openDownload = (path: string) => invoke<void>('open_download', { path });
/** Percent, or null when the program is closed. */
export const readProgramLevel = (program: string) => invoke<number | null>('read_program_level', { program });
export interface AppVersion { version: string; /** In Markdown. */ notes: string }
/** False in a build without the key that checks installers. */
export const canUpdate = () => invoke<boolean>('can_update');
export const checkUpdate = () => invoke<AppVersion | null>('check_update');
export const previousVersion = () => invoke<AppVersion | null>('previous_version');
export const installVersion = (version: string, older: boolean) => invoke<void>('install_version', { version, older });
export const windowsVersion = () => invoke<string>('windows_version');
/** The windows are hidden, because somebody has come in. */
export const isAway = () => invoke<boolean>('is_away');
export const subscribeAway = (onChange: (state: { on: boolean; microphoneMuted: boolean }) => void): Promise<UnlistenFn> => listen<{ on: boolean; microphoneMuted: boolean }>('away', (event) => onChange(event.payload));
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
/** Files in the common folder, with marks that change together with them. */
/** The services whose applications copy a folder of this computer, and where it is. */
/** The same as `Service` in crates/cloud-client. */
export type CloudService = 'oneDrive' | 'googleDrive' | 'dropbox';
export interface Cloud { service: CloudService; /** This version can sign in there. */ ready: boolean; signedIn: boolean }
export const listClouds = () => invoke<Cloud[]>('list_clouds');
/** Answers after the user has agreed in the browser. */
export const signInCloud = (service: CloudService) => invoke<void>('sign_in_cloud', { service });
export const stopCloudSignIn = () => invoke<void>('stop_cloud_sign_in');
export const signOutCloud = (service: CloudService) => invoke<void>('sign_out_cloud', { service });
export const listShared = (service: CloudService) => invoke<Record<string, string>>('list_shared', { service });
export const readShared = (service: CloudService, name: string) => invoke<string>('read_shared', { service, name });
export const changeShared = (service: CloudService, files: Record<string, string>, removed: string[]) => invoke<void>('change_shared', { service, files, removed });
/** A file from the gallery in the repository. */
export const readGallery = (name: string) => invoke<string>('read_gallery', { name });
/** Shows the system file dialog. Null means that the user cancelled. */
export const pickPath = (kind: ActionType) => invoke<string | null>('pick_path', { kind });

/** Tells which readings the screens need, and whether something counts time. */
/** The text at an address, read by the application and not by this window. */
export const readFeed = (address: string) => invoke<string>('read_feed', { address });
/** What a command writes. Only for commands that the user has accepted here. */
export const readCommand = (command: string) => invoke<string>('read_command', { command });
/** Programs choose the profile: on, off, or the other way round. */
export const subscribeAutoProfiles = (onChange: (on: boolean | null) => void): Promise<UnlistenFn> => listen<boolean | null>('action-auto-profiles', (event) => onChange(event.payload));
export const subscribeNightMode = (onChange: (on: boolean | null) => void): Promise<UnlistenFn> => listen<boolean | null>('action-night-mode', (event) => onChange(event.payload));
export const subscribeOtherSide = (onTurn: (control: string) => void): Promise<UnlistenFn> => listen<string>('action-other-side', (event) => onTurn(event.payload));
/** Where the user was when an empty key was held. */
export const subscribeKeepPlace = (onKeep: (control: string, place: FrontPlace) => void): Promise<UnlistenFn> => listen<[string | null, FrontPlace]>('action-keep-place', ({ payload: [control, place] }) => { if (control) onKeep(control, place); });
export const subscribeClipSaves = (onChange: (control: string, state: ClipState) => void): Promise<UnlistenFn> => listen<[string | null, ClipState]>('action-clip', ({ payload: [control, state] }) => { if (control) onChange(control, state); });
export const subscribeNextTurn = (onNext: (control: string) => void): Promise<UnlistenFn> => listen<string>('action-next-turn', (event) => onNext(event.payload));
/** The modules only answer the test, and their actions wait. */
export const setFaderThreshold = (percent: number) => invoke<void>('set_fader_threshold', { percent });
export const setModuleTest = (on: boolean) => invoke<void>('set_module_test', { on });
export const subscribeFeeds = (onPress: (action: Action) => void): Promise<UnlistenFn> => listen<Action>('action-feed', (event) => onPress(event.payload));
/** Commands of the programs that run now, out of the watched ones. */
export const subscribePrograms = (onChange: (commands: string[]) => void): Promise<UnlistenFn> => listen<string[]>('programs-running', (event) => onChange(event.payload));
export const watchDisplays = (watched: { metrics: string[]; ticks: boolean; slow: boolean; programs: string[] }) => invoke<void>('watch_displays', { watched });
/** `time` has the seconds from the start and of the whole song. `cover` changes together with the picture, zero means that there is none. */
/** What is needed now. Nothing else is read. */
export interface Watched { song: boolean; devices: boolean; microphone: boolean; call: boolean; screenshots: boolean; downloads: boolean; whatsapp: boolean; blank: { minutes: number; locked: boolean; saver: number; busy: boolean; hold: boolean; call: boolean; wakes: boolean }; /** When moving pictures stand still. */ rest: { fullScreen: boolean; battery: boolean } }
/** `call` is the file name of the program. */
export interface Computer { microphoneMuted: boolean; call: string | null; callName: string | null; dark: boolean; saver: boolean; /** Unread chats of WhatsApp. */ unread: number | null }
export interface SongState { title: string; artist: string; playing: boolean; time: [number, number] | null; cover: number; /** Null when the player cannot do it. */ shuffle: boolean | null; repeat: 'off' | 'track' | 'list' | null; /** Played by Spotify itself. */ spotify: boolean; source?: 'music' | 'browser' | 'other'; /** What kind of page plays, when it is known. */ site?: 'music' | 'youtube' | 'twitch' | 'social' | null; /** Id of the player. */ player?: string }
export const watchSurroundings = (watched: Watched) => invoke<void>('watch_surroundings', { watched });
export async function subscribeSurroundings(onSong: (song: SongState | null) => void, onDevices: (devices: SoundDevices) => void, onComputer: (computer: Computer) => void): Promise<UnlistenFn> {
  const stops = await Promise.all([listen<SongState | null>('song', (event) => onSong(event.payload)), listen<SoundDevices>('sound-devices', (event) => onDevices(event.payload)), listen<Computer>('computer', (event) => onComputer(event.payload))]);
  return () => stops.forEach((stop) => stop());
}
/** The picture of the song in the format of the player. */
export const getSongCover = () => invoke<ArrayBuffer>('get_song_cover');
export const isWhatsAppInstalled = () => invoke<boolean>('is_whatsapp_installed');
export const readMonitorInput = (monitor: number) => invoke<number>('read_monitor_input', { monitor });
export const listSoundDevices = () => invoke<SoundDevices>('list_sound_devices');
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

export const setHomeConnection = (enabled: boolean, address: string) => invoke<void>('set_home_connection', { enabled, address });
export const hasHomeToken = () => invoke<boolean>('has_home_token');
/** Null removes it. */
export const setHomeToken = (token: string | null) => invoke<void>('set_home_token', { token });
/** Only these devices report their state. */
export const followHome = (entities: string[]) => invoke<void>('follow_home', { entities });
/** What is known now. A newer list comes to the subscribers. */
export const getHomeEntities = () => invoke<HomeEntity[]>('get_home_entities');
export async function subscribeHome(onState: (state: Omit<HomeState, 'entities'>) => void, onEntities: (entities: HomeEntity[]) => void): Promise<UnlistenFn> {
  const stops = await Promise.all([listen<Omit<HomeState, 'entities'>>('home-state', (event) => onState(event.payload)), listen<HomeEntity[]>('home-entities', (event) => onEntities(event.payload))]);
  onState(await invoke('get_home_state'));
  onEntities(await getHomeEntities());
  return () => stops.forEach((stop) => stop());
}

/** Names, without turning any camera on. */
export const listCameras = () => invoke<string[]>('list_cameras');
export const cameraValues = (camera: string) => invoke<CameraValue[]>('camera_values', { camera });
/** A turned control, and what the camera sees meanwhile. Null when the picture is over. */
export async function subscribeCamera(onLevel: (level: CameraLevel) => void, onPicture: (picture: string | null) => void): Promise<UnlistenFn> {
  const stops = await Promise.all([listen<CameraLevel>('camera-level', (event) => onLevel(event.payload)), listen<string | null>('camera-picture', (event) => onPicture(event.payload))]);
  return () => stops.forEach((stop) => stop());
}

export const setTwitchClient = (clientId: string) => invoke<void>('set_twitch_client', { clientId });
/** Opens the browser and answers when the user has agreed there. */
export const signInTwitch = () => invoke<void>('sign_in_twitch');
export const stopTwitchSignIn = () => invoke<void>('stop_twitch_sign_in');
export const signOutTwitch = () => invoke<void>('sign_out_twitch');
export const watchTwitch = (wanted: TwitchWanted) => invoke<void>('watch_twitch', { wanted });
export const twitchCategories = (text: string) => invoke<string[]>('twitch_categories', { text });
/** What the page of Twitch shows or asks for. */
export const subscribeTwitchCode = (onCode: (code: string) => void) => listen<{ code: string }>('twitch-code', (event) => onCode(event.payload.code));
export async function subscribeTwitch(onState: (state: TwitchState) => void): Promise<UnlistenFn> {
  const unlisten = await listen<TwitchState>('twitch-state', (event) => onState(event.payload));
  onState(await invoke<TwitchState>('get_twitch_state'));
  return unlisten;
}

export const setStreamlabsConnection = (enabled: boolean) => invoke<void>('set_streamlabs_connection', { enabled });
export const hasStreamlabsToken = () => invoke<boolean>('has_streamlabs_token');
export const setStreamlabsToken = (token: string | null) => invoke<void>('set_streamlabs_token', { token });
export async function subscribeStreamlabs(onState: (state: StreamlabsState) => void): Promise<UnlistenFn> {
  const unlisten = await listen<StreamlabsState>('streamlabs-state', (event) => onState(event.payload));
  onState(await invoke<StreamlabsState>('get_streamlabs_state'));
  return unlisten;
}

export const setSpotifyClient = (clientId: string) => invoke<void>('set_spotify_client', { clientId });
export const spotifyRedirect = () => invoke<string>('spotify_redirect');
/** Opens the browser and answers when the user has finished there. */
export const signInSpotify = () => invoke<void>('sign_in_spotify');
export const stopSpotifySignIn = () => invoke<void>('stop_spotify_sign_in');
export const signOutSpotify = () => invoke<void>('sign_out_spotify');
/** Whether a screen shows the like of the playing track. */
export const watchSpotify = (wanted: SpotifyWanted) => invoke<void>('watch_spotify', { wanted });
/** The settings of Claude Code belong to the user, so they are read anew and changed only on demand. */
export const getClaudeSetup = () => invoke<ClaudeSetup>('get_claude_setup');
export const setClaudeHooks = (on: boolean, answers: boolean) => invoke<void>('set_claude_hooks', { on, answers });
/** The status line of Claude Code is the only place where it tells the limits. */
export const setClaudeLimits = (on: boolean) => invoke<void>('set_claude_limits', { on });
export const setClaudeTools = (on: boolean) => invoke<void>('set_claude_tools', { on });
/** `ready` says that a question can be answered on the modules now. */
export const setClaude = (ready: boolean, tools: boolean, commands: boolean) => invoke<void>('set_claude', { ready, tools, commands });
/** The dial has shown the whole command. */
export const claudeQuestionRead = (id: number) => invoke<void>('claude_question_read', { id });
/** False when it came too soon after the question to be meant for it. Null leaves the question to the window of Claude. */
export const answerClaude = (id: number, index: number | null) => invoke<boolean>('answer_claude', { id, index });
export const showClaudeSession = (id: string) => invoke<void>('show_claude_session', { id });
export const isClaudeSessionSeen = (id: string) => invoke<boolean>('is_claude_session_seen', { id });
export async function subscribeClaude(onState: (state: ClaudeState) => void): Promise<UnlistenFn> {
  const unlisten = await listen<ClaudeState>('claude-state', (event) => onState(event.payload));
  onState(await invoke<ClaudeState>('get_claude_state'));
  return unlisten;
}
export interface ClaudeCall { id: number; tool: string; arguments: unknown; /** From the panel of this window. */ assistant: boolean }
export const subscribeClaudeCalls = (onCall: (call: ClaudeCall) => void) => listen<ClaudeCall>('claude-call', (event) => onCall(event.payload));
export const claudeResult = (id: number, text: string, failed: boolean) => invoke<void>('claude_result', { id, text, failed });
export type TalkEvent = { type: 'delta' | 'text'; text: string } | { type: 'tool'; name: string } | { type: 'failed'; text: string; signIn: boolean } | { type: 'end' };
export const subscribeTalk = (onEvent: (event: TalkEvent) => void) => listen<TalkEvent>('claude-talk', (event) => onEvent(event.payload));
export const sayToClaude = (text: string, language: string, provider: Provider) => invoke<void>('say_to_claude', { text, language, provider });
export const getOtherSetups = () => invoke<OtherSetup[]>('get_other_setups');
export const setOtherHooks = (provider: Provider, on: boolean, answers: boolean) => invoke<void>('set_other_hooks', { provider, on, answers });
/** Opens the window of the program for signing in, or signs out. */
export const signInOther = (provider: Provider, out: boolean) => invoke<void>('sign_in_other', { provider, out });
/** The window for signing in was closed. */
export const subscribeOtherAccount = (onClosed: (provider: Provider) => void) => listen<Provider>('other-account', (event) => onClosed(event.payload));
export const watchLimits = (on: boolean) => invoke<void>('watch_limits', { on });
export const openAiApplication = (provider: Provider) => invoke<void>('open_ai_application', { provider });
/** A press opens the assistant, a turn chooses another one. */
export const subscribeAssistant = (onMove: (move: Adjusting & { provider: Provider | null }) => void) => listen<Adjusting & { provider: Provider | null }>('action-assistant', (event) => onMove(event.payload));
export const stopClaude = (forget: boolean) => invoke<void>('stop_claude', { forget });
export const signInClaude = () => invoke<void>('sign_in_claude');
export const signOutClaude = () => invoke<boolean | null>('sign_out_claude');
/** Null when nobody has answered. */
export const tryClaudeQuestion = (text: string, options: string[]) => invoke<number | null>('try_claude_question', { text, options });
/** Null when Claude Code does not tell. */
export const getClaudeAccount = () => invoke<boolean | null>('get_claude_account');
/** The window for signing in has been closed. */
export const subscribeClaudeAccount = (onClosed: (signedIn: boolean | null) => void) => listen<boolean | null>('claude-account', (event) => onClosed(event.payload));
export const listSpotifyDevices = () => invoke<SpotifyDevice[]>('spotify_devices');
export const spotifyTrackChanged = () => invoke<void>('spotify_track_changed');
/** Empty when the playlist has no picture. */
export const getSpotifyCover = (id: string, address?: string) => invoke<ArrayBuffer>('get_spotify_cover', { id, address });
/** Without a movement the action opens the playlists on the dial, or plays the one that is shown. `to` is a percent. */
export type PlaylistMove = { by: number | null; to: number | null };
export const subscribePlaylists = (onMove: (move: PlaylistMove) => void): Promise<UnlistenFn> => listen<PlaylistMove>('action-playlists', (event) => onMove(event.payload));
/** The action opens its prompts on the dial, or sends the one that is shown. */
export const subscribePrompts = (onOpen: (param: string) => void): Promise<UnlistenFn> => listen<string>('action-prompts', (event) => onOpen(event.payload));
export const listPlaylists = () => invoke<Playlist[]>('spotify_playlists');
export async function subscribeSpotify(onState: (state: SpotifyState) => void): Promise<UnlistenFn> {
  const unlisten = await listen<SpotifyState>('spotify-state', (event) => onState(event.payload));
  onState(await invoke<SpotifyState>('get_spotify_state'));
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
/** `start` is what the action needs. `played` is in seconds since 1970, or 0. */
export interface InstalledGame { name: string; start: string; store: string; program: string | null; played: number }
export const listGames = (again: boolean) => invoke<InstalledGame[]>('list_games', { again });
/** A picture as the store keeps it, or nothing. */
export const getGameCover = (start: string) => invoke<ArrayBuffer>('get_game_cover', { start });
/** Width, height and RGBA pixels, or nothing. */
export const getProgramIcon = (source: string) => invoke<ArrayBuffer>('get_program_icon', { source });
/** Asks only the home page of the site. Empty when it has no icon. */
export const getSiteIcon = (address: string) => invoke<ArrayBuffer>('get_site_icon', { address });
export type LeaveWay = 'turnOff' | 'restart' | 'signOut';
/** The computer turns off after this time, or null when it stays on. */
export const subscribeLeaving = (onState: (state: { way: LeaveWay; leftMs: number } | null) => void): Promise<UnlistenFn> => listen<{ way: LeaveWay; leftMs: number } | null>('computer-leaves', (event) => onState(event.payload));
export const stayOn = () => invoke<void>('stay_on');
export interface CrankState { /** Recorded, so the dial repeats it. */ ready: boolean; done: number; /** Another window is in front. */ elsewhere: boolean }
export const subscribeCrank = (onState: (state: CrankState | null) => void): Promise<UnlistenFn> => listen<CrankState | null>('crank', (event) => onState(event.payload));
export const turnCrank = (steps: number) => invoke<void>('turn_crank', { steps });
export const stopCrank = () => invoke<void>('stop_crank');
export const subscribeSheet = (onSheet: (kind: SheetKind | null, control: string | null) => void): Promise<UnlistenFn> => listen<[SheetKind | null, string | null]>('action-sheet', (event) => onSheet(...event.payload));
export const listTabs = () => invoke<BrowserTab[]>('list_tabs');
export const subscribeTabMoves = (onMove: (move: PlaylistMove) => void): Promise<UnlistenFn> => listen<PlaylistMove>('action-tabs', (event) => onMove(event.payload));
export const subscribeTabsChanged = (onChange: () => void): Promise<UnlistenFn> => listen('tabs-changed', onChange);
export const listWindows = () => invoke<OpenWindow[]>('list_windows');
/** The lines of a set of windows. */
export const rememberWindows = () => invoke<string[]>('remember_windows');
export const countScreens = () => invoke<number>('count_screens');
/** A BMP file with a whole screen, by its number, or with a window of a program. */
export const getStill = (source: string) => invoke<ArrayBuffer>('get_still', { source });
/** Settings of the actions whose pictures are wanted. They come under the same texts, and an empty one means that the window is gone. */
export const watchPictures = (windows: string[], parts: string[]) => invoke<void>('watch_pictures', { windows, parts });
export const subscribePictures = (onPictures: (pictures: Record<string, string>) => void): Promise<UnlistenFn> => listen<Record<string, string>>('pictures', (event) => onPictures(event.payload));
export const watchClips = (on: boolean) => invoke<void>('watch_clips', { on });
/** The newest one first. */
export const subscribeClips = (onClips: (clips: Clip[]) => void): Promise<UnlistenFn> => listen<Clip[]>('clips', (event) => onClips(event.payload));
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
/** Hidden next to the clock. A minimized window is not, because the page knows about it itself. */
export const isWindowAway = () => invoke<boolean>('is_window_away');
export const onWindowAway = (told: (away: boolean) => void) => listen<boolean>('window-away', ({ payload }) => told(payload));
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

/** Files with the profiles, macros, rules and settings. */
export const dataBridge: DataBridge = { load: () => invoke('load_data'), save: (files, removed) => invoke('save_data', { files, removed }) };
export const dataFolder = () => invoke<string>('data_folder');
/** The last errors from the log, without anything private. */
export const readProblems = () => invoke<{ lines: string[]; crashed: boolean }>('read_problems');
/** The native part asks now and then, so that a window that hangs is started again. */
export const answerNative = () => listen('page-works', () => { void invoke('page_works').catch(() => {}); });
export const noteWindowError = (message: string) => invoke<void>('note_window_error', { message });
export const logFolder = () => invoke<string>('log_folder');

export type BackupReason = 'daily' | 'manual' | 'import' | 'delete' | 'restore' | 'upgrade';
/** `time` is in milliseconds since 1970. */
export interface Backup { id: string; time: number; reason: BackupReason }
/** The newest first. */
export const listBackups = () => invoke<Backup[]>('list_backups');
/** Returns the new list. Nothing is added when the newest copy is the same. */
export const createBackup = (reason: BackupReason, content: string) => invoke<Backup[]>('create_backup', { reason, content });
export const readBackupFile = (id: string) => invoke<string>('read_backup', { id });

/** `screen` is `dial` or a key such as `button-1`, `pixels` are RGBA. With `turning` the old picture turns into the new one like a card. */
export const setScreen = (screen: string, pixels: Uint8Array, turning = false) => invoke<void>('set_screen', pixels, { headers: { screen, ...(turning ? { turn: '1' } : {}) } });
/** Changes all keys together. `pixels` are RGBA of the 15 keys. `fresh` starts from dark keys. */
export const turnPage = (pixels: Uint8Array, { module, motion, from, turned, back, fresh }: { /** Number of the module with keys, from 0. */ module: number; motion: string; from: number; turned: number; back?: boolean; fresh?: boolean }) =>
  invoke<void>('turn_page', pixels, { headers: { module: String(module), motion, from: String(from), turned: String(turned), ...(back ? { back: '1' } : {}), ...(fresh ? { fresh: '1' } : {}) } });
/** The frames are played by the native part. False when it does not have them yet. */
export const playAnimation = (screen: string, film: string, cover: Uint8Array) => invoke<boolean>('play_animation', cover, { headers: { screen, film } });
/** The whole scene as RGBA, as it is on the modules now. */
/** It fails while a realistic scene is still being prepared. An example shows how a scene looks, not what it measures. */
export const getScenePicture = (look: SceneLook, example = false) => invoke<ArrayBuffer>('scene_picture', { look, example });
export const setHalfDay = (on: boolean) => invoke<void>('set_half_day', { on });
export const setSparingMotion = (on: boolean) => invoke<void>('set_sparing_motion', { on });
/** From 0 to 1. */
export const getMusicPulse = () => invoke<number>('get_music_pulse');
/** `pictures` holds the screen with all of the time and then with none of it. The native part moves between them. */
export const playCountdown = (screen: string, pictures: Uint8Array, { sweep: [shape, from, to], turn, left, stays }: { sweep: readonly [string, number, number]; turn: number; left: number; stays: number }) =>
  invoke<void>('play_countdown', pictures, { headers: { screen, shape, from: String(from), to: String(to), turn: String(turn), left: String(Math.round(left)), stays: String(stays) } });
export const addFrame = ({ film, index, count, length }: { film: string; index: number; count: number; length: number }, pixels: Uint8Array) =>
  invoke<void>('add_frame', pixels, { headers: { film, index: String(index), count: String(count), length: String(length) } });
export const saveAnimation = (bytes: Uint8Array) => invoke<string>('save_animation', bytes);
/** Whether Muse has a window, and its avatar as pictures one after another. */
export const hasMuse = () => invoke<boolean>('has_muse');
export const filmMuseAvatar = () => invoke<ArrayBuffer>('film_muse_avatar');
export const readAnimation = (id: string) => invoke<ArrayBuffer>('read_animation', { id });
/** Files that no profile has used for a long time go away. */
export const tidyAnimations = (used: string[]) => invoke<void>('tidy_animations', { used });
export interface ElementLight { element: number; effect: number; color: Rgb; color2: Rgb; reverse: boolean; brightness: number; speed: number }
export const setLight = (device: string, elements: ElementLight[]) => invoke<void>('set_light', { device, elements });
export const setScreenBrightness = (device: string, percent: number) => invoke<void>('set_screen_brightness', { device, percent });

/** An action whose next press does the second thing. */
export interface Switched { control: string; action: Action }

export const subscribeActions = (onSwitchProfile: (id: string, control: string | null) => void, onOpenPage: (target: string, control: string | null) => void, onDial: (states: Record<string, DialState>) => void, onMacros: (running: string[]) => void, onSwitched: (switched: Switched[]) => void, onError: (error: { control: string | null; message: string }) => void): Promise<UnlistenFn[]> => Promise.all([
  listen<[string, string | null]>('action-switch-profile', (event) => onSwitchProfile(...event.payload)),
  listen<[string, string | null]>('action-open-page', (event) => onOpenPage(...event.payload)),
  listen<Record<string, DialState>>('dial-menus', (event) => onDial(event.payload)),
  listen<string[]>('macros-running', (event) => onMacros(event.payload)),
  listen<Switched[]>('actions-switched', (event) => onSwitched(event.payload)),
  listen<{ control: string | null; message: string }>('action-error', (event) => onError(event.payload)),
]);

export const subscribeModuleActions = (onLevel: (change: LevelChange) => void, onLight: (change: string) => void): Promise<UnlistenFn[]> => Promise.all([
  listen<LevelChange>('action-module-brightness', (event) => onLevel(event.payload)), listen<string>('action-module-light', (event) => onLight(event.payload)),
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
