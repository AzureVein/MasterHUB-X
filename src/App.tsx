import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Blocks, Check, Move, Search, Power, Settings as SettingsIcon, SlidersVertical, Palette, Workflow, type LucideIcon } from 'lucide-react';
import { AutomationPage } from './AutomationPage';
import type { DialState } from './dialMenu';
import { BrandMark } from './icons';
import { ROOT_PAGE, pageName, pruneFolders, storePage, targetPage, viewPage } from './keyPages';
import { alignToBase, turnOf } from './orientation';
import { deviceStateLabel, type NameLookup } from './model';
import { IntegrationsPage } from './IntegrationsPage';
import { SettingsPage } from './pages';
import { programProfile } from './programSets';
import { ProfileTabs } from './ProfileTabs';
import { useUpdates } from './useUpdates';
import { UsesContext, countUses } from './actionOrder';
import { ObsContext, useObs } from './useObs';
import { withAnimations } from './animations';
import { animationsOf, brokenFiles, exportProfile, loadMacros, loadProfiles, loadRules, loadSettings, newProfile, onDataError, saveMacros, saveProfiles, saveRules, saveSettings, type Settings } from './storage';
import { Studio, controlFor, type EditProfile, type StudioPanel } from './Studio';
import { FindDialog, showText } from './FindDialog';
import type { Place } from './find';
import { LookPage, type LookTab } from './LookPage';
import type { Macro, PageId, Profile, Rule } from './types';
import { useMenu } from './ui';
import { lightsNow } from './moduleLights';
import { hideWindow, inDesktopApp, saveProfilesFile, tidyAnimations } from './lib';
import { useActions } from './useActions';
import { useApi } from './useApi';
import { useBackground } from './useBackground';
import { useBackups } from './useBackups';
import { useDisplays } from './useDisplays';
import { useProgramProfiles } from './useProgramProfiles';
import { useModuleActions } from './useModuleActions';
import { useOutputs } from './useOutputs';
import { withSwitched } from './alternate';
import { useRules } from './useRules';
import { useVolumeNotice } from './useVolumeNotice';
import { useAway, useHelp } from './useHelp';
import { useMoments } from './useMoments';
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
  const [workspace, setWorkspace] = useState<Workspace>({ profiles: initial.profiles, activeId: initial.activeId, macros: loadMacros(), rules: loadRules() });
  const history = useRef<Workspace[]>([]);
  const lastGroup = useRef<string | undefined>(undefined);

  useEffect(() => {
    const saved = [saveMacros(workspace.macros), saveRules(workspace.rules), saveProfiles(workspace.profiles, workspace.activeId)];
    if (saved.includes(false)) showToast({ text: t('Nie udało się zapisać profili: brakuje miejsca. Usuń część obrazków.') });
  }, [workspace, showToast]);
  useEffect(() => { onDataError((error) => showToast({ text: errorText(error) })); }, [showToast]);
  useEffect(() => {
    const broken = brokenFiles();
    if (broken.length) showToast({ text: t('Nie da się odczytać: {0}. Plik odłożono w folderze z danymi. Wcześniejszy stan przywrócisz w Ustawieniach z kopii zapasowej.', broken.join(', ')) });
  }, [showToast]);
  useEffect(() => { if (inDesktopApp()) void tidyAnimations(animationsOf(initial.profiles)); }, [initial]);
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
  const [panel, setPanel] = useState<StudioPanel | null>(null);
  const [lookTab, setLookTab] = useState<LookTab>('screens');
  const [finding, setFinding] = useState(false);
  /** Where the search has led. Every use of it opens the page anew. */
  const [start, setStart] = useState<{ count: number; place?: Place }>({ count: 0 });
  const [opened, setOpened] = useState({ profileId: '', pageId: ROOT_PAGE });
  const [toast, setToast] = useState<Toast | null>(null);
  const [macroId, setMacroId] = useState('');
  const [runningMacros, setRunningMacros] = useState<string[]>([]);
  const [dialState, setDialState] = useState<DialState>({ index: 0, active: false });
  const notify = useCallback((text: string) => setToast({ text }), []);
  const hardware = useHardware(notify, settings.autoConnect);
  const { profiles, activeId, macros, rules, commit, undo, keep, activate } = useWorkspace(setToast);
  const profile = profiles.find((item) => item.id === activeId) ?? profiles[0];

  // Every profile starts on its first page.
  const pageId = opened.profileId === profile.id && profile.pages.some((item) => item.id === opened.pageId) ? opened.pageId : ROOT_PAGE;
  const openPage = (id: string) => setOpened({ profileId: profile.id, pageId: id });
  /** The screens may match the real position of the base and of each module. The profile keeps its own setting. */
  const shown = useMemo(() => alignToBase(profile, settings.followBase ? hardware.devices : [], hardware.upright), [profile, settings.followBase, hardware.devices, hardware.upright]);
  const view = useMemo(() => viewPage(shown, pageId), [shown, pageId]);
  const names: NameLookup = (type, id) => type === 'page' ? pageName(profile, id) : (type === 'macro' ? macros : profiles).find((item) => item.id === id)?.name;

  const uses = useMemo(() => countUses(profiles, macros, rules), [profiles, macros, rules]);
  const obs = useObs(settings.obs, notify);
  const api = useApi(settings.api, macros, notify);
  const { failed, switched } = useActions(view, macros, settings, (id) => {
    if (profiles.some((item) => item.id === id)) activate(id);
    else notify(t('Nie ma już profilu wybranego w tej akcji.'));
  }, (target) => {
    const id = targetPage(profile, pageId, target);
    if (id) openPage(id);
    else notify(t('Nie ma już strony wybranej w tej akcji.'));
  }, setDialState, setRunningMacros, notify);
  const own = useMemo(() => withSwitched(view, switched), [view, switched]);
  /** What the screens show now. */
  const { shown: screens, lentFace } = useHelp(own, names, hardware.live, settings.modules, notify);
  const away = useAway(useCallback(() => notify(t('Mikrofon nadal jest wyciszony.')), [notify]), notify);
  const displays = useDisplays(profiles, screens, pageId, dialState, obs, failed, settings, away, notify);
  const moved = useVolumeNotice(screens, names, hardware.live, settings.volumeNotice, notify);
  const moment = useMoments(settings.help, displays, turnOf(screens, 'dial'), notify);
  /** Shown on the dial instead of its own screen. */
  const notice = lentFace ?? moved ?? moment;
  /** The preview has the same lights as the modules. */
  const preview = useMemo(() => ({ ...screens, lights: lightsNow(screens.lights, settings.modules, displays.warning) }), [screens, settings.modules, displays.warning]);
  useOutputs(screens, names, dialState, displays, settings.modules, notice, Object.keys(screens.lights).filter((id) => !own.lights[id]).join(), settings.pageMotion, `${profile.id}/${pageId}`, notify);
  const { explaining, closeExplanation } = useBackground(profiles, profile.id, settings, notify);
  const changeSettings = (next: Settings) => { setSettings(next); saveSettings(next); };
  useProgramProfiles(profiles, { activeId: profile.id, page: pageId }, (place) => {
    if (place.activeId !== profile.id) activate(place.activeId);
    setOpened({ profileId: place.activeId, pageId: place.page });
  }, notify);
  const backups = useBackups({ profiles, activeId: profile.id, macros, rules }, notify);
  const updates = useUpdates(settings.checkUpdates, backups, notify);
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
      if (event.key === 'Escape') setPanel(null);
      if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f') { event.preventDefault(); if (!document.querySelector('dialog[open]')) setFinding(true); return; }
      const typing = event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLInputElement && event.target.type !== 'range');
      if (event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === 'z' && !typing) { event.preventDefault(); undoRef.current(); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const editProfile: EditProfile = (change, options) => commit({ profiles: profiles.map((item) => item.id === profile.id ? change(item) : item), activeId: profile.id, ...(options.macros ? { macros: options.macros } : {}) }, options);
  const editView: EditProfile = (change, options) => {
    const changed = { ...storePage(shown, pageId, change(view)), orientation: profile.orientation, turns: undefined };
    const kept = pruneFolders(changed);
    const removed = changed.pages.find((item) => !kept.pages.includes(item) && !kept.pages.some((other) => other.id === item.id));
    editProfile(() => kept, removed ? { ...options, message: t('Usunięto folder z zawartością: {0}', removed.name || 'Folder') } : options);
  };
  useModuleActions(profile.lights, (change) => setSettings((old) => { const next = change(old); saveSettings(next); return next; }), editProfile, notify);
  /** The profile does not have to be the active one. */
  const changeProfile = (id: string, change: Partial<Profile>, message: string) => commit({ profiles: profiles.map((item) => item.id === id ? { ...item, ...change } : item) }, { message });
  const addProfile = (added: Profile, message: string) => commit({ profiles: [...profiles, added], activeId: added.id }, { message });

  const go = (place: Place) => {
    setFinding(false);
    setPanel(null);
    setPage(place.page);
    if (place.profileId) {
      if (place.profileId !== profile.id) activate(place.profileId);
      setOpened({ profileId: place.profileId, pageId: place.pageId ?? ROOT_PAGE });
    }
    if (place.look) setLookTab(place.look);
    if (place.macroId) setMacroId(place.macroId);
    setStart(({ count }) => ({ count: count + 1, place: place.action ? { ...place, ...controlFor(place.action) } : place }));
    const { text } = place;
    if (text) window.setTimeout(() => showText(text), 80);
  };
  const studio = (shownPanel: StudioPanel | null) => <Studio key={start.count} start={start.place} profile={view} screens={preview} profiles={profiles} names={names} pageId={pageId} onPage={openPage} hardware={hardware} dialState={dialState} displays={displays} notice={notice} panel={shownPanel} edit={editView} editProfile={editProfile} settings={settings} onSettings={changeSettings} macros={macros} onMacro={(id) => { setMacroId(id); setPage('automation'); }} notify={notify} />;

  return (
    <ObsContext.Provider value={obs}><UsesContext.Provider value={uses}><div className="app">
      <nav className="rail" aria-label={t('Menu główne')}>
        <BrandMark />
        {NAV.map(([id, name, Icon]) => <button key={id} aria-current={page === id ? 'page' : undefined} onClick={() => { setPage(id); setPanel(null); setStart(({ count }) => ({ count })); }}><Icon size={22} strokeWidth={1.7} />{t(name)}{id === 'settings' && updates.found && <i className="news" title={t('Wersja {0} jest gotowa', updates.found.version)} />}</button>)}
      </nav>
      <header className="topbar">
        {(page === 'studio' || page === 'look') && <ProfileTabs profiles={profiles} active={profile} onActivate={activate}
          onAdd={(name) => addProfile({ ...newProfile(`profile-${Date.now()}`, name), lights: profile.lights, screens: profile.screens, group: profile.group }, t('Dodano profil: {0}', name))}
          onReady={(set, name) => {
            const added = { ...programProfile(set, `profile-${Date.now()}`, profile, profiles), name };
            addProfile(added, added.programs.length ? t('Dodano profil: {0}. Włączy się razem z programem.', name) : t('Dodano profil: {0}. Ten program ma już swój profil, więc nowy włączysz ręcznie.', name));
          }}
          onDuplicate={(source, name) => addProfile({ ...structuredClone(source), id: `profile-${Date.now()}`, name, programs: [], programPages: {}, isDefault: undefined, createdAt: Date.now() }, t('Utworzono kopię: {0}', name))}
          onRename={({ id }, name) => changeProfile(id, { name }, t('Zmieniono nazwę na: {0}', name))}
          onGroup={({ id, name }, group) => changeProfile(id, { group }, group ? t('Przeniesiono do grupy {0}: {1}', group, name) : t('Usunięto z grupy: {0}', name))}
          onDefault={({ id, name }, on) => commit({ profiles: profiles.map((item) => ({ ...item, isDefault: on && item.id === id ? true : undefined })) }, { message: on ? t('Profil domyślny: {0}', name) : t('Nie ma już profilu domyślnego.') })}
          onExport={inDesktopApp() ? (source) => { withAnimations(exportProfile(source, macros), animationsOf([source])).then((text) => saveProfilesFile(text, source.name)).then((path) => { if (path) notify(t('Zapisano profil: {0}', path)); }, (error) => notify(errorText(error))); } : undefined}
          onDelete={(removed) => {
            void backups.make('delete');
            const rest = profiles.filter((item) => item.id !== removed.id);
            commit({ profiles: rest, activeId: removed.id === profile.id ? rest[0].id : profile.id }, { message: t('Usunięto profil: {0}', removed.name) });
          }} />}
        <span className="spacer" />
        {page === 'studio' && (panel
          ? <button className="button primary" onClick={() => setPanel(null)}><Check size={18} />{t('Gotowe')}</button>
          : <button className="button quiet" onClick={() => setPanel('layout')}><Move size={18} />{t('Zmień układ')}</button>)}
        <button className="icon-button" data-field="find" title={t('Szukaj (Ctrl+F)')} aria-label={t('Szukaj (Ctrl+F)')} onClick={() => setFinding(true)}><Search size={20} /></button>
        <HardwareButton hardware={hardware} />
      </header>
      <main>
        {page === 'studio' && studio(panel)}
        {page === 'look' && <LookPage pageMotion={settings.pageMotion} onPageMotion={(pageMotion) => changeSettings({ ...settings, pageMotion })} tab={lookTab} onTab={setLookTab} lighting={studio('light')} screens={screens} profile={profile} pageId={pageId} names={names} dialState={dialState} displays={displays} editView={editView} editProfile={editProfile} notify={notify} />}
        {page === 'automation' && <AutomationPage key={start.count} start={start.place} profiles={profiles} activeId={profile.id} macros={macros} running={runningMacros} chosenId={macroId} onChoose={setMacroId} rules={rules} ruleLive={ruleLive} names={names} commit={commit} notify={notify} />}
        {page === 'integrations' && <IntegrationsPage key={start.count} start={start.place?.integration} api={api} macros={macros} profiles={profiles} settings={settings} onSettings={changeSettings} notify={notify} />}
        {page === 'settings' && <SettingsPage settings={settings} onSettings={changeSettings} hardware={hardware} notify={notify} profiles={profiles} macros={macros} rules={rules} backups={backups} updates={updates}
          onRestore={(stored, message) => { void backups.make('restore'); commit(stored, { message }); }}
          onImport={(added) => { void backups.make('import'); commit({ profiles: [...profiles, ...added.profiles], activeId: added.profiles[0].id, macros: [...macros, ...added.macros], rules: [...rules, ...added.rules] },
            { message: `${t('Wczytano profile: {0}', added.profiles.map(({ name }) => name).join(', '))}${added.rules.length ? ` ${t('Wczytane reguły są wyłączone. Włączysz je w zakładce Automatyzacje.')}` : ''}` }); }} />}
      </main>
      {finding && <FindDialog profiles={[profile, ...profiles.filter((item) => item !== profile)]} macros={macros} rules={rules} names={names} onPick={go} onClose={() => setFinding(false)} />}
      {explaining && <CloseDialog onCancel={closeExplanation} onAccept={() => {
        closeExplanation();
        changeSettings({ ...settings, backgroundExplained: true });
        hideWindow().catch((error) => notify(errorText(error)));
      }} />}
      {toast && <div className="toast" role="status"><span>{toast.text}</span>{toast.undo && <button onClick={undo}>{t('Cofnij')}</button>}{toast.trial && <button className="keep" onClick={keep}>{t('Zostaw')}</button>}</div>}
    </div></UsesContext.Provider></ObsContext.Provider>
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
      {menu.open && <div className="menu">
        {devices.map((device) => {
          const label = deviceStateLabel(device);
          const color = device.state === 'error' ? 'warn' : device.state === 'initializing' ? 'busy' : device.connected ? 'ok' : '';
          return <div key={device.id} title={localize(device.detail)}><i className={`dot ${color}`} /><span>{device.label}</span>{color !== 'ok' && <small>{label}</small>}</div>;
        })}
        <hr />
        <button onClick={() => { menu.setOpen(false); void hardware.disconnect(); }}><Power size={18} />{t('Rozłącz sprzęt')}</button>
      </div>}
    </div>
  );
}
