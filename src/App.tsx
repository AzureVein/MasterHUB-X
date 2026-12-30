import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Blocks, Check, MessageSquareWarning, Move, Palette, Power, Search, Settings as SettingsIcon, SlidersVertical, Workflow, type LucideIcon } from 'lucide-react';
import { Assistant, useAssistant } from './Assistant';
import { AutomationPage } from './AutomationPage';
import { deskOf, dialsOf, newsDial, screensOf, spotOf, stateOf, type Deck, type DialStates } from './deck';
import { devicesOf, globalOf, pickLocal, toGlobal, type HubSetup } from './hubs';
import { HubMenu, hubTitle } from './HubMenu';
import type { DialState } from './dialMenu';
import { useEach, useHubs } from './useHubs';
import { kindOfModule, moduleWith } from './units';
import { AiIcon, BrandMark } from './icons';
import { nextProvider, PROVIDERS, talks as canTalk } from './assistants';
import { limitOf } from './claude';
import { ROOT_PAGE, findPlace, openedElsewhere, pageName, pageRoute, pruneFolders, storePage, targetPage, viewPage } from './keyPages';
import { alignToBase, turnOf } from './orientation';
import { liveNames } from './liveText';
import { actionName, actionTitle, controlName, deviceStateLabel, type NameLookup } from './model';
import { IntegrationsPage } from './IntegrationsPage';
import { SettingsPage } from './pages';
import { withClaudeSet, withMusicSet, withObsSet, withPlaylists } from './musicSet';
import { nameOf, programProfile } from './programSets';
import { PageTabs } from './PageTabs';
import { ProfileMenu } from './ProfileMenu';
import { useUpdates } from './useUpdates';
import { UsesContext, countUses, usesAction } from './actionOrder';
import { usedEntities } from './home';
import { ClaudeContext, useClaude, useClaudeTools } from './useClaude';
import { ReportDialog } from './ReportDialog';
import { useCrank } from './useCrank';
import { useTabPicker } from './useTabPicker';
import { useClips, useDeskLook, useDeskPictures, useSheet } from './useDesk';
import { useLeaving } from './useLeaving';
import { useClaudeQuestion } from './useClaudeQuestion';
import { useWhatsAppWatch, WhatsAppContext } from './useSurroundings';
import { HomeContext, useHome } from './useHome';
import { ObsContext, useObs } from './useObs';
import { SpotifyContext, useSpotify } from './useSpotify';
import { StreamlabsContext, TwitchContext, useStreamlabs, useTwitch } from './useStreaming';
import { twitchApp } from './twitch';
import { useCameraNotice } from './useCameraNotice';
import { withAnimations } from './animations';
import { isSeen } from './seen';
import { animationsOf, brokenFiles, exportProfile, loadMacros, loadProfiles, loadRules, loadSettings, newProfile, onDataError, saveMacros, saveProfiles, saveRules, saveSettings, saveThemes, usedThemes, type Settings } from './storage';
import { Studio, controlFor } from './Studio';
import { newTheme, partOwner, themeBy, themeFrom, themeId, themeName, withTheme, withoutTheme } from './themes';
import { FindDialog, showText } from './FindDialog';
import type { LookPlace, Place } from './find';
import { freeName } from './names';
import { LookPage } from './LookPage';
import type { DeviceStatus, EditProfile, Macro, PageId, Profile, Rule, Theme } from './types';
import { useMenu } from './ui';
import { lightsNow } from './moduleLights';
import { readProblems, hideWindow, inDesktopApp, saveProfilesFile, setHalfDay, setFaderThreshold, setModuleTest, setSparingMotion, subscribeAssistant, subscribeAutoProfiles, subscribeKeepPlace, subscribeNightMode, tidyAnimations, watchLimits } from './lib';
import { useActions } from './useActions';
import { useApi } from './useApi';
import { useBackground } from './useBackground';
import { useBackups } from './useBackups';
import { useDisplays } from './useDisplays';
import { ModuleTest } from './ModuleTest';
import type { Face } from './ScreenFace';
import { useKnobTurns } from './useKnobTurns';
import { useProgramProfiles } from './useProgramProfiles';
import { useModuleActions } from './useModuleActions';
import { useOutputs } from './useOutputs';
import { withSwitched } from './alternate';
import { keepOn, keptAction, withKeeping } from './keepPlace';
import { turnedOver } from './sides';
import { useClipSaves } from './useClipSaves';
import { useOtherSide } from './useOtherSide';
import { nightLevels, setNight } from './night';
import { useNight } from './useNight';
import { pageFace } from './pageNotice';
import { useNextKey } from './useNextKey';
import { fitProfile, type Moved } from './fitModules';
import { KINDS, moduleName } from './units';
import { GalleryDialog } from './GalleryDialog';
import { rememberRemoved, useShared } from './useShared';
import { useRules } from './useRules';
import { useVolumeNotice } from './useVolumeNotice';
import { useAway, useHelp } from './useHelp';
import { useMoments } from './useMoments';
import { usePlaylistPicker } from './usePlaylists';
import { usePromptPicker } from './usePromptPicker';
import { useHardware, type AllHardware, type Hardware } from './useHardware';
import { errorText, localize, setLanguage, t } from './i18n';

const NAV: [PageId, string, LucideIcon][] = [
  ['studio', 'Studio', SlidersVertical], ['look', 'Wygląd i oświetlenie', Palette], ['automation', 'Automatyzacje', Workflow], ['integrations', 'Integracje', Blocks], ['settings', 'Ustawienia', SettingsIcon],
];
const UNDO_LIMIT = 50;
/** How long a base shows its number. */
const POINT_TIME = 4000;
/** A quick turn of a knob would otherwise run through all pages. */
const PAGE_PAUSE = 160;
const PAGE_NOTICE = 1400;
const isTurned = (target: string, control: string | null) => (target === 'next' || target === 'previous') && control !== null && !control.startsWith('button-');

interface Workspace {
  profiles: Profile[];
  activeId: string;
  macros: Macro[];
  rules: Rule[];
  /** The looks that all profiles can use. */
  themes: Theme[];
}

interface Toast {
  /** Offers to report what has broken. */
  report?: boolean;
  text: string;
  undo?: boolean;
  /** Stays until the user keeps the change or takes it back. */
  trial?: boolean;
}
/** Changes that are tried one after another go back in one step. */
const TRIAL = 'trial';

/** Profiles, macros and rules with undo. Every change is saved at once. */
function useWorkspace(showToast: (toast: Toast | null) => void) {
  const [initial] = useState(loadProfiles);
  const [workspace, setWorkspace] = useState<Workspace>({ profiles: initial.profiles, activeId: initial.activeId, macros: loadMacros(), rules: loadRules(), themes: initial.themes });
  const history = useRef<Workspace[]>([]);
  const lastGroup = useRef<string | undefined>(undefined);

  useEffect(() => {
    const saved = [saveMacros(workspace.macros), saveRules(workspace.rules), saveThemes(workspace.themes), saveProfiles(workspace.profiles, workspace.activeId)];
    if (saved.includes(false)) showToast({ text: t('Nie udało się zapisać profili: brakuje miejsca. Usuń część obrazków.') });
  }, [workspace, showToast]);
  useEffect(() => { onDataError((error) => showToast({ text: errorText(error) })); }, [showToast]);
  useEffect(() => {
    const broken = brokenFiles();
    if (broken.length) showToast({ text: t('Nie da się odczytać: {0}. Plik odłożono w folderze z danymi. Wcześniejszy stan przywrócisz w Ustawieniach z kopii zapasowej.', broken.join(', ')) });
  }, [showToast]);
  useEffect(() => { if (inDesktopApp()) void tidyAnimations(animationsOf(initial.profiles, initial.themes, loadSettings().saver)); }, [initial]);
  // The new ready themes are already among the saved ones, so from now on they may be removed for good.
  useEffect(() => { saveSettings(loadSettings()); }, []);
  useEffect(() => {
    if (initial.skipped) showToast({ text: t('Profile przeniesiono z wersji 0.6. Pominięto przypisania, które nie pasują do elementu: {0}.', initial.skipped) });
  }, [initial, showToast]);

  const commit = (change: Partial<Workspace>, { message, group: wanted, trial }: { message?: string; group?: string; trial?: boolean } = {}) => {
    const group = trial ? TRIAL : wanted;
    if (!group || group !== lastGroup.current) history.current = [...history.current, workspace].slice(-UNDO_LIMIT);
    lastGroup.current = group;
    setWorkspace({ ...workspace, ...change });
    showToast(message ? { text: message, undo: true, trial } : null);
  };
  const undo = () => {
    const previous = history.current.pop();
    lastGroup.current = undefined;
    if (previous) setWorkspace(previous);
    showToast(null);
  };
  /** The next change is a new step. */
  const keep = () => { lastGroup.current = undefined; showToast(null); };
  const activate = (id: string) => { lastGroup.current = undefined; setWorkspace({ ...workspace, activeId: id }); };
  /** What has come from another computer. Going back would send the old state to all of them. */
  const replace = (change: Partial<Workspace>) => { history.current = []; lastGroup.current = undefined; setWorkspace((old) => ({ ...old, ...change })); };
  return { ...workspace, commit, undo, keep, activate, replace };
}

const movedText = ({ action, to }: Moved) => `${actionTitle(action)} → ${to.map((control) => controlName(control)).join(', ')}`;

export default function App() {
  // First, because everything below may already need a text.
  const [settings, setSettings] = useState(loadSettings);
  setLanguage(settings.language);
  const [page, setPage] = useState<PageId>('studio');
  const [arranging, setArranging] = useState(false);
  /** A theme that is only looked at. The modules show it as well. */
  const [tried, setTried] = useState<string>();
  const [showsSaver, setShowsSaver] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testFaces, setTestFaces] = useState<Record<string, Face>>();
  const [finding, setFinding] = useState(false);
  const [talking, setTalking] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [gallery, setGallery] = useState<'profile' | 'theme' | null>(null);
  /** Where the search has led. Every use of it opens the page anew. */
  const [start, setStart] = useState<{ count: number; place?: Place }>({ count: 0 });
  /** The open page of every base. */
  const [opened, setOpened] = useState<Record<string, { profileId: string; pageId: string }>>({});
  /** The base that the window shows. */
  const [focused, setFocused] = useState('');
  /** The base that shows its number. */
  const [pointed, setPointed] = useState<string>();
  const [toast, setToast] = useState<Toast | null>(null);
  const [macroId, setMacroId] = useState('');
  /** The program that the user works with, while a screen shows its name. */
  const [front, setFront] = useState<string>();
  const [runningMacros, setRunningMacros] = useState<string[]>([]);
  const [dialStates, setDialStates] = useState<DialStates>({});
  const notify = useCallback((text: string) => setToast({ text }), []);
  const hardware = useHardware(notify, settings.autoConnect);
  const { profiles, activeId, macros, rules, themes, commit, undo, keep, activate, replace } = useWorkspace(setToast);
  const main = profiles.find((item) => item.id === activeId) ?? profiles[0];
  const changeHubs = (change: (hubs: HubSetup[]) => HubSetup[]) => setSettings((old) => { const next = { ...old, hubs: change(old.hubs) }; saveSettings(next); return next; });
  const { setups, hubs, touched } = useHubs(settings.hubs, hardware.devices, (next) => changeHubs(() => next));
  const focus = Math.max(0, hubs.findIndex(({ unit }) => unit === focused));
  const setupOf = (index: number) => setups.find(({ unit }) => unit === hubs[index].unit);
  /** The main base always has the active profile. The others have it as well until the user chooses another one. */
  const ownProfile = (index: number) => index > 0 ? profiles.find(({ id }) => id === setupOf(index)?.profileId) : undefined;
  const profileOn = hubs.map((_, index) => ownProfile(index) ?? main);
  // Every profile starts on its first page.
  const pageOn = hubs.map(({ unit }, index) => { const own = opened[unit]; return own?.profileId === profileOn[index].id && profileOn[index].pages.some((item) => item.id === own.pageId) ? own.pageId : ROOT_PAGE; });
  const places = hubs.map((_, index) => `${profileOn[index].id}/${pageOn[index]}`);
  const setPageOn = (index: number, profileId: string, id: string) => setOpened((old) => ({ ...old, [hubs[index].unit]: { profileId, pageId: id } }));
  /** The first name of the main base is empty, and its page must not be lost when it gets another one. */
  const firstUnit = hubs[0].unit;
  const oldUnit = useRef(firstUnit);
  useEffect(() => { const before = oldUnit.current; oldUnit.current = firstUnit; if (before !== firstUnit) setOpened((old) => old[before] && !old[firstUnit] ? { ...old, [firstUnit]: old[before] } : old); }, [firstUnit]);
  /** Another profile for a base. Those that share the profile of the main base change together. */
  const showProfile = (index: number, id: string, pageId?: string) => {
    const own = ownProfile(index);
    if (own) { if (own.id !== id) changeHubs((list) => list.map((item) => item.unit === hubs[index].unit ? { ...item, profileId: id } : item)); }
    else if (main.id !== id) activate(id);
    if (pageId !== undefined) setPageOn(index, id, pageId);
  };
  const [profile, pageId] = [profileOn[focus], pageOn[focus]];
  const night = useNight(settings.night);
  const levels = useMemo(() => night ? nightLevels(settings.modules, settings.night) : settings.modules, [night, settings.modules, settings.night]);
  /** The page with the themes shows the usual ones, because they are chosen and changed there. */
  const nightTheme = night && page !== 'look' ? themes.find(({ id }) => id === settings.night.theme)?.id : undefined;
  const openPage = (id: string) => { if (sheet.open?.hub === focus) sheet.open.close(); setPageOn(focus, profile.id, id); };
  /** The screens may match the real position of the base and of each module. The profile keeps its own setting. */
  const alignedOn = useEach(hubs, (hub, index) => [hub, profileOn[index], settings.followBase, hardware.devices, hardware.uprights[hub.base ?? 'base']], (hub, index) => alignToBase(profileOn[index], settings.followBase ? devicesOf(hub, hardware.devices) : [], hardware.uprights[hub.base ?? 'base'] ?? null));
  const viewOn = useEach(alignedOn, (aligned, index) => [aligned, pageOn[index], themes, (index === focus ? tried : undefined) ?? nightTheme], (aligned, index) => withTheme(viewPage(aligned, pageOn[index]), pageOn[index], themes, (index === focus ? tried : undefined) ?? nightTheme));
  const [shown, view] = [alignedOn[focus], viewOn[focus]];
  const theme = themeBy(themes, themeId(profile, pageId));
  /** The theme that the lights of the open page come from. */
  const lighting = partOwner(theme, themeBy(themes, profile.theme), 'lights');
  /** For the actions that change the light: they come without a base. */
  const mainLighting = partOwner(themeBy(themes, themeId(main, pageOn[0])), themeBy(themes, main.theme), 'lights');
  const nameOfPage = (own: Profile, id: string) => {
    const place = findPlace(profiles, id);
    return !place ? pageName(own, id) : profiles.length > 1 ? `${pageRoute(place.profile, place.pageId)} (${place.profile.name})` : pageRoute(place.profile, place.pageId);
  };
  const namesFor = (own: Profile): NameLookup => (type, id) => type === 'page' ? nameOfPage(own, id) : (type === 'macro' ? macros : profiles).find((item) => item.id === id)?.name;
  const names = namesFor(profile);
  const decksOf = (views: Profile[]): Deck[] => hubs.map((hub, index) => ({ hub, view: views[index], pageId: pageOn[index], names: namesFor(profileOn[index]) }));
  /** The base where something was asked for. Without a control it was in the window. */
  const whereIs = (control: string | null) => control === null ? undefined : spotOf(decksOf(viewOn), control);

  const uses = useMemo(() => countUses(profiles, macros, rules), [profiles, macros, rules]);
  const obs = useObs(settings.obs, notify);
  const home = useHome(settings.home, useMemo(() => usedEntities(profiles, macros, rules), [profiles, macros, rules]), notify);
  const spotify = useSpotify(settings.spotify.clientId, notify);
  const twitch = useTwitch(twitchApp(settings.twitch.clientId), notify);
  const streamlabs = useStreamlabs(settings.streamlabs.enabled, notify);
  const claude = useClaude(notify);
  const assistant = useAssistant(claude.account, claude.others, settings.claude.provider, notify);
  const readyAi = PROVIDERS.filter((id) => id === 'claude' ? claude.setup.installed : claude.others.setups.some((other) => other.provider === id && canTalk(other)));
  const codexLimits = useMemo(() => usesAction(profiles, (action) => limitOf(action) === 'codex'), [profiles]);
  useEffect(() => { if (inDesktopApp()) watchLimits(codexLimits).catch((error) => notify(errorText(error))); }, [codexLimits, notify]);
  const api = useApi(settings.api, macros, notify);
  const clips = useClips((uses.clips ?? 0) > 0, notify);
  /** Open windows and copied things take the keys for a while. */
  const sheet = useSheet(viewOn, places, (control) => {
    const spot = whereIs(control);
    const wanted = spot?.deck ?? focus;
    // A base without keys shows its list on another one.
    const hub = hubs[wanted].seats.keys.some((seat) => seat !== null) ? wanted : Math.max(0, hubs.findIndex(({ seats }) => seats.keys.some((seat) => seat !== null)));
    const module = spot && spot.deck === hub && spot.control.startsWith('button-') ? moduleWith(spot.control) : hubs[hub].seats.keys.findIndex((seat) => seat !== null) > 0 ? `keys.${hubs[hub].seats.keys.findIndex((seat) => seat !== null) + 1}` : 'keys';
    return { hub, module };
  }, clips, notify);
  /** Every knob has here only the function that it turns now. */
  const knobs = useKnobTurns(decksOf(sheet.views), hardware.live, settings.momentStyle, notify);
  const several = hubs.length > 1;
  /** An empty key can be held to keep a place on it, unless a list has taken the keys. */
  const keeping = useEach(knobs.views, (item, index) => [item, hubs[index], settings.keepPlace && sheet.open?.hub !== index], (item, index) => settings.keepPlace && sheet.open?.hub !== index ? withKeeping(item, screensOf(hubs[index]).filter((control) => control.startsWith('button-'))) : item);
  const inputs = useStableDesk(decksOf(keeping));
  const lastTurn = useRef(0);
  /** The dial tells for a moment which page has been turned to. */
  const [turnedPage, setTurnedPage] = useState<{ hub: number; id: string; count: number }>();
  useEffect(() => {
    if (!turnedPage) return;
    const timeout = window.setTimeout(() => setTurnedPage(undefined), PAGE_NOTICE);
    return () => window.clearTimeout(timeout);
  }, [turnedPage]);
  const { failed, switched } = useActions(inputs, Math.max(1, ...hubs.flatMap(({ seats }) => seats.knobs.map((seat) => (seat ?? 0) + 1))), (control) => {
    const spot = whereIs(control);
    return !spot ? controlName(control) : several ? `${hubTitle(hubs[spot.deck], spot.deck)}, ${controlName(spot.control)}` : controlName(spot.control);
  }, macros, settings, (id, control) => {
    if (profiles.some((item) => item.id === id)) showProfile(whereIs(control)?.deck ?? 0, id);
    else notify(t('Nie ma już profilu wybranego w tej akcji.'));
  }, (target, control) => {
    if (isTurned(target, control) && Date.now() - lastTurn.current < PAGE_PAUSE) return;
    lastTurn.current = Date.now();
    if (sheet.onPage(target, control)) return;
    const hub = whereIs(control)?.deck ?? 0;
    if (target.startsWith('at-') && targetPage(profileOn[hub], pageOn[hub], target) === pageOn[hub]) return;
    const place = findPlace(profiles, target);
    if (place) { showProfile(hub, place.profile.id, place.pageId); return; }
    const id = targetPage(profileOn[hub], pageOn[hub], target);
    if (id) {
      if (sheet.open?.hub === hub) sheet.open.close();
      setPageOn(hub, profileOn[hub].id, id);
      if (isTurned(target, control) || target.startsWith('at-')) setTurnedPage((old) => ({ hub, id, count: (old?.count ?? 0) + 1 }));
    }
    else notify(t('Nie ma już strony wybranej w tej akcji.'));
  }, setDialStates, setRunningMacros, notify);
  /** Keys that show their other side. The one that is edited shows it as well. */
  const [editedSide, setEditedSide] = useState<string>();
  const sides = useOtherSide(decksOf(knobs.views), notify);
  const sidesOn = sides.map((controls, index) => index === focus && editedSide && !controls.includes(editedSide) ? [...controls, editedSide] : controls);
  const own = useEach(knobs.views, (item, index) => [item, switched, hubs, sidesOn[index].join()], (item, index) => turnedOver(withSwitched(item, switched.flatMap((one) => { const spot = whereIs(one.control); return spot?.deck === index ? [{ ...one, control: spot.control }] : []; })), sidesOn[index]));
  /** Its dial shows what has just happened. It does not move to another base while something is being chosen there. */
  const choosing = useRef<string | undefined>(undefined);
  const chosenNews = hubs.findIndex(({ unit }) => unit === settings.newsHub);
  const keptNews = hubs.findIndex((hub) => dialsOf(hub).some(({ name }) => name === choosing.current));
  const news = newsDial(hubs, keptNews >= 0 ? keptNews : chosenNews >= 0 ? chosenNews : touched);
  const newsTurn = turnOf(alignedOn[news.hub], moduleWith(news.control));
  /** What the screens show now. */
  const { shown: screensOn, lentFace } = useHelp(own, hubs, newsTurn, names, hardware.live, levels, settings.momentStyle, notify);
  const away = useAway(useCallback(() => notify(t('Mikrofon nadal jest wyciszony.')), [notify]), notify);
  const whatsapp = useWhatsAppWatch();
  const { leaving, title: leavingTitle, picker: leavingPicker, stay } = useLeaving(newsTurn, notify);
  const tabPicker = useTabPicker(newsTurn, notify);
  const { crank, picker: crankPicker } = useCrank(newsTurn, notify);
  const screens = screensOn[focus];
  const decks = decksOf(screensOn).map((deck, index) => ({ ...deck, place: places[index] }));
  const desk = useStableDesk(decks);
  /** The state comes later than the screens that need it, so it is kept from the last time. */
  const [talks, setTalks] = useState(false);
  const nextKey = useNextKey(settings.nextKey, decks, profileOn.map(({ id }) => id), talks, front);
  const everything = useDisplays(profiles, decks, desk, news.name, dialStates, { obs, home, spotify, twitch, streamlabs, claude: claude.state }, failed, settings, away, whatsapp.watched, { showsSaver, testFaces, leaving, crank, look: useDeskLook(clips, notify), clips: useClipSaves(notify), next: nextKey && globalOf(hubs[nextKey.hub], nextKey.control) }, front, notify);
  const inCall = Boolean(everything.computer?.call);
  useEffect(() => setTalks(inCall), [inCall]);
  useDeskPictures(desk, dialStates, everything.dark, notify);
  const unread = everything.computer?.unread ?? null;
  const chats = useMemo(() => ({ unread, watch: whatsapp.watch }), [unread, whatsapp.watch]);
  const moved = useVolumeNotice(decks, hardware.live, settings.volumeNotice, settings.momentStyle, everything.player, notify);
  const camera = useCameraNotice(decks, news.hub, settings.momentStyle, notify);
  const playlists = usePlaylistPicker(newsTurn, spotify, notify);
  const prompts = usePromptPicker(claude.state, newsTurn, notify);
  const picker = crankPicker.open ? crankPicker : prompts.open ? prompts : tabPicker.open ? tabPicker : playlists;
  const question = useClaudeQuestion(claude.state.question, newsTurn, notify);
  const moment = useMoments(settings.help, settings.momentStyle, everything, claude.state, news.name, newsTurn, leavingPicker.open ? leavingPicker : question.open ? question : picker, notify);
  choosing.current = leavingPicker.open || question.open || picker.open ? news.name : undefined;
  /** Shown on the dials instead of their own screens. What is moved on a base is told by the dial of that base. */
  const notices: Record<string, Face> = {};
  if (moment) notices[news.name] = moment;
  for (const told of [camera, moved, knobs.notice, turnedPage && hubs[turnedPage.hub] ? { hub: turnedPage.hub, face: pageFace(profileOn[turnedPage.hub], turnedPage.id) } : undefined]) {
    if (!told) continue;
    const { hub, control, name } = newsDial(hubs, dialsOf(hubs[told.hub]).length ? told.hub : news.hub);
    notices[name] = { ...told.face, turn: turnOf(alignedOn[hub], moduleWith(control)) };
  }
  const urgent = leavingPicker.face ?? question.face ?? crankPicker.face ?? picker.face ?? lentFace;
  if (urgent) notices[news.name] = urgent;
  /** What the window shows of all this. */
  const displays = { ...everything, live: (control: string, state?: DialState) => everything.live(globalOf(hubs[focus], control) ?? '', state ?? stateOf(dialStates, globalOf(hubs[focus], control) ?? '')), cover: everything.cover && { ...everything.cover, faces: pickLocal(hubs, focus, everything.cover.faces) } };
  const localHardware: Hardware = { ...hardware, devices: devicesOf(hubs[focus], hardware.devices), live: pickLocal(hubs, focus, hardware.live), upright: hardware.uprights[hubs[focus].base ?? 'base'] ?? null };
  /** The preview has the same lights as the modules. */
  const preview = useMemo(() => ({ ...screens, lights: lightsNow(everything.cover ? everything.cover.lights(screens.lights) : screens.lights, levels, everything.warning) }), [screens, levels, everything.warning, everything.cover]);
  useOutputs(decks, dialStates, everything, levels, notices, settings.pageMotion, pointed, notify);
  useEffect(() => { if (pointed === undefined) return; const timeout = window.setTimeout(() => setPointed(undefined), POINT_TIME); return () => window.clearTimeout(timeout); }, [pointed]);
  useEffect(() => { if (inDesktopApp()) readProblems().then(({ crashed }) => { if (crashed) setToast({ text: t('Poprzednio program przestał działać. Zgłoszenie pomoże to naprawić.'), report: true }); }, () => {}); }, []);
  // The page may have been loaded again in the middle of a test.
  useEffect(() => { if (inDesktopApp()) void setModuleTest(false); }, []);
  useEffect(() => { if (inDesktopApp()) void setFaderThreshold(settings.faderThreshold); }, [settings.faderThreshold]);
  useEffect(() => { if (page !== 'settings') setTesting(false); }, [page]);
  useEffect(() => { if (inDesktopApp()) void setSparingMotion(settings.sparingMotion); }, [settings.sparingMotion]);
  useEffect(() => { if (inDesktopApp()) void setHalfDay(settings.halfDayClock); }, [settings.halfDayClock]);
  const { explaining, closeExplanation } = useBackground(profiles, main.id, settings, notify);
  const changeSettings = (next: Settings) => { setSettings(next); saveSettings(next); };
  const moveAssistant = useRef<Parameters<typeof subscribeAssistant>[0]>(() => {});
  moveAssistant.current = ({ provider, ...move }) => {
    const chosen = provider ?? (move.by === null && move.to === null ? settings.claude.provider : nextProvider(settings.claude.provider, readyAi, move));
    const opens = move.by === null && move.to === null;
    // During an answer its conversation stays.
    if ((chosen !== settings.claude.provider && !assistant.busy) || (opens && !settings.claude.assistant)) changeSettings({ ...settings, claude: { ...settings.claude, assistant: settings.claude.assistant || opens, provider: assistant.busy ? settings.claude.provider : chosen } });
    if (opens) setTalking(true);
  };
  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribeAssistant((move) => moveAssistant.current(move));
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [notify]);
  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribeAutoProfiles((on) => setSettings((old) => { const next = { ...old, autoProfiles: on ?? !old.autoProfiles }; saveSettings(next); return next; }));
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [notify]);
  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribeNightMode((on) => setSettings((old) => { const next = { ...old, night: setNight(old.night, on, Date.now()) }; saveSettings(next); return next; }));
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [notify]);
  /** Only a text on a screen needs the name of the program. */
  const namesFront = useMemo(() => liveNames([...Object.values(desk.looks)].flatMap(({ label, on, when }) => [label, on?.label, ...(when ?? []).map((item) => item.look.label)])).includes('app') || Object.values(desk.looks).some(({ when }) => when?.some((item) => item.if.type === 'front')), [desk.looks]);
  useProgramProfiles(profiles, { activeId: main.id, page: pageOn[0] }, (place) => {
    if (place.activeId !== main.id) activate(place.activeId);
    // A base with a profile of its own keeps it.
    hubs.forEach((_, index) => { if (!ownProfile(index)) setPageOn(index, place.activeId, place.page); });
  }, !settings.autoProfiles, inCall, namesFront || settings.nextKey ? setFront : undefined, notify);
  const backups = useBackups({ profiles, activeId: main.id, macros, rules, themes }, notify);
  const shareable = useMemo(() => ({ profiles, macros, themes }), [profiles, macros, themes]);
  const common = useMemo(() => ({ settings, rules }), [settings, rules]);
  const shared = useShared(shareable, common, (next, renamed) => {
    replace({ ...next, activeId: [renamed[activeId], activeId].find((id) => next.profiles.some((item) => item.id === id)) ?? next.profiles[0].id });
    if (Object.keys(renamed).length) changeHubs((list) => list.map((item) => item.profileId && renamed[item.profileId] ? { ...item, profileId: renamed[item.profileId] } : item));
  }, (next) => {
    if (next.rules) replace({ rules: next.rules });
    if (next.settings) changeSettings(next.settings);
  }, backups.make, notify);
  const updates = useUpdates(settings.checkUpdates, backups, notify);
  // Without anybody at the modules a question goes straight to the window of Claude.
  const works = (id: string) => hardware.devices.some((device) => kindOfModule(device.id) === id && device.state === 'ready');
  const answers = !everything.dark && !away && (works('dial') || (works('keys') && Object.values(desk.bindings).some((own) => Object.values(own).some((action) => action?.type === 'claudeAnswer'))));
  useClaudeTools({ profiles, activeId: main.id, macros, rules, devices: hardware.devices }, { ready: answers, tools: settings.claude.profiles, commands: answers && works('dial') && settings.claude.commands }, ({ message, ...change }) => commit(change, { message, trial: true }), notify);
  const ruleLive = useRules(rules, names, notify);

  useEffect(() => {
    if (!toast || toast.trial) return;
    // A message that nobody could see waits for the window.
    let left = toast.report ? 20 : 6;
    const interval = window.setInterval(() => { if (isSeen()) left -= 1; if (left <= 0) setToast(null); }, 1000);
    return () => window.clearInterval(interval);
  }, [toast]);

  const undoRef = useRef(undo);
  undoRef.current = undo;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setArranging(false);
      if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f') { event.preventDefault(); if (!document.querySelector('dialog[open]')) setFinding(true); return; }
      const typing = event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLInputElement && event.target.type !== 'range');
      if (event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === 'z' && !typing) { event.preventDefault(); undoRef.current(); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const editProfile: EditProfile = (change, options) => commit({ profiles: profiles.map((item) => item.id === profile.id ? change(item) : item), ...(options.macros ? { macros: options.macros } : {}) }, options);
  const editView: EditProfile = (change, options) => {
    const changed = { ...withoutTheme(storePage(shown, pageId, change(view))), orientation: profile.orientation, turns: undefined };
    const kept = pruneFolders(changed, openedElsewhere(profile.id, options.macros ?? macros, rules));
    const removed = changed.pages.find((item) => !kept.pages.includes(item) && !kept.pages.some((other) => other.id === item.id));
    editProfile(() => kept, removed ? { ...options, message: t('Usunięto folder z zawartością: {0}', removed.name || 'Folder') } : options);
  };
  const keepPlace = useRef<Parameters<typeof subscribeKeepPlace>[0]>(() => {});
  keepPlace.current = (control, place) => {
    const spot = whereIs(control);
    if (!spot) return;
    const owner = profileOn[spot.deck];
    const action = keptAction(place);
    const kept = keepOn(owner, pageOn[spot.deck], spot.control, action);
    if (kept) commit({ profiles: profiles.map((item) => item.id === owner.id ? kept : item) }, { message: t('Zapamiętano: {0} ({1})', action.name ?? actionTitle(action), controlName(spot.control)) });
  };
  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribeKeepPlace((control, place) => keepPlace.current(control, place));
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [notify]);
  useModuleActions(viewOn[0].lights, (change) => setSettings((old) => { const next = change(old); saveSettings(next); return next; }),
    (change) => commit({ themes: themes.map((item) => item.id === mainLighting.id ? { ...item, lights: change(item.lights) } : item) }, { group: `lights:${mainLighting.id}` }), notify);
  /** The profile does not have to be the active one. */
  const changeProfile = (id: string, change: Partial<Profile>, message: string) => commit({ profiles: profiles.map((item) => item.id === id ? { ...item, ...change } : item) }, { message });
  const addProfile = (added: Profile, message: string) => { commit({ profiles: [...profiles, added], ...(ownProfile(focus) ? {} : { activeId: added.id }) }, { message }); if (ownProfile(focus)) showProfile(focus, added.id); };

  const go = (place: Place) => {
    setFinding(false);
    if (place.report) { setReporting(true); return; }
    setArranging(false);
    setPage(place.page);
    if (place.profileId) {
      showProfile(focus, place.profileId, place.pageId ?? ROOT_PAGE);
    }
    if (place.macroId) setMacroId(place.macroId);
    setStart(({ count }) => ({ count: count + 1, place: place.action ? { ...place, ...controlFor(place.action) } : place }));
    const { text } = place;
    if (text) window.setTimeout(() => showText(text), 80);
  };
  const showHub = (index: number) => { setTried(undefined); setFocused(hubs[index].unit); };
  const stage = { profile: view, screens: preview, names, hardware: localHardware, dialStates: pickLocal(hubs, focus, dialStates), displays, notices: pickLocal(hubs, focus, notices), sheet: sheet.open?.hub === focus ? sheet.open : undefined,
    /** Where a control of the hardware is, for the window. */
    locate: (control: string) => { const spot = whereIs(control); return spot && { hub: spot.deck, control: spot.control }; }, focus, onHub: showHub };
  const openLook = (look: LookPlace) => go({ page: 'look', look });
  const nav = NAV.find(([id]) => id === page)!;
  const withPages = page === 'studio' || page === 'look';

  return (
    <ObsContext.Provider value={obs}><HomeContext.Provider value={home}><SpotifyContext.Provider value={spotify}><TwitchContext.Provider value={twitch}><StreamlabsContext.Provider value={streamlabs}><ClaudeContext.Provider value={claude}><WhatsAppContext.Provider value={chats}><UsesContext.Provider value={uses}><div className="app">
      <nav className="rail" aria-label={t('Menu główne')}>
        <BrandMark />
        {NAV.map(([id, name, Icon]) => <Fragment key={id}>{id === 'settings' && <button className="report" data-field="report" onClick={() => setReporting(true)}><MessageSquareWarning size={22} strokeWidth={1.7} />{t('Zgłoś')}</button>}<button aria-current={page === id ? 'page' : undefined} onClick={() => { setPage(id); setArranging(false); setStart(({ count }) => ({ count: count + 1 })); }}><Icon size={22} strokeWidth={1.7} />{t(name)}{id === 'settings' && updates.found && <i className="news" title={t('Wersja {0} jest gotowa', updates.found.version)} />}</button></Fragment>)}
      </nav>
      <header className="topbar">
        {withPages ? <>{several && <HubMenu hubs={hubs} focus={focus} setup={setupOf(focus)} newsOn={settings.newsHub} onFocus={showHub} onPoint={() => setPointed(hubs[focus].unit)}
          onName={(name) => changeHubs((list) => list.map(({ name: _, ...item }) => item.unit === hubs[focus].unit ? { ...item, ...(name ? { name } : {}) } : { ...item, ...(_ ? { name: _ } : {}) }))}
          onSame={(same) => { setPageOn(focus, same ? main.id : profile.id, pageId); changeHubs((list) => list.map(({ profileId, ...item }) => item.unit !== hubs[focus].unit ? { ...item, ...(profileId === undefined ? {} : { profileId }) } : { ...item, ...(same ? {} : { profileId: profile.id }) })); }}
          onNews={(newsHub) => changeSettings({ ...settings, newsHub })} />}<ProfileMenu profiles={profiles} active={profile} onActivate={(id) => showProfile(focus, id)}
          onAdd={(name) => addProfile({ ...newProfile(`profile-${Date.now()}`, name), theme: profile.theme, homeTheme: profile.homeTheme, screens: profile.screens, group: profile.group }, t('Dodano profil: {0}', name))}
            notify={notify} onReady={(set, name, game) => {
          const added = { ...programProfile(set, `profile-${Date.now()}`, profile, profiles, game), name };
          addProfile(added, added.programs.length ? game ? t('Dodano profil: {0}. Włączy się razem z grą.', name) : t('Dodano profil: {0}. Włączy się razem z programem.', name) : !set.exes.length ? t('Dodano profil: {0}. Nie wiadomo, który plik uruchamia tę grę, więc profil włączysz ręcznie.', name) : t('Dodano profil: {0}. Ten program ma już swój profil, więc nowy włączysz ręcznie.', name));
        }}
          onInstalled={(chosen) => {
            const added = chosen.reduce<Profile[]>((all, { set, game }, index) => [...all, { ...programProfile(set, `profile-${Date.now()}-${index}`, profile, [...profiles, ...all], game), name: freeName(nameOf(set), [...profiles, ...all].map((item) => item.name)) }], []);
            commit({ profiles: [...profiles, ...added] }, { message: t('Dodano profile: {0}. Każdy włączy się razem ze swoim programem.', added.map(({ name }) => name).join(', ')) });
          }}
          onFit={(source) => {
            const owned = KINDS.filter((kind) => hubs[focus].seats[kind].some((seat) => seat !== null && hardware.devices.some(({ id, connected }) => connected && id === moduleName(kind, seat))));
            if (!owned.length) { notify(t('Podłącz moduły, żeby dopasować do nich profil.')); return; }
            const { profile: fitted, moved, left } = fitProfile(source, owned);
            const rest = left.length ? ` ${t('Nie ma miejsca na: {0}', left.map((action) => actionTitle(action)).join(', '))}` : '';
            if (!moved.length) notify(`${left.length ? '' : t('Ten profil pasuje już do Twoich modułów.')}${rest}`.trim());
            else commit({ profiles: profiles.map((item) => item.id === source.id ? fitted : item) }, { message: `${t('Dopasowano: {0}', moved.map(movedText).join(', '))}${rest}` });
          }}
        onDuplicate={(source, name) => addProfile({ ...structuredClone(source), id: `profile-${Date.now()}`, name, programs: [], programPages: {}, isDefault: undefined, createdAt: Date.now() }, t('Utworzono kopię: {0}', name))}
        onRename={({ id }, name) => changeProfile(id, { name }, t('Zmieniono nazwę na: {0}', name))}
        onGroup={({ id, name }, group) => changeProfile(id, { group }, group ? t('Przeniesiono do grupy {0}: {1}', group, name) : t('Usunięto z grupy: {0}', name))}
        onDefault={({ id, name }, on) => commit({ profiles: profiles.map((item) => ({ ...item, isDefault: on && item.id === id ? true : undefined })) }, { message: on ? t('Profil domyślny: {0}', name) : t('Nie ma już profilu domyślnego.') })}
          onExport={inDesktopApp() ? (source) => { withAnimations(exportProfile(source, macros, themes), animationsOf([source], usedThemes([source], themes))).then((text) => saveProfilesFile(text, source.name)).then((path) => { if (path) notify(t('Zapisano profil: {0}', path)); }, (error) => notify(errorText(error))); } : undefined}
          onGallery={() => setGallery('profile')}
          onDelete={(removed) => {
          rememberRemoved(removed.id);
          void backups.make('delete');
          const rest = profiles.filter((item) => item.id !== removed.id);
          commit({ profiles: rest, activeId: removed.id === main.id ? rest[0].id : main.id }, { message: t('Usunięto profil: {0}', removed.name) });
        }} />
          <PageTabs profile={profile} profiles={profiles} kept={openedElsewhere(profile.id, macros, rules)} pageId={pageId} onPage={openPage} edit={editProfile} editable={page === 'studio' && !arranging && !stage.sheet} sheet={stage.sheet} /></>
          : <h1>{t(nav[1])}</h1>}
        <span className="spacer" />
        {page === 'studio' && (arranging
          ? <button className="button primary" data-field="arranged" onClick={() => setArranging(false)}><Check size={18} />{t('Gotowe')}</button>
          : <button className="button quiet narrow" data-field="arrange" title={t('Zmień układ')} aria-label={t('Zmień układ')} onClick={() => setArranging(true)}><Move size={18} /><span>{t('Zmień układ')}</span></button>)}
        <button className="find-button narrow" data-field="find" title={t('Szukaj (Ctrl+F)')} aria-label={t('Szukaj (Ctrl+F)')} onClick={() => setFinding(true)}><Search size={18} /><span>{t('Szukaj')}</span><kbd>Ctrl F</kbd></button>
        {settings.claude.assistant && <button className="button quiet narrow" data-field="assistant" title={t('Asystent')} aria-label={t('Asystent')} aria-pressed={talking} onClick={() => setTalking(!talking)}><AiIcon id={settings.claude.provider} size={18} /><span>{t('Asystent')}</span></button>}
        <HardwareButton hardware={hardware} groups={hubs.map((hub, index) => ({ title: several ? hubTitle(hub, index) : undefined, devices: devicesOf(hub, hardware.devices) }))} />
      </header>
      <main>
        {page === 'studio' && <Studio key={start.count} {...stage} onSide={setEditedSide} start={start.place} profiles={profiles} pageId={pageId} onPage={openPage} arranging={arranging} edit={editView} editProfile={editProfile} theme={theme}
          onTheme={(light) => openLook(light ? { edit: 'lights', theme: lighting.id, light } : { edit: 'background', theme: theme.id })}
          onNewTheme={(look) => {
            const added = themeFrom(`theme-${Date.now()}`, freeName(t('Nowy motyw'), themes.map((item) => themeName(item))), look, newTheme('', '', { lights: view.lights }));
            commit({ themes: [...themes, added] }, { message: t('Dodano motyw: {0}', added.name) });
            openLook({ edit: 'keys', theme: added.id });
          }}
          macros={macros} onMacro={(id) => { setMacroId(id); setPage('automation'); }} settings={settings} onSettings={changeSettings} notify={notify} />}
        {page === 'look' && <LookPage onGallery={() => setGallery('theme')} key={start.count} onGo={go} start={start.place?.look} stage={stage} themes={themes} profile={profile} profiles={profiles} pageId={pageId} names={names} onPage={openPage} onShowSaver={setShowsSaver} onTry={setTried} onThemes={commit} editView={editView} editProfile={editProfile} settings={settings} onSettings={changeSettings} notify={notify} />}
        {page === 'automation' && <AutomationPage auto={settings.autoProfiles} onAuto={(on) => changeSettings({ ...settings, autoProfiles: on })} key={start.count} start={start.place} profiles={profiles} activeId={profile.id} macros={macros} running={runningMacros} chosenId={macroId} onChoose={setMacroId} rules={rules} ruleLive={ruleLive} names={names} commit={commit} notify={notify} />}
        {page === 'integrations' && <IntegrationsPage key={start.count} start={start.place?.integration} onFunction={(action) => go({ page: 'studio', action, search: actionName(action) })} onPlaylists={(lists) => {
          const added = withPlaylists(profile, pageId, `page-${Date.now()}`, lists);
          editProfile(() => added.profile, { message: t('Dodano playlisty na nowej stronie: {0}', t('Playlisty')) });
          go({ page: 'studio', profileId: profile.id, pageId: added.pageId });
        }} onClaudeSet={() => {
          const added = withClaudeSet(profile, pageId, `page-${Date.now()}`);
          editProfile(() => added.profile, { message: t('Dodano zestaw na nowej stronie: {0}', 'Claude') });
          go({ page: 'studio', profileId: profile.id, pageId: added.pageId });
        }} onObsSet={() => {
          const added = withObsSet(profile, pageId, `page-${Date.now()}`, obs);
          editProfile(() => added.profile, { message: t('Dodano zestaw na nowej stronie: {0}', 'OBS') });
          go({ page: 'studio', profileId: profile.id, pageId: added.pageId });
        }} onMusicSet={() => {
          const added = withMusicSet(profile, pageId, `page-${Date.now()}`);
          editProfile(() => added.profile, { message: added.pageId === pageId ? t('Dodano zestaw muzyczny') : t('Dodano zestaw muzyczny na nowej stronie: {0}', t('Muzyka')) });
          go({ page: 'studio', profileId: profile.id, pageId: added.pageId });
        }} api={api} macros={macros} profiles={profiles} settings={settings} onSettings={changeSettings} notify={notify} />}
        {page === 'settings' && testing && <ModuleTest stage={{ ...stage, onFaces: (faces) => setTestFaces(faces && toGlobal(hubs[focus], faces)) }} onClose={() => setTesting(false)} notify={notify} />}
        {page === 'settings' && !testing && <SettingsPage baseOf={({ id, unit, hub }) => { const index = several ? hubs.findIndex((item) => item.unit === (id.startsWith('base') ? unit : hub)) : -1; return index < 0 ? undefined : hubTitle(hubs[index], index); }} onTest={() => setTesting(true)} settings={settings} onSettings={changeSettings} hardware={hardware} notify={notify} profiles={profiles} macros={macros} rules={rules} themes={themes} backups={backups} updates={updates} shared={shared}
          onRestore={(stored, message) => { void backups.make('restore'); commit(stored, { message }); }}
          onImport={(added) => { void backups.make('import'); commit({ profiles: [...profiles, ...added.profiles], activeId: added.profiles[0].id, macros: [...macros, ...added.macros], rules: [...rules, ...added.rules], themes: [...themes, ...added.themes] },
            { message: `${t('Wczytano profile: {0}', added.profiles.map(({ name }) => name).join(', '))}${added.rules.length ? ` ${t('Wczytane reguły są wyłączone. Włączysz je w zakładce Automatyzacje.')}` : ''}` }); }} />}
      </main>
      {settings.claude.assistant && talking && <Assistant talk={assistant} account={claude.account} others={claude.others} provider={settings.claude.provider} ready={readyAi} onProvider={(provider) => changeSettings({ ...settings, claude: { ...settings.claude, provider } })} onClose={() => setTalking(false)} />}
      {finding && <FindDialog profiles={[profile, ...profiles.filter((item) => item !== profile)]} macros={macros} rules={rules} names={names} onPick={go} onClose={() => setFinding(false)} />}
      {gallery && <GalleryDialog kind={gallery} {...{ profiles: [profile, ...profiles.filter((item) => item !== profile)], macros, themes, notify }} onClose={() => setGallery(null)}
        onProfiles={(added) => { void backups.make('import'); commit({ profiles: [...profiles, ...added.profiles], activeId: added.profiles[0].id, macros: [...macros, ...added.macros], themes: [...themes, ...added.themes] }, { message: t('Dodano z galerii: {0}. Jeśli nie masz wszystkich modułów, wybierz „Dopasuj do modułów” w opcjach profilu.', added.profiles[0].name) }); }}
        onTheme={(added) => commit({ themes: [...themes, ...added.themes] }, { message: added.themes.length ? t('Wczytano motyw: {0}', added.themes[0].name) : t('Ten motyw już tu jest.') })} />}
      {reporting && <ReportDialog devices={hardware.devices} notify={notify} onClose={() => setReporting(false)} />}
      {explaining && <CloseDialog onCancel={closeExplanation} onAccept={() => {
        closeExplanation();
        changeSettings({ ...settings, backgroundExplained: true });
        hideWindow().catch((error) => notify(errorText(error)));
      }} />}
      {leaving ? <div className="toast" role="alert" data-field="leaving"><span>{t('{0}: zostało {1} s', leavingTitle, leaving.left)}</span><button className="keep" onClick={stay}>{t('Anuluj')}</button></div>
        : toast && <div className="toast" role="status"><span>{toast.text}</span>{toast.undo && <button onClick={undo}>{t('Cofnij')}</button>}{toast.report && <button onClick={() => { setToast(null); setReporting(true); }}>{t('Zgłoś')}</button>}{toast.trial && <button className="keep" onClick={keep}>{t('Zostaw')}</button>}</div>}
    </div></UsesContext.Provider></WhatsAppContext.Provider></ClaudeContext.Provider></StreamlabsContext.Provider></TwitchContext.Provider></SpotifyContext.Provider></HomeContext.Provider></ObsContext.Provider>
  );
}

/** Every control of every base under the name that the hardware uses. */
const useStableDesk = (decks: Deck[]): Profile => { const desk = useRef<{ key: unknown[]; made: Profile } | null>(null); const key = decks.flatMap(({ hub, view }) => [hub, view]); if (!desk.current || desk.current.key.length !== key.length || key.some((item, index) => item !== desk.current!.key[index])) desk.current = { key, made: deskOf(decks) }; return desk.current.made; };

/** Shown once, so that the application does not seem to be gone. */
function CloseDialog({ onCancel, onAccept }: { onCancel: () => void; onAccept: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog className="dialog" ref={ref} onClose={onCancel} aria-labelledby="close-title">
      <h2 id="close-title">{t('MasterHUB X będzie działać w tle')}</h2>
      <p>{t('Przyciski, wskaźniki i minutniki działają dalej. Ikonę znajdziesz przy zegarze, czasem pod strzałką. Kliknij ją, żeby otworzyć okno, albo kliknij prawym przyciskiem i wybierz Zakończ.')}</p>
      <p className="hint">{t('Możesz to zmienić w Ustawieniach.')}</p>
      <div className="dialog-buttons"><button className="button field-button" onClick={onCancel}>{t('Anuluj')}</button><button className="button primary" autoFocus onClick={onAccept}>{t('Rozumiem, zamknij okno')}</button></div>
    </dialog>
  );
}

function HardwareButton({ hardware, groups }: { hardware: AllHardware; groups: { title?: string; devices: DeviceStatus[] }[] }) {
  const menu = useMenu();
  const { phase, devices } = hardware;
  if (!hardware.desktop) return <span className="hardware-state"><i className="dot" />{t('Podgląd bez sprzętu')}</span>;
  if (phase === 'starting' || phase === 'connecting') return <span className="hardware-state"><i className="dot busy" />{phase === 'starting' ? t('Uruchamianie…') : t('Łączenie…')}</span>;
  if (phase === 'off') return <button className="button primary" onClick={() => void hardware.connect()}><Power size={18} />{t('Połącz sprzęt')}</button>;

  const supported = devices.filter((device) => device.supported);
  const ready = supported.filter((device) => device.state === 'ready').length;
  const problem = supported.some((device) => device.state === 'error');
  const [tone, text] = problem ? ['warn', t('Moduł wymaga uwagi')]
    : supported.some((device) => device.state === 'initializing') ? ['busy', t('Uruchamianie modułów…')]
      : ready === 0 ? ['', t('Brak modułów')] : ['ok', t('Sprzęt połączony')];
  return (
    <div className="menu-anchor right" ref={menu.ref}>
      <button className="button quiet hardware-state" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}><i className={`dot ${tone}`} />{text}</button>
      {menu.open && <div className="menu modules-menu">
        {groups.map(({ title, devices }, index) => <Fragment key={index}>{title && <h3>{title}</h3>}{devices.map((device) => {
          const label = deviceStateLabel(device);
          const color = device.state === 'error' ? 'warn' : device.state === 'initializing' ? 'busy' : device.connected ? 'ok' : '';
          return <div className={`module-state ${device.connected ? '' : 'off'}`} key={device.id} title={localize(device.detail)}><i className={`dot ${color}`} /><span>{device.label}</span>{color !== 'ok' && <small>{label}</small>}</div>;
        })}</Fragment>)}
        <hr />
        <button onClick={() => { menu.setOpen(false); void hardware.disconnect(); }}><Power size={18} />{t('Rozłącz sprzęt')}</button>
      </div>}
    </div>
  );
}
