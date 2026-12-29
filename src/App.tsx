import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Blocks, Check, Move, Palette, Power, Search, Settings as SettingsIcon, SlidersVertical, Workflow, type LucideIcon } from 'lucide-react';
import { Assistant, useAssistant } from './Assistant';
import { AutomationPage } from './AutomationPage';
import type { DialState } from './dialMenu';
import { BrandMark, IntegrationIcon } from './icons';
import { ROOT_PAGE, findPlace, openedElsewhere, pageName, pageRoute, pruneFolders, storePage, targetPage, viewPage } from './keyPages';
import { alignToBase, turnOf } from './orientation';
import { liveNames } from './liveText';
import { actionName, deviceStateLabel, type NameLookup } from './model';
import { IntegrationsPage } from './IntegrationsPage';
import { SettingsPage } from './pages';
import { withClaudeSet, withMusicSet, withObsSet, withPlaylists } from './musicSet';
import { programProfile } from './programSets';
import { PageTabs } from './PageTabs';
import { ProfileMenu } from './ProfileMenu';
import { useUpdates } from './useUpdates';
import { UsesContext, countUses } from './actionOrder';
import { usedEntities } from './home';
import { ClaudeContext, useClaude, useClaudeTools } from './useClaude';
import { useCrank } from './useCrank';
import { useClips, useDeskLook, useDeskPictures, useSheet } from './useDesk';
import { useLeaving } from './useLeaving';
import { useClaudeQuestion } from './useClaudeQuestion';
import { useWhatsAppWatch, WhatsAppContext } from './useSurroundings';
import { HomeContext, useHome } from './useHome';
import { ObsContext, useObs } from './useObs';
import { SpotifyContext, useSpotify } from './useSpotify';
import { withAnimations } from './animations';
import { animationsOf, brokenFiles, exportProfile, loadMacros, loadProfiles, loadRules, loadSettings, newProfile, onDataError, saveMacros, saveProfiles, saveRules, saveSettings, saveThemes, usedThemes, type Settings } from './storage';
import { Studio, controlFor } from './Studio';
import { newTheme, partOwner, themeBy, themeFrom, themeId, themeName, withTheme, withoutTheme } from './themes';
import { FindDialog, showText } from './FindDialog';
import type { LookPlace, Place } from './find';
import { freeName } from './names';
import { LookPage } from './LookPage';
import type { EditProfile, Macro, PageId, Profile, Rule, Theme } from './types';
import { useMenu } from './ui';
import { lightsNow } from './moduleLights';
import { hideWindow, inDesktopApp, saveProfilesFile, setHalfDay, setModuleTest, setSparingMotion, subscribeAutoProfiles, tidyAnimations } from './lib';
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
import { useRules } from './useRules';
import { useVolumeNotice } from './useVolumeNotice';
import { useAway, useHelp } from './useHelp';
import { useMoments } from './useMoments';
import { usePlaylistPicker } from './usePlaylists';
import { usePromptPicker } from './usePromptPicker';
import { useHardware, type Hardware } from './useHardware';
import { errorText, localize, setLanguage, t } from './i18n';

const NAV: [PageId, string, LucideIcon][] = [
  ['studio', 'Studio', SlidersVertical], ['look', 'Wygląd i oświetlenie', Palette], ['automation', 'Automatyzacje', Workflow], ['integrations', 'Integracje', Blocks], ['settings', 'Ustawienia', SettingsIcon],
];
const UNDO_LIMIT = 50;

interface Workspace {
  profiles: Profile[];
  activeId: string;
  macros: Macro[];
  rules: Rule[];
  /** The looks that all profiles can use. */
  themes: Theme[];
}

interface Toast {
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
  return { ...workspace, commit, undo, keep, activate };
}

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
  /** Where the search has led. Every use of it opens the page anew. */
  const [start, setStart] = useState<{ count: number; place?: Place }>({ count: 0 });
  const [opened, setOpened] = useState({ profileId: '', pageId: ROOT_PAGE });
  const [toast, setToast] = useState<Toast | null>(null);
  const [macroId, setMacroId] = useState('');
  /** The program that the user works with, while a screen shows its name. */
  const [front, setFront] = useState<string>();
  const [runningMacros, setRunningMacros] = useState<string[]>([]);
  const [dialState, setDialState] = useState<DialState>({ index: 0, active: false });
  const notify = useCallback((text: string) => setToast({ text }), []);
  const hardware = useHardware(notify, settings.autoConnect);
  const { profiles, activeId, macros, rules, themes, commit, undo, keep, activate } = useWorkspace(setToast);
  const profile = profiles.find((item) => item.id === activeId) ?? profiles[0];

  // Every profile starts on its first page.
  const pageId = opened.profileId === profile.id && profile.pages.some((item) => item.id === opened.pageId) ? opened.pageId : ROOT_PAGE;
  const openPage = (id: string) => setOpened({ profileId: profile.id, pageId: id });
  /** The screens may match the real position of the base and of each module. The profile keeps its own setting. */
  const shown = useMemo(() => alignToBase(profile, settings.followBase ? hardware.devices : [], hardware.upright), [profile, settings.followBase, hardware.devices, hardware.upright]);
  const view = useMemo(() => withTheme(viewPage(shown, pageId), pageId, themes, tried), [shown, pageId, themes, tried]);
  const theme = themeBy(themes, themeId(profile, pageId));
  /** The theme that the lights of the open page come from. */
  const lighting = partOwner(theme, themeBy(themes, profile.theme), 'lights');
  const nameOfPage = (id: string) => {
    const place = findPlace(profiles, id);
    return !place ? pageName(profile, id) : profiles.length > 1 ? `${pageRoute(place.profile, place.pageId)} (${place.profile.name})` : pageRoute(place.profile, place.pageId);
  };
  const names: NameLookup = (type, id) => type === 'page' ? nameOfPage(id) : (type === 'macro' ? macros : profiles).find((item) => item.id === id)?.name;

  const uses = useMemo(() => countUses(profiles, macros, rules), [profiles, macros, rules]);
  const obs = useObs(settings.obs, notify);
  const home = useHome(settings.home, useMemo(() => usedEntities(profiles, macros, rules), [profiles, macros, rules]), notify);
  const spotify = useSpotify(settings.spotify.clientId, notify);
  const claude = useClaude(notify);
  const assistant = useAssistant(claude.account, notify);
  const api = useApi(settings.api, macros, notify);
  const clips = useClips((uses.clips ?? 0) > 0, notify);
  /** Open windows and copied things take the keys for a while. */
  const sheet = useSheet(view, `${profile.id}/${pageId}`, clips, notify);
  /** Every knob has here only the function that it turns now. */
  const knobs = useKnobTurns(sheet.view, names, hardware.live, settings.momentStyle, notify);
  const { failed, switched } = useActions(knobs.view, macros, settings, (id) => {
    if (profiles.some((item) => item.id === id)) activate(id);
    else notify(t('Nie ma już profilu wybranego w tej akcji.'));
  }, (target) => {
    if (sheet.onPage(target)) return;
    const place = findPlace(profiles, target);
    if (place) {
      if (place.profile.id !== profile.id) activate(place.profile.id);
      setOpened({ profileId: place.profile.id, pageId: place.pageId });
      return;
    }
    const id = targetPage(profile, pageId, target);
    if (id) openPage(id);
    else notify(t('Nie ma już strony wybranej w tej akcji.'));
  }, setDialState, setRunningMacros, notify);
  const own = useMemo(() => withSwitched(knobs.view, switched), [knobs.view, switched]);
  /** What the screens show now. */
  const { shown: screens, lentFace } = useHelp(own, names, hardware.live, settings.modules, settings.momentStyle, notify);
  const away = useAway(useCallback(() => notify(t('Mikrofon nadal jest wyciszony.')), [notify]), notify);
  const whatsapp = useWhatsAppWatch();
  const { leaving, title: leavingTitle, picker: leavingPicker, stay } = useLeaving(turnOf(screens, 'dial'), notify);
  const { crank, picker: crankPicker } = useCrank(turnOf(screens, 'dial'), notify);
  const displays = useDisplays(profiles, screens, pageId, dialState, { obs, home, spotify, claude: claude.state }, failed, settings, away, whatsapp.watched, { showsSaver, testFaces, leaving, crank, look: useDeskLook(clips, notify) }, front, notify);
  useDeskPictures(screens, dialState, displays.dark, notify);
  const unread = displays.computer?.unread ?? null;
  const chats = useMemo(() => ({ unread, watch: whatsapp.watch }), [unread, whatsapp.watch]);
  const moved = useVolumeNotice(screens, names, hardware.live, settings.volumeNotice, settings.momentStyle, displays.song, notify);
  const playlists = usePlaylistPicker(turnOf(screens, 'dial'), spotify, notify);
  const prompts = usePromptPicker(claude.state, turnOf(screens, 'dial'), notify);
  const picker = crankPicker.open ? crankPicker : prompts.open ? prompts : playlists;
  const question = useClaudeQuestion(claude.state.question, turnOf(screens, 'dial'), notify);
  const moment = useMoments(settings.help, settings.momentStyle, displays, claude.state, turnOf(screens, 'dial'), leavingPicker.open ? leavingPicker : question.open ? question : picker, notify);
  /** Shown on the dial instead of its own screen. */
  const notice = leavingPicker.face ?? question.face ?? crankPicker.face ?? picker.face ?? lentFace ?? knobs.notice ?? moved ?? moment;
  /** The preview has the same lights as the modules. */
  const preview = useMemo(() => ({ ...screens, lights: lightsNow(displays.cover ? displays.cover.lights(screens.lights) : screens.lights, settings.modules, displays.warning) }), [screens, settings.modules, displays.warning, displays.cover]);
  useOutputs(screens, names, dialState, displays, settings.modules, notice, settings.pageMotion, `${profile.id}/${pageId}`, notify);
  // The page may have been loaded again in the middle of a test.
  useEffect(() => { if (inDesktopApp()) void setModuleTest(false); }, []);
  useEffect(() => { if (page !== 'settings') setTesting(false); }, [page]);
  useEffect(() => { if (inDesktopApp()) void setSparingMotion(settings.sparingMotion); }, [settings.sparingMotion]);
  useEffect(() => { if (inDesktopApp()) void setHalfDay(settings.halfDayClock); }, [settings.halfDayClock]);
  const { explaining, closeExplanation } = useBackground(profiles, profile.id, settings, notify);
  const changeSettings = (next: Settings) => { setSettings(next); saveSettings(next); };
  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribeAutoProfiles((on) => setSettings((old) => { const next = { ...old, autoProfiles: on ?? !old.autoProfiles }; saveSettings(next); return next; }));
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [notify]);
  /** Only a text on a screen needs the name of the program. */
  const namesFront = useMemo(() => liveNames([...Object.values(screens.looks)].flatMap(({ label, on, when }) => [label, on?.label, ...(when ?? []).map((item) => item.look.label)])).includes('app') || Object.values(screens.looks).some(({ when }) => when?.some((item) => item.if.type === 'front')), [screens.looks]);
  useProgramProfiles(profiles, { activeId: profile.id, page: pageId }, (place) => {
    if (place.activeId !== profile.id) activate(place.activeId);
    setOpened({ profileId: place.activeId, pageId: place.page });
  }, !settings.autoProfiles, namesFront ? setFront : undefined, notify);
  const backups = useBackups({ profiles, activeId: profile.id, macros, rules, themes }, notify);
  const updates = useUpdates(settings.checkUpdates, backups, notify);
  // Without anybody at the modules a question goes straight to the window of Claude.
  const works = (id: string) => hardware.devices.some((device) => device.id === id && device.state === 'ready');
  const answers = !displays.dark && !away && (works('dial') || (works('keys') && Object.values(screens.bindings).some((own) => Object.values(own).some((action) => action?.type === 'claudeAnswer'))));
  useClaudeTools({ profiles, activeId: profile.id, macros, rules, devices: hardware.devices }, { ready: answers, tools: settings.claude.profiles, commands: answers && works('dial') && settings.claude.commands }, ({ message, ...change }) => commit(change, { message, trial: true }), notify);
  const ruleLive = useRules(rules, names, notify);

  useEffect(() => {
    if (!toast || toast.trial) return;
    const timeout = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(timeout);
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

  const editProfile: EditProfile = (change, options) => commit({ profiles: profiles.map((item) => item.id === profile.id ? change(item) : item), activeId: profile.id, ...(options.macros ? { macros: options.macros } : {}) }, options);
  const editView: EditProfile = (change, options) => {
    const changed = { ...withoutTheme(storePage(shown, pageId, change(view))), orientation: profile.orientation, turns: undefined };
    const kept = pruneFolders(changed, openedElsewhere(profile.id, options.macros ?? macros, rules));
    const removed = changed.pages.find((item) => !kept.pages.includes(item) && !kept.pages.some((other) => other.id === item.id));
    editProfile(() => kept, removed ? { ...options, message: t('Usunięto folder z zawartością: {0}', removed.name || 'Folder') } : options);
  };
  useModuleActions(view.lights, (change) => setSettings((old) => { const next = change(old); saveSettings(next); return next; }),
    (change) => commit({ themes: themes.map((item) => item.id === lighting.id ? { ...item, lights: change(item.lights) } : item) }, { group: `lights:${lighting.id}` }), notify);
  /** The profile does not have to be the active one. */
  const changeProfile = (id: string, change: Partial<Profile>, message: string) => commit({ profiles: profiles.map((item) => item.id === id ? { ...item, ...change } : item) }, { message });
  const addProfile = (added: Profile, message: string) => commit({ profiles: [...profiles, added], activeId: added.id }, { message });

  const go = (place: Place) => {
    setFinding(false);
    setArranging(false);
    setPage(place.page);
    if (place.profileId) {
      if (place.profileId !== profile.id) activate(place.profileId);
      setOpened({ profileId: place.profileId, pageId: place.pageId ?? ROOT_PAGE });
    }
    if (place.macroId) setMacroId(place.macroId);
    setStart(({ count }) => ({ count: count + 1, place: place.action ? { ...place, ...controlFor(place.action) } : place }));
    const { text } = place;
    if (text) window.setTimeout(() => showText(text), 80);
  };
  const stage = { profile: view, screens: preview, names, hardware, dialState, displays, notice };
  const openLook = (look: LookPlace) => go({ page: 'look', look });
  const nav = NAV.find(([id]) => id === page)!;
  const withPages = page === 'studio' || page === 'look';

  return (
    <ObsContext.Provider value={obs}><HomeContext.Provider value={home}><SpotifyContext.Provider value={spotify}><ClaudeContext.Provider value={claude}><WhatsAppContext.Provider value={chats}><UsesContext.Provider value={uses}><div className="app">
      <nav className="rail" aria-label={t('Menu główne')}>
        <BrandMark />
        {NAV.map(([id, name, Icon]) => <button key={id} aria-current={page === id ? 'page' : undefined} onClick={() => { setPage(id); setArranging(false); setStart(({ count }) => ({ count: count + 1 })); }}><Icon size={22} strokeWidth={1.7} />{t(name)}{id === 'settings' && updates.found && <i className="news" title={t('Wersja {0} jest gotowa', updates.found.version)} />}</button>)}
      </nav>
      <header className="topbar">
        {withPages ? <><ProfileMenu profiles={profiles} active={profile} onActivate={activate}
          onAdd={(name) => addProfile({ ...newProfile(`profile-${Date.now()}`, name), theme: profile.theme, homeTheme: profile.homeTheme, screens: profile.screens, group: profile.group }, t('Dodano profil: {0}', name))}
            notify={notify} onReady={(set, name, game) => {
          const added = { ...programProfile(set, `profile-${Date.now()}`, profile, profiles, game), name };
          addProfile(added, added.programs.length ? game ? t('Dodano profil: {0}. Włączy się razem z grą.', name) : t('Dodano profil: {0}. Włączy się razem z programem.', name) : !set.exes.length ? t('Dodano profil: {0}. Nie wiadomo, który plik uruchamia tę grę, więc profil włączysz ręcznie.', name) : t('Dodano profil: {0}. Ten program ma już swój profil, więc nowy włączysz ręcznie.', name));
        }}
        onDuplicate={(source, name) => addProfile({ ...structuredClone(source), id: `profile-${Date.now()}`, name, programs: [], programPages: {}, isDefault: undefined, createdAt: Date.now() }, t('Utworzono kopię: {0}', name))}
        onRename={({ id }, name) => changeProfile(id, { name }, t('Zmieniono nazwę na: {0}', name))}
        onGroup={({ id, name }, group) => changeProfile(id, { group }, group ? t('Przeniesiono do grupy {0}: {1}', group, name) : t('Usunięto z grupy: {0}', name))}
        onDefault={({ id, name }, on) => commit({ profiles: profiles.map((item) => ({ ...item, isDefault: on && item.id === id ? true : undefined })) }, { message: on ? t('Profil domyślny: {0}', name) : t('Nie ma już profilu domyślnego.') })}
          onExport={inDesktopApp() ? (source) => { withAnimations(exportProfile(source, macros, themes), animationsOf([source], usedThemes([source], themes))).then((text) => saveProfilesFile(text, source.name)).then((path) => { if (path) notify(t('Zapisano profil: {0}', path)); }, (error) => notify(errorText(error))); } : undefined}
          onDelete={(removed) => {
          void backups.make('delete');
          const rest = profiles.filter((item) => item.id !== removed.id);
          commit({ profiles: rest, activeId: removed.id === profile.id ? rest[0].id : profile.id }, { message: t('Usunięto profil: {0}', removed.name) });
        }} />
          <PageTabs profile={profile} profiles={profiles} kept={openedElsewhere(profile.id, macros, rules)} pageId={pageId} onPage={openPage} edit={editProfile} editable={page === 'studio' && !arranging} /></>
          : <h1>{t(nav[1])}</h1>}
        <span className="spacer" />
        {page === 'studio' && (arranging
          ? <button className="button primary" data-field="arranged" onClick={() => setArranging(false)}><Check size={18} />{t('Gotowe')}</button>
          : <button className="button quiet narrow" data-field="arrange" title={t('Zmień układ')} aria-label={t('Zmień układ')} onClick={() => setArranging(true)}><Move size={18} /><span>{t('Zmień układ')}</span></button>)}
        <button className="find-button narrow" data-field="find" title={t('Szukaj (Ctrl+F)')} aria-label={t('Szukaj (Ctrl+F)')} onClick={() => setFinding(true)}><Search size={18} /><span>{t('Szukaj')}</span><kbd>Ctrl F</kbd></button>
        {settings.claude.assistant && <button className="button quiet narrow" data-field="assistant" title={t('Asystent')} aria-label={t('Asystent')} aria-pressed={talking} onClick={() => setTalking(!talking)}><IntegrationIcon id="claude" size={18} /><span>{t('Asystent')}</span></button>}
        <HardwareButton hardware={hardware} />
      </header>
      <main>
        {page === 'studio' && <Studio key={start.count} {...stage} start={start.place} profiles={profiles} pageId={pageId} onPage={openPage} arranging={arranging} edit={editView} editProfile={editProfile} theme={theme}
          onTheme={(light) => openLook(light ? { edit: 'lights', theme: lighting.id, light } : { edit: 'background', theme: theme.id })}
          onNewTheme={(look) => {
            const added = themeFrom(`theme-${Date.now()}`, freeName(t('Nowy motyw'), themes.map((item) => themeName(item))), look, newTheme('', '', { lights: view.lights }));
            commit({ themes: [...themes, added] }, { message: t('Dodano motyw: {0}', added.name) });
            openLook({ edit: 'keys', theme: added.id });
          }}
          macros={macros} onMacro={(id) => { setMacroId(id); setPage('automation'); }} settings={settings} onSettings={changeSettings} notify={notify} />}
        {page === 'look' && <LookPage key={start.count} onGo={go} start={start.place?.look} stage={stage} themes={themes} profile={profile} profiles={profiles} pageId={pageId} names={names} onPage={openPage} onShowSaver={setShowsSaver} onTry={setTried} onThemes={commit} editView={editView} editProfile={editProfile} settings={settings} onSettings={changeSettings} notify={notify} />}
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
        {page === 'settings' && testing && <ModuleTest stage={{ ...stage, onFaces: setTestFaces }} onClose={() => setTesting(false)} notify={notify} />}
        {page === 'settings' && !testing && <SettingsPage onTest={() => setTesting(true)} settings={settings} onSettings={changeSettings} hardware={hardware} notify={notify} profiles={profiles} macros={macros} rules={rules} themes={themes} backups={backups} updates={updates}
          onRestore={(stored, message) => { void backups.make('restore'); commit(stored, { message }); }}
          onImport={(added) => { void backups.make('import'); commit({ profiles: [...profiles, ...added.profiles], activeId: added.profiles[0].id, macros: [...macros, ...added.macros], rules: [...rules, ...added.rules], themes: [...themes, ...added.themes] },
            { message: `${t('Wczytano profile: {0}', added.profiles.map(({ name }) => name).join(', '))}${added.rules.length ? ` ${t('Wczytane reguły są wyłączone. Włączysz je w zakładce Automatyzacje.')}` : ''}` }); }} />}
      </main>
      {settings.claude.assistant && talking && <Assistant talk={assistant} account={claude.account} onClose={() => setTalking(false)} />}
      {finding && <FindDialog profiles={[profile, ...profiles.filter((item) => item !== profile)]} macros={macros} rules={rules} names={names} onPick={go} onClose={() => setFinding(false)} />}
      {explaining && <CloseDialog onCancel={closeExplanation} onAccept={() => {
        closeExplanation();
        changeSettings({ ...settings, backgroundExplained: true });
        hideWindow().catch((error) => notify(errorText(error)));
      }} />}
      {leaving ? <div className="toast" role="alert" data-field="leaving"><span>{t('{0}: zostało {1} s', leavingTitle, leaving.left)}</span><button className="keep" onClick={stay}>{t('Anuluj')}</button></div>
        : toast && <div className="toast" role="status"><span>{toast.text}</span>{toast.undo && <button onClick={undo}>{t('Cofnij')}</button>}{toast.trial && <button className="keep" onClick={keep}>{t('Zostaw')}</button>}</div>}
    </div></UsesContext.Provider></WhatsAppContext.Provider></ClaudeContext.Provider></SpotifyContext.Provider></HomeContext.Provider></ObsContext.Provider>
  );
}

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

function HardwareButton({ hardware }: { hardware: Hardware }) {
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
        {devices.map((device) => {
          const label = deviceStateLabel(device);
          const color = device.state === 'error' ? 'warn' : device.state === 'initializing' ? 'busy' : device.connected ? 'ok' : '';
          return <div className={`module-state ${device.connected ? '' : 'off'}`} key={device.id} title={localize(device.detail)}><i className={`dot ${color}`} /><span>{device.label}</span>{color !== 'ok' && <small>{label}</small>}</div>;
        })}
        <hr />
        <button onClick={() => { menu.setOpen(false); void hardware.disconnect(); }}><Power size={18} />{t('Rozłącz sprzęt')}</button>
      </div>}
    </div>
  );
}
