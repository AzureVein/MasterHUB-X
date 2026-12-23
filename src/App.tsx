import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Blocks, Check, Copy, Ellipsis, Lightbulb, Move, Pencil, Plus, Power, Settings as SettingsIcon, SlidersVertical, Trash2, Workflow, type LucideIcon } from 'lucide-react';
import { AutomationPage } from './AutomationPage';
import type { DialState } from './dialMenu';
import { BrandMark } from './icons';
import { ROOT_PAGE, pageName, pruneFolders, storePage, targetPage, viewPage } from './keyPages';
import { alignToBase } from './orientation';
import { deviceStateLabel, programName, type NameLookup } from './model';
import { IntegrationsPage } from './IntegrationsPage';
import { SettingsPage } from './pages';
import { ObsContext, useObs } from './useObs';
import { loadMacros, loadProfiles, loadRules, loadSettings, newProfile, saveMacros, saveProfiles, saveRules, saveSettings, type Settings } from './storage';
import { Studio, type EditProfile, type StudioPanel } from './Studio';
import type { Macro, PageId, Profile, Rule } from './types';
import { freeName as findFreeName } from './names';
import { NameField, useMenu } from './ui';
import { hideWindow } from './lib';
import { useActions } from './useActions';
import { useApi } from './useApi';
import { useBackground } from './useBackground';
import { useDisplays } from './useDisplays';
import { useProgramProfiles } from './useProgramProfiles';
import { useOutputs } from './useOutputs';
import { useRules } from './useRules';
import { useVolumeNotice } from './useVolumeNotice';
import { useHardware, type Hardware } from './useHardware';
import { errorText, localize, setLanguage, t } from './i18n';

const NAV: [PageId, string, LucideIcon][] = [
  ['studio', 'Studio', SlidersVertical], ['automation', 'Automatyzacje', Workflow], ['integrations', 'Integracje', Blocks], ['settings', 'Ustawienia', SettingsIcon],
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
}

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
  useEffect(() => {
    if (initial.skipped) showToast({ text: t('Profile przeniesiono z wersji 0.6. Pominięto przypisania, które nie pasują do elementu: {0}.', initial.skipped) });
  }, [initial, showToast]);

  const commit = (change: Partial<Workspace>, { message, group }: { message?: string; group?: string } = {}) => {
    if (!group || group !== lastGroup.current) history.current = [...history.current, workspace].slice(-UNDO_LIMIT);
    lastGroup.current = group;
    setWorkspace({ ...workspace, ...change });
    showToast(message ? { text: message, undo: true } : null);
  };
  const undo = () => {
    const previous = history.current.pop();
    lastGroup.current = undefined;
    if (previous) setWorkspace(previous);
    showToast(null);
  };
  const activate = (id: string) => { lastGroup.current = undefined; setWorkspace({ ...workspace, activeId: id }); };
  return { ...workspace, commit, undo, activate };
}

export default function App() {
  // First, because everything below may already need a text.
  const [settings, setSettings] = useState(loadSettings);
  setLanguage(settings.language);
  const [page, setPage] = useState<PageId>('studio');
  const [panel, setPanel] = useState<StudioPanel | null>(null);
  const [opened, setOpened] = useState({ profileId: '', pageId: ROOT_PAGE });
  const [toast, setToast] = useState<Toast | null>(null);
  const [macroId, setMacroId] = useState('');
  const [runningMacros, setRunningMacros] = useState<string[]>([]);
  const [dialState, setDialState] = useState<DialState>({ index: 0, active: false });
  const notify = useCallback((text: string) => setToast({ text }), []);
  const hardware = useHardware(notify, settings.autoConnect);
  const { profiles, activeId, macros, rules, commit, undo, activate } = useWorkspace(setToast);
  const profile = profiles.find((item) => item.id === activeId) ?? profiles[0];

  // Every profile starts on its first page.
  const pageId = opened.profileId === profile.id && profile.pages.some((item) => item.id === opened.pageId) ? opened.pageId : ROOT_PAGE;
  const openPage = (id: string) => setOpened({ profileId: profile.id, pageId: id });
  /** The screens may match the real position of the base and of each module. The profile keeps its own setting. */
  const shown = useMemo(() => alignToBase(profile, settings.followBase ? hardware.devices : [], hardware.upright), [profile, settings.followBase, hardware.devices, hardware.upright]);
  const view = useMemo(() => viewPage(shown, pageId), [shown, pageId]);
  const names: NameLookup = (type, id) => type === 'page' ? pageName(profile, id) : (type === 'macro' ? macros : profiles).find((item) => item.id === id)?.name;

  const obs = useObs(settings.obs, notify);
  const api = useApi(settings.api, macros, notify);
  const displays = useDisplays(profiles, view, pageId, dialState, obs, notify);
  const notice = useVolumeNotice(view, names, hardware.live, settings.volumeNotice, notify);
  useOutputs(view, names, dialState, displays.live, notice, notify);
  const { explaining, closeExplanation } = useBackground(profiles, profile.id, settings, notify);
  const changeSettings = (next: Settings) => { setSettings(next); saveSettings(next); };
  useProgramProfiles(profiles, { activeId: profile.id, page: pageId }, (place) => {
    if (place.activeId !== profile.id) activate(place.activeId);
    setOpened({ profileId: place.activeId, pageId: place.page });
  }, notify);
  useActions(view, macros, settings, (id) => {
    if (profiles.some((item) => item.id === id)) activate(id);
    else notify(t('Nie ma już profilu wybranego w tej akcji.'));
  }, (target) => {
    const id = targetPage(profile, pageId, target);
    if (id) openPage(id);
    else notify(t('Nie ma już strony wybranej w tej akcji.'));
  }, setDialState, setRunningMacros, notify);

  const ruleLive = useRules(rules, names, notify);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const undoRef = useRef(undo);
  undoRef.current = undo;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPanel(null);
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
  const addProfile = (added: Profile, message: string) => commit({ profiles: [...profiles, added], activeId: added.id }, { message });

  return (
    <ObsContext.Provider value={obs}><div className="app">
      <nav className="rail" aria-label={t('Menu główne')}>
        <BrandMark />
        {NAV.map(([id, name, Icon]) => <button key={id} aria-current={page === id ? 'page' : undefined} onClick={() => { setPage(id); setPanel(null); }}><Icon size={22} strokeWidth={1.7} />{t(name)}</button>)}
      </nav>
      <header className="topbar">
        {page === 'studio' && <ProfileTabs profiles={profiles} active={profile} onActivate={activate}
          onAdd={(name) => addProfile({ ...newProfile(`profile-${Date.now()}`, name), lights: profile.lights, screens: profile.screens }, t('Dodano profil: {0}', name))}
          onDuplicate={(name) => addProfile({ ...structuredClone(profile), id: `profile-${Date.now()}`, name, programs: [], programPages: {}, createdAt: Date.now() }, t('Utworzono kopię: {0}', name))}
          onRename={(name) => editProfile((current) => ({ ...current, name }), { message: t('Zmieniono nazwę na: {0}', name) })}
          onDelete={() => { const rest = profiles.filter((item) => item.id !== profile.id); commit({ profiles: rest, activeId: rest[0].id }, { message: t('Usunięto profil: {0}', profile.name) }); }} />}
        <span className="spacer" />
        {page === 'studio' && (panel
          ? <button className="button primary" onClick={() => setPanel(null)}><Check size={18} />{t('Gotowe')}</button>
          : <>
            <button className="button quiet" onClick={() => setPanel('light')}><Lightbulb size={18} />{t('Oświetlenie')}</button>
            <button className="button quiet" onClick={() => setPanel('layout')}><Move size={18} />{t('Zmień układ')}</button>
          </>)}
        <HardwareButton hardware={hardware} />
      </header>
      <main>
        {page === 'studio' && <Studio profile={view} profiles={profiles} names={names} pageId={pageId} onPage={openPage} hardware={hardware} dialState={dialState} displays={displays} notice={notice} panel={panel} edit={editView} editProfile={editProfile} settings={settings} onSettings={changeSettings} macros={macros} onMacro={(id) => { setMacroId(id); setPage('automation'); }} notify={notify} />}
        {page === 'automation' && <AutomationPage profiles={profiles} activeId={profile.id} macros={macros} running={runningMacros} chosenId={macroId} onChoose={setMacroId} rules={rules} ruleLive={ruleLive} names={names} commit={commit} notify={notify} />}
        {page === 'integrations' && <IntegrationsPage api={api} macros={macros} profiles={profiles} settings={settings} onSettings={changeSettings} notify={notify} />}
        {page === 'settings' && <SettingsPage settings={settings} onSettings={changeSettings} hardware={hardware} notify={notify} profiles={profiles} macros={macros} rules={rules}
          onImport={(added) => commit({ profiles: [...profiles, ...added.profiles], activeId: added.profiles[0].id, macros: [...macros, ...added.macros], rules: [...rules, ...added.rules] },
            { message: `${t('Wczytano profile: {0}', added.profiles.map(({ name }) => name).join(', '))}${added.rules.length ? ` ${t('Wczytane reguły są wyłączone. Włączysz je w zakładce Automatyzacje.')}` : ''}` })} />}
      </main>
      {explaining && <CloseDialog onCancel={closeExplanation} onAccept={() => {
        closeExplanation();
        changeSettings({ ...settings, backgroundExplained: true });
        hideWindow().catch((error) => notify(errorText(error)));
      }} />}
      {toast && <div className="toast" role="status"><span>{toast.text}</span>{toast.undo && <button onClick={undo}>{t('Cofnij')}</button>}</div>}
    </div></ObsContext.Provider>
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

interface ProfileTabsProps {
  profiles: Profile[];
  active: Profile;
  onActivate: (id: string) => void;
  onAdd: (name: string) => void;
  onDuplicate: (name: string) => void;
  onRename: (name: string) => void;
  onDelete: () => void;
}

function ProfileTabs({ profiles, active, onActivate, onAdd, onDuplicate, onRename, onDelete }: ProfileTabsProps) {
  const menu = useMenu();
  const [naming, setNaming] = useState<'new' | 'rename' | null>(null);
  const freeName = (base: string) => findFreeName(base, profiles.map((item) => item.name));
  const finish = (text: string) => {
    const name = text.trim();
    if (naming === 'new' && name) onAdd(freeName(name));
    if (naming === 'rename' && name && name !== active.name) onRename(freeName(name));
    setNaming(null);
  };
  const run = (action: () => void) => () => { menu.setOpen(false); action(); };
  const field = (initial: string) => <NameField key={naming} label={t('Nazwa profilu')} initial={initial} onFinish={finish} onCancel={() => setNaming(null)} />;
  return (
    <div className="profiles">
      <div className="tabs">
        {profiles.map((item) => item.id === active.id && naming === 'rename' ? field(item.name)
          : <button key={item.id} className="tab" title={item.programs.length ? t('Włącza się przy: {0}', item.programs.map(programName).join(', ')) : undefined} aria-current={item.id === active.id ? 'true' : undefined} onClick={() => onActivate(item.id)}>{item.name}</button>)}
        {naming === 'new' && field(freeName(t('Nowy profil')))}
      </div>
      <button className="icon-button" title={t('Nowy profil')} aria-label={t('Nowy profil')} onClick={() => setNaming('new')}><Plus size={18} /></button>
      <div className="menu-anchor" ref={menu.ref}>
        <button className="icon-button" title={t('Opcje profilu')} aria-label={t('Opcje profilu')} aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}><Ellipsis size={18} /></button>
        {menu.open && <div className="menu">
          <button onClick={run(() => setNaming('rename'))}><Pencil size={18} />{t('Zmień nazwę')}</button>
          <button onClick={run(() => onDuplicate(freeName(t('{0} kopia', active.name))))}><Copy size={18} />{t('Duplikuj')}</button>
          {profiles.length > 1 && <button onClick={run(onDelete)}><Trash2 size={18} />{t('Usuń profil')}</button>}
        </div>}
      </div>
    </div>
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
