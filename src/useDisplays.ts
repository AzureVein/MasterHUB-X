import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isDial, onEveryScreen, screensOf, spotOf, stateOf, type Deck, type DialStates } from './deck';
import { dialFunctions, dialSlot, hasMenu, lookKey, type DialState } from './dialMenu';
import { globalOf, toGlobal } from './hubs';
import { ROOT_PAGE } from './keyPages';
import { claudeLook, type ClaudeLook, type ClaudeSessionState, type ClaudeState } from './claude';
import { hiddenTimers, screenContent, type Live } from './looks';
import { metLook } from './whenLook';
import { homeNote, homeStatus, homeWidget, type HomeState } from './home';
import { countsTime, obsStatus, obsWidget, type ObsState } from './obs';
import { isTimer, programName } from './model';
import { useGameCovers } from './gameCovers';
import { usePlaylistCovers } from './usePlaylists';
import { useProgramIcons } from './useProgramIcons';
import { WARNING_IDS } from './moduleLights';
import { deviceCaption, deviceStatus } from './soundDevice';
import { saverFaces, saverLights } from './saver';
import type { Face } from './ScreenFace';
import { useSurroundings, type Song } from './useSurroundings';
import { inDesktopApp, setAlarm, subscribeDisplays, subscribeFeeds, subscribePrograms, tryAction, watchDisplays, type Computer, spotifyTrackChanged, watchSpotify, watchTwitch } from './lib';
import { spotifyStatus, spotifyTexts, type SpotifyState, type SpotifyWanted } from './spotify';
import type { ObsStatus } from './obs';
import { countsStreamlabsTime, streamlabsStatus, streamlabsWidget, streamlabsWorks, type StreamlabsState } from './streamlabs';
import { countsLive, twitchStatus, twitchWanted, twitchWidget, type TwitchState, type TwitchWanted } from './twitch';
import type { CrankState } from './lib';
import type { DeskLook } from './useDesk';
import type { Leaving } from './useLeaving';
import { whatsappLook } from './whatsapp';
import { CLIP_CAPTIONS, type ClipState } from './clipSave';
import type { Warning } from './moduleLights';
import type { Settings } from './storage';
import type { Action, ActionType, Gesture, LookCondition, Profile } from './types';
import { countsAsSong } from './mediaChoice';
import { playerStatus, repeatCaption, songPlace } from './songTile';
import { calendarMeeting, calendarSources, calendarWidget } from './calendar';
import { isFeed, type Source } from './feeds';
import { useFeeds } from './useFeeds';
import { nextView, weatherParts, weatherSource, weatherWidget, type WeatherView } from './weather';
import { commandSource, valueParts, valueSource, valueWidget } from './webValue';
import { fillText, liveNames, type LiveValues } from './liveText';
import { useLocal } from './useLocal';
import { clock, gauge, gaugeSet, twoClocks, isMetric, isOver, nextPhase, phaseEnd, pressTimer, timer, timerLength, timerParam, timerSeconds, type Metric, type Readings, type TimerState, type Widget } from './widgets';
import { currentLanguage, errorText, t } from './i18n';
import { isNight } from './night';
import { CALL } from './programProfiles';

/** Asks this many times before saying that the computer does not provide a value. */
const PATIENCE = 4;
/** Another view of the weather goes back to the chosen one after this time. */
const VIEW_TIME = 20_000;
const sourcesOf = ({ type, param }: Action, commands: readonly string[]): Source[] => type === 'scriptValue' ? [commandSource(param, commands)].flatMap((source) => source ?? []) : type === 'calendar' ? calendarSources(param) : [type === 'weather' ? weatherSource(param) : valueSource(param)].flatMap((source) => source ?? []);

export interface Displays {
  /** What the screen of the dial or of a key shows, if it is not an ordinary icon, and the state in OBS. `state` asks about another function of the dial. */
  live: (control: string, state?: DialState) => Live;
  /** Starts, pauses or resets a timer. */
  press: (control: string, slot: Gesture, reset: boolean) => void;
  isMissing: (metric: string) => boolean;
  /** Icon of the program or of the website of an action, once it is loaded. */
  pictureOf: (action?: Action) => string | undefined;
  /** What the light of the base warns about. */
  warning?: Warning;
  /** Nobody is at the computer. */
  dark: boolean;
  /** All screens at once, for the screen saver or the test of the modules. */
  cover?: { faces: Record<string, Face>; lights: (usual: Profile['lights']) => Profile['lights']; brightness?: number };
  song?: Song;
  /** Everything that plays, also what the user does not want to see as a song. */
  player?: Song;
  computer?: Computer;
  /** Timers that ring now. The name is what the user has called the key. */
  rung: { id: string; name?: string }[];
  stopTimer: (id: string) => void;
  addMinute: (id: string) => void;
  /** The dial itself has the song on its screen. */
  dialShowsSong: boolean;
  /** The user has put a picture on the dial. */
  dialHasPicture: boolean;
}

/** The frame of the key that is usually pressed next. */
const NEXT_COLOR = '#a98bff';

export interface Desk { /** The user looks at the settings of the screen saver. */ showsSaver: boolean; /** The screens during the test of the modules. */ testFaces?: Record<string, Face>; leaving: Leaving | null; crank: CrankState | null; /** Live pictures of windows, and copied things. */ look: (action?: Action) => DeskLook; /** Clips of games, by the key that saves them. */ next?: string; clips: Record<string, ClipState> }

/** Runs the gauges, clocks and timers. Timers of other pages and profiles go on in the background. */
/** Whether a session has been in this state for less than the given time. What was there when the application started is not news. */
function useNews({ sessions }: ClaudeState, state: ClaudeSessionState, stays: number): boolean {
  const started = useRef(Date.now());
  const [, look] = useState(0);
  const ends = Math.max(0, ...sessions.filter((session) => session.state === state && session.since > started.current).map(({ since }) => since + stays));
  useEffect(() => {
    const left = ends - Date.now();
    if (left <= 0) return;
    const timeout = window.setTimeout(() => look((count) => count + 1), left + 20);
    return () => window.clearTimeout(timeout);
  }, [ends]);
  return ends > Date.now();
}

export function useDisplays(profiles: Profile[], decks: Deck[], view: Profile, newsOn: string, dialStates: DialStates, { obs, home, spotify, twitch, streamlabs, claude }: { obs: ObsState; home: HomeState; spotify: SpotifyState; twitch: TwitchState; streamlabs: StreamlabsState; claude: ClaudeState }, failed: ReadonlySet<string>, settings: Settings, away: boolean, watchesWhatsApp: boolean, { showsSaver, testFaces, leaving, crank, look: deskLook, clips, next }: Desk, front: string | undefined, notify: (message: string) => void): Displays {
  const desktop = inDesktopApp();
  const [now, setNow] = useState(Date.now);
  const [readings, setReadings] = useState<Readings>({});
  const [misses, setMisses] = useState<Partial<Record<Metric, number>>>({});
  const [timers, setTimers] = useState<Record<string, TimerState>>({});
  const [views, setViews] = useState<Record<string, { view: WeatherView; until: number }>>({});
  /** Which gauge each set shows now. */
  const [turned, setTurned] = useState<Record<string, number>>({});
  const { commands } = useLocal();
  const gaugeOf = ({ param = '' }: Action) => { const set = gaugeSet(param); return set[(turned[param] ?? 0) % set.length]; };
  const [running, setRunning] = useState<string[]>([]);
  /** The first news comes at once, so somebody has to listen before the programs are watched. */
  const [hearing, setHearing] = useState(false);

  /** The same page on two bases has the same timers. */
  const idOf = (control: string, slot: Gesture) => {
    const spot = spotOf(decks, control);
    return [spot?.view.id ?? view.id, isDial(control) ? '' : spot?.pageId ?? '', spot?.control ?? control, slot].join('/');
  };
  /** The gesture that the module reported. The list of the dial has its own order. */
  const slotOf = (control: string, action: Action): Gesture => {
    if (isDial(control) && hasMenu(view, control)) return dialSlot(view, stateOf(dialStates, control), control);
    const same = (gesture: Gesture) => { const own = view.bindings[control]?.[gesture]; return own?.type === action.type && (own.param ?? '') === (action.param ?? ''); };
    return (['press', 'double', 'hold'] as const).find(same) ?? 'press';
  };

  const press = (control: string, slot: Gesture, reset: boolean) => {
    const action = view.bindings[control]?.[slot];
    if (!isTimer(action)) return;
    const id = idOf(control, slot);
    const time = Date.now();
    if (isOver(action, timers[id], time)) void setAlarm(false);
    setNow(time);
    setTimers(({ [id]: old, ...rest }) => {
      const next = pressTimer(action, old, time, reset);
      return next ? { ...rest, [id]: next } : rest;
    });
  };

  const locate = (id: string) => {
    const [profileId, page, control, slot] = id.split('/');
    const profile = profiles.find((item) => item.id === profileId);
    const place = page && page !== ROOT_PAGE ? profile?.pages.find((item) => item.id === page) : profile;
    return { action: place?.bindings[control]?.[slot as Gesture], look: (isDial(control) ? profile : place)?.looks[lookKey(control, slot as Gesture)] };
  };
  /** The Pomodoro waits at the start of its next part. */
  const stopTimer = (id: string) => {
    const { action } = locate(id);
    void setAlarm(false);
    setTimers(({ [id]: old, ...rest }) => old && action?.type === 'pomodoro' ? { ...rest, [id]: { elapsed: 0, phase: nextPhase(action.param, old.phase) } } : rest);
  };
  /** The timer goes on for one more minute. */
  const addMinute = (id: string) => {
    const { action } = locate(id);
    void setAlarm(false);
    if (isTimer(action)) setTimers((all) => all[id] ? { ...all, [id]: { ...(all[id].phase ? { phase: all[id].phase } : {}), elapsed: timerLength(action, all[id]) - 60_000, since: Date.now() } } : all);
  };

  const onPress = useRef((_control: string, _action: Action, _reset: boolean) => {});
  onPress.current = (control, action, reset) => action.type === 'gauges' ? setTurned((all) => ({ ...all, [action.param ?? '']: (all[action.param ?? ''] ?? 0) + 1 })) : press(control, slotOf(control, action), reset);
  useEffect(() => {
    if (!desktop) return;
    const stop = subscribeDisplays((new_) => {
      setNow(Date.now());
      if (!new_) return;
      setReadings(new_);
      setMisses((old) => Object.fromEntries(Object.entries(new_).map(([metric, reading]) => [metric, reading ? 0 : (old[metric as Metric] ?? 0) + 1])));
    }, (control, action, reset) => onPress.current(control, action, reset));
    stop.catch((error) => notify(t('Nie udało się uruchomić wskaźników: {0}', errorText(error))));
    return () => { void stop.then((unlisten) => unlisten()); };
  }, [desktop, notify]);

  // The sound comes also when the timer is on another page or in another profile.
  useEffect(() => {
    for (const [id, state] of Object.entries(timers)) {
      const { action } = locate(id);
      if (!isTimer(action)) setTimers(({ [id]: _, ...rest }) => rest);
      else if (!state.rung && isOver(action, state, now)) {
        setTimers((all) => ({ ...all, [id]: { ...state, rung: true } }));
        void setAlarm(true);
        if (action.type === 'pomodoro') { notify(`Pomodoro: ${phaseEnd(action, state)}.`); continue; }
        const length = timerParam(timerSeconds(action.param) ?? 0);
        notify(t('Minutnik: minął czas {0}.', length.includes(':') ? length : `${length} min`));
      }
    }
  }, [timers, now, profiles, notify]);

  // All functions of the dial, so that turning to a gauge shows its value at once.
  const shown = decks.flatMap(({ hub }) => screensOf(hub).map((control) => globalOf(hub, control)!)).flatMap((control) => (hasMenu(view, control) ? dialFunctions(view, control).map((_, index) => ({ index, active: false })) : [stateOf(dialStates, control)]).map((state) => screenContent(view, control, state)));
  const conditions = shown.flatMap(({ look }) => look.when?.map((item) => item.if) ?? []);
  const waitsFor = (...types: LookCondition['type'][]) => conditions.some(({ type }) => types.includes(type));
  const inTexts = liveNames(shown.flatMap(({ look }) => [look.label, look.on?.label, ...(look.when ?? []).map((item) => item.look.label)]));
  const metrics = [...new Set([...inTexts.filter(isMetric), ...conditions.flatMap((item) => item.type === 'reading' ? [item.metric] : []), ...shown.flatMap(({ show, action }) => show?.type === 'gauge' ? [show.metric] : !show && action?.type === 'gauges' ? [gaugeOf(action)] : [])])].sort().join();
  const ticks = inTexts.includes('time') || inTexts.includes('date') || shown.some(({ show, action }) => show?.type === 'clock' || (!show && (countsTime(action, obs) || countsStreamlabsTime(action, streamlabs) || countsLive(action, twitch)))) || Object.values(timers).some((state) => state.since !== undefined);
  // Nobody sees the screens, so nothing is read for them.
  const asleep = useRef(false);
  /** Conditions of looks that were true with the last look at them. */
  const held = useRef(new Set<string>());
  const sources = asleep.current ? [] : shown.flatMap(({ show, action }) => !show && isFeed(action) ? sourcesOf(action, commands) : []);
  const { feeds, problems, refresh } = useFeeds(sources, now);
  const slow = sources.length > 0 || waitsFor('time');
  const programs = JSON.stringify([...new Set([...conditions.flatMap((item) => item.type === 'running' && item.program ? [item.program] : []), ...shown.flatMap(({ show, action }) => (!show || show.type === 'icon' || show.type === 'none') && (action?.type === 'app' || action?.type === 'game') && action.shows && action.param ? [action.param] : [])])].sort());
  const { warnings, help } = settings;
  const dialHasPicture = Boolean(screenContent(view, newsOn, stateOf(dialStates, newsOn)).look.image);
  const dialShowsSong = screenContent(view, newsOn, stateOf(dialStates, newsOn)).show?.type === 'song';
  /** The icon of one of these actions is on a screen. */
  const showsAction = (...types: ActionType[]) => shown.some(({ show, action }) => (!show || show.type === 'icon') && action && types.includes(action.type));
  const turns = (type: ActionType) => Object.values(view.bindings).some((bindings) => Object.values(bindings).some((action) => action?.type === type));
  const picksPlaylist = turns('spotifyPick') || turns('spotifyBrowse');
  const showsSong = shown.some(({ show }) => show?.type === 'song');
  const connected = spotify.phase === 'connected';
  const wanted = JSON.stringify({ like: connected && (showsSong || showsAction('spotifyLike')), queue: connected && showsAction('spotifyQueue'), device: connected && (showsAction('spotifyDevice') || turns('spotifyVolume')), playlist: connected && (showsAction('spotifyPlay') || picksPlaylist) } satisfies SpotifyWanted);
  const ofTwitch = JSON.stringify(twitchWanted(shown.flatMap(({ show, action }) => !show || show.type === 'icon' ? [action] : [])));
  const asksSpotify = wanted.includes('true');
  const moves = settings.saver.on || decks.flatMap(({ view: { skin } }) => [skin?.background, skin?.dial.background]).some((backdrop) => backdrop?.kind === 'scene' || backdrop?.animation) || shown.some(({ look }) => look.animation);
  const { song: heard, devices, computer } = useSurroundings({
    song: waitsFor('playing') || inTexts.includes('song') || inTexts.includes('artist') || help.song || asksSpotify || showsSong || showsAction('shuffle', 'repeat') || turns('seek'), devices: shown.some(({ show, action }) => !show && action?.type === 'soundDevice'),
    microphone: waitsFor('microphone') || warnings.microphone || help.call || shown.some(({ show, action }) => !show && action?.type === 'mute'), call: waitsFor('call') || warnings.call || help.call || profiles.some(({ programs }) => programs.includes(CALL)), screenshots: help.screenshot, downloads: help.download,
    whatsapp: watchesWhatsApp || showsAction('whatsappUnread'),
    blank: { minutes: settings.darkAfter, locked: settings.darkLocked, saver: settings.saver.on ? settings.saver.after : 0, busy: settings.saver.busy, call: settings.saver.call, wakes: settings.saver.on && settings.saver.wakes,
      hold: settings.saver.busy && Boolean(obs.record?.active || obs.stream?.active || streamlabsWorks(streamlabs)) },
    rest: { fullScreen: settings.restFullScreen && moves, battery: settings.restBattery && moves },
  }, notify);
  const liked = connected && heard?.spotify ? spotify.liked : null;
  const player = useMemo((): Song | undefined => heard && liked !== null ? { ...heard, liked } : heard, [heard?.title, heard?.artist, heard?.playing, heard?.time?.join(), heard?.picture, heard?.shuffle, heard?.repeat, liked, heard?.source, heard?.site, heard?.player]);
  /** Films and advertisements stay out of the screens. The keys of the player still work with them. */
  const song = player && countsAsSong(player, settings.media) ? player : undefined;
  const rung = Object.keys(timers).filter((id) => timers[id].rung).map((id) => ({ id, name: locate(id).look?.label?.replace(/\s+/g, ' ') ?? (locate(id).action?.type === 'pomodoro' ? phaseEnd(locate(id).action!, timers[id]) : undefined) }));
  const rings = rung.length > 0;
  const causes: Record<Warning, boolean | undefined> = { timer: rings, claudeAsks: useNews(claude, 'asks', 60_000), claudeDone: useNews(claude, 'done', 20_000), losing: obs.losing, recording: obs.record?.active || obs.stream?.active || streamlabsWorks(streamlabs), microphone: computer?.microphoneMuted, call: Boolean(computer?.call) };
  const warning = WARNING_IDS.find((id) => warnings[id] && causes[id]);
  // The end of a timer has to be seen.
  const dark = Boolean(computer?.dark) && !rings;
  const saving = !dark && (showsSaver || (settings.saver.on && Boolean(computer?.saver) && !(settings.saver.call && rings)));
  const minute = Math.floor(now / 60_000);
  const cover = useMemo((): Displays['cover'] => testFaces ? { faces: testFaces, lights: (usual) => usual, brightness: 80 } : saving ? { faces: Object.assign({}, ...decks.map(({ hub, view }) => toGlobal(hub, onEveryScreen(hub, view, (profile) => saverFaces(settings.saver, profile, Date.now(), settings.halfDayClock))))), lights: (usual) => saverLights(settings.saver, usual), brightness: settings.saver.brightness } : undefined, [testFaces, saving, settings.saver, settings.halfDayClock, JSON.stringify(decks.map(({ hub, view }) => [hub, view.turns, view.orientation])), minute]);
  asleep.current = dark || saving;
  useEffect(() => {
    if (desktop) watchDisplays({ metrics: metrics ? metrics.split(',') : [], ticks, slow, programs: hearing ? JSON.parse(programs) as string[] : [] }).catch((error) => notify(t('Nie udało się uruchomić wskaźników: {0}', errorText(error))));
  }, [desktop, metrics, ticks, slow, programs, hearing, notify]);

  const onFeed = useRef((_action: Action) => {});
  onFeed.current = (action) => {
    if (action.type === 'weather') {
      const { param = '' } = action;
      const old = views[param];
      setNow(Date.now());
      setViews({ ...views, [param]: { view: nextView(old && old.until > Date.now() ? old.view : weatherParts(param).view), until: Date.now() + VIEW_TIME } });
    } else if (action.type === 'calendar') {
      const link = calendarMeeting(calendarSources(action.param).map(({ address }) => feeds[address]), Date.now())?.link;
      if (link) tryAction({ type: 'web', param: link }).catch((error) => notify(errorText(error)));
      else { refresh(sourcesOf(action, commands).map(({ address }) => address)); notify(t('To spotkanie nie ma linku do rozmowy. Kalendarz odczytuje się od nowa.')); }
    } else {
      const { page } = valueParts(action.param);
      if (page) tryAction({ type: 'web', param: page }).catch((error) => notify(errorText(error)));
      else refresh(sourcesOf(action, commands).map(({ address }) => address));
    }
  };
  useEffect(() => {
    if (!desktop) return;
    const stops = [subscribeFeeds((action) => onFeed.current(action)), subscribePrograms(setRunning)];
    stops[1].then(() => setHearing(true), () => {});
    return () => stops.forEach((stop) => void stop.then((unlisten) => unlisten(), () => {}));
  }, [desktop]);
  useEffect(() => {
    const last = Math.max(0, ...Object.values(views).map(({ until }) => until)) - Date.now();
    if (last <= 0) return;
    const timeout = window.setTimeout(() => setViews({}), last);
    return () => window.clearTimeout(timeout);
  }, [views]);

  useEffect(() => {
    if (desktop) watchSpotify(JSON.parse(wanted) as SpotifyWanted).catch((error) => notify(errorText(error)));
  }, [desktop, wanted, notify]);
  useEffect(() => {
    if (desktop) watchTwitch(JSON.parse(ofTwitch) as TwitchWanted).catch((error) => notify(errorText(error)));
  }, [desktop, ofTwitch, notify]);
  // Another order of the list has another next track.
  const track = heard && [heard.title, heard.artist, heard.shuffle, heard.repeat].join('\n');
  useEffect(() => { if (desktop && asksSpotify && track) void spotifyTrackChanged(); }, [desktop, asksSpotify, track]);

  const feedWidget = (action?: Action): Widget | undefined => {
    if (!isFeed(action)) return undefined;
    const addresses = sourcesOf(action, commands).map(({ address }) => address);
    const { param = '' } = action;
    if (action.type === 'scriptValue' && !addresses.length) return { label: t('Wartość'), value: '–', ...(valueParts(param).address ? { detail: t('Bez zgody') } : {}) };
    const result = action.type === 'calendar' ? calendarWidget(addresses.map((address) => feeds[address]), now, settings.halfDayClock)
      : action.type === 'weather' ? weatherWidget(param, feeds[addresses[0]], now, views[param]?.view) : valueWidget(param, feeds[addresses[0]], now, action.type === 'scriptValue' ? t('Wartość') : undefined);
    return result.value === '–' && !result.detail && addresses.some((address) => problems[address]) ? { ...result, detail: t('Brak danych') } : result;
  };
  const values: LiveValues = { now, half: settings.halfDayClock, song, app: front && programName(front), readings };
  const fill = (text: string) => fillText(text, values);
  const widget = (control: string, state = stateOf(dialStates, control)): Widget | undefined => {
    const { look, show, action, timer: slot } = screenContent(view, control, state);
    const named = (result: Widget) => {
      if (result.state) return result;
      return look.place === 'none' ? { ...result, label: '' } : look.label ? { ...result, label: fill(look.label) } : result;
    };
    if (show?.type === 'gauge') return named(gauge(show.metric, readings[show.metric], show.format));
    if (!show && action?.type === 'gauges') { const metric = gaugeOf(action); return named(gauge(metric, readings[metric])); }
    if (show?.type === 'clock' && show.zone2) {
      const two = twoClocks(now, show.style, settings.halfDayClock, show.zone, show.zone2);
      return look.label && look.place !== 'none' ? { ...two, rows: [[fill(look.label), two.rows![0][1]], two.rows![1]] } : two;
    }
    if (show?.type === 'clock') return named(clock(now, show.style, settings.halfDayClock, show.zone));
    if (slot) return named(timer(view.bindings[control][slot]!, timers[idOf(control, slot)], now));
    if (leaving && action?.type === 'shutdown') return { label: t('Anuluj'), value: String(leaving.left), fraction: leaving.left / 10, state: true, alert: true };
    if (!show && action?.type === 'seek') { const place = songPlace(player); if (place) return named(place); }
    if (show?.type === 'timer') return named({ label: t('Minutnik'), value: '–' });
    const feed = show ? undefined : feedWidget(action);
    const started = hiddenTimers(view, control, state).find((gesture) => timers[idOf(control, gesture)]);
    const live = show ? undefined : feed ?? obsWidget(action, obs, now) ?? streamlabsWidget(action, streamlabs, now) ?? twitchWidget(action, twitch, now) ?? homeWidget(action, home) ?? claudeLook(action, claude).widget ?? whatsappLook(action, computer?.unread).widget;
    if (!started) return live && named(live);
    // The chosen caption belongs to the action that is covered.
    const covering = timer(view.bindings[control][started]!, timers[idOf(control, started)], now);
    return look.place === 'none' && !covering.state ? { ...covering, label: '' } : covering;
  };
  /** A gauge or a clock chosen for the screen has nothing to do with the action. */
  const status = (control: string, state = stateOf(dialStates, control)): ObsStatus | undefined => {
    const { show, action } = screenContent(view, control, state);
    if ((action?.type === 'app' || action?.type === 'game') && action.shows && (!show || show.type === 'icon' || show.type === 'none')) return running.includes(action.param ?? '') ? 'on' : 'off';
    if (!show && action?.type === 'autoProfiles') return settings.autoProfiles ? 'on' : 'off';
    if (!show && action?.type === 'nightMode') return isNight(settings.night, Date.now()) ? 'on' : 'off';
    if (!show && action?.type === 'away') return away ? 'on' : 'off';
    if (!show && action?.type === 'crank') return crank ? 'on' : 'off';
    if (!show && action?.type === 'mute' && computer) return computer.microphoneMuted ? 'on' : 'off';
    return show && show.type !== 'icon' ? undefined : obsStatus(action, obs) ?? homeStatus(action, home) ?? spotifyStatus(action, spotify) ?? twitchStatus(action, twitch) ?? streamlabsStatus(action, streamlabs) ?? claudeLook(action, claude).status ?? deviceStatus(action, devices) ?? playerStatus(action, player);
  };
  const pictureOf = useProgramIcons(view, settings.siteIcons);
  const playlistOf = usePlaylistCovers(view, connected);
  const gameOf = useGameCovers(view);
  const coverOf = (action?: Action) => playlistOf(action) ?? gameOf(action);
  const live = (control: string, state: DialState = stateOf(dialStates, control)): Live => {
    const { look, show, action } = screenContent(view, control, state);
    const met = metLook(look, { now, running, front, readings, muted: Boolean(computer?.microphoneMuted), call: Boolean(computer?.call), playing: Boolean(player?.playing), obs, home }, held.current);
    const texts = show && show.type !== 'icon' ? {} : spotifyTexts(action, spotify);
    const note = show && show.type !== 'icon' ? undefined : homeNote(action, home) ?? texts.note;
    const { tint, bare, caption: words } = show ? {} as ClaudeLook : action?.type === 'whatsappUnread' ? whatsappLook(action, computer?.unread) : action?.type === 'clips' ? deskLook(action) : action?.type === 'crank' && crank ? { caption: crank.ready ? t('Obracaj') : t('Nagrywam') } : claudeLook(action, claude, settings.claude.provider);
    const saved = show && show.type !== 'icon' ? undefined : clips[control] && CLIP_CAPTIONS[clips[control]];
    const caption = (saved && t(saved)) ?? words ?? texts.caption ?? (!show && action?.type === 'soundDevice' ? deviceCaption(action, devices) : repeatCaption(action, player));
    const calls = control === next ? NEXT_COLOR : show ? undefined : deskLook(action).calls;
    return { fill, ...(met === undefined ? {} : { met }), ...(calls ? { calls } : {}), ...(note ? { note } : {}), widget: widget(control, state), status: status(control, state), ...(song ? { song } : {}), ...(caption ? { caption } : {}), ...(tint ? { tint } : {}), ...(bare ? { bare } : {}), ...(show ? {} : { picture: pictureOf(action), cover: coverOf(action) ?? deskLook(action).cover }), failed: failed.has(control) };
  };
  const isMissing = useCallback((metric: string) => isMetric(metric) && (misses[metric] ?? 0) >= PATIENCE, [misses]);
  return useMemo(() => ({ live, press, isMissing, pictureOf, warning, dark: dark && !testFaces, cover, song, player, computer, rung, stopTimer, addMinute, dialShowsSong, dialHasPicture }), [now, away, front, turned, commands, dialHasPicture, settings.autoProfiles, settings.night, settings.halfDayClock, song, devices, computer, warning, dark, cover, obs, home, spotify, twitch, streamlabs, claude, readings, timers, feeds, problems, views, running, view, decks, newsOn, dialStates, isMissing, pictureOf, coverOf, leaving, crank, deskLook, clips, failed, currentLanguage()]);
}
