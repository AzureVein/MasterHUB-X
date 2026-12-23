import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Blocks, Check, Copy, Ellipsis, Lightbulb, Move, Pencil, Plus, Power, Settings as SettingsIcon, SlidersVertical, Trash2, Workflow, type LucideIcon } from 'lucide-react';
import type { DialState } from './dialMenu';
import { BrandMark } from './icons';
import { ROOT_PAGE, pageName, pruneFolders, storePage, targetPage, viewPage } from './keyPages';
import { deviceStateLabel, type NameLookup } from './model';
import { AutomationPage, IntegrationsPage, SettingsPage } from './pages';
import { loadProfiles, loadSettings, newProfile, saveProfiles, saveSettings, type Settings } from './storage';
import { Studio, type EditProfile, type StudioPanel } from './Studio';
import type { PageId, Profile } from './types';
import { freeName as findFreeName } from './names';
import { NameField, useMenu } from './ui';
import { hideWindow } from './lib';
import { useActions } from './useActions';
import { useBackground } from './useBackground';
import { useDisplays } from './useDisplays';
import { useOutputs } from './useOutputs';
import { useVolumeNotice } from './useVolumeNotice';
import { useHardware, type Hardware } from './useHardware';

const NAV: [PageId, string, LucideIcon][] = [
  ['studio', 'Studio', SlidersVertical], ['automation', 'Automatyzacje', Workflow], ['integrations', 'Integracje', Blocks], ['settings', 'Ustawienia', SettingsIcon],
];
const UNDO_LIMIT = 50;

interface Workspace {
  profiles: Profile[];
  activeId: string;
}

interface Toast {
  text: string;
  undo?: boolean;
}

/** Profiles with undo. Every change is saved at once. */
function useWorkspace(showToast: (toast: Toast | null) => void) {
  const [initial] = useState(loadProfiles);
  const [workspace, setWorkspace] = useState<Workspace>({ profiles: initial.profiles, activeId: initial.activeId });
  const history = useRef<Workspace[]>([]);
  const lastGroup = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!saveProfiles(workspace.profiles, workspace.activeId)) showToast({ text: 'Nie udało się zapisać profili: brakuje miejsca. Usuń część obrazków.' });
  }, [workspace, showToast]);
  useEffect(() => {
    if (initial.skipped) showToast({ text: `Profile przeniesiono z wersji 0.6. Pominięto przypisania, które nie pasują do elementu: ${initial.skipped}.` });
  }, [initial, showToast]);

  const commit = (next: Workspace, { message, group }: { message?: string; group?: string } = {}) => {
    if (!group || group !== lastGroup.current) history.current = [...history.current, workspace].slice(-UNDO_LIMIT);
    lastGroup.current = group;
    setWorkspace(next);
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
  const [page, setPage] = useState<PageId>('studio');
  const [panel, setPanel] = useState<StudioPanel | null>(null);
  const [opened, setOpened] = useState({ profileId: '', pageId: ROOT_PAGE });
  const [toast, setToast] = useState<Toast | null>(null);
  const [settings, setSettings] = useState(loadSettings);
  const [dialState, setDialState] = useState<DialState>({ index: 0, active: false });
  const notify = useCallback((text: string) => setToast({ text }), []);
  const hardware = useHardware(notify, settings.autoConnect);
  const { profiles, activeId, commit, undo, activate } = useWorkspace(setToast);
  const profile = profiles.find((item) => item.id === activeId) ?? profiles[0];

  // Every profile starts on its first page.
  const pageId = opened.profileId === profile.id && profile.pages.some((item) => item.id === opened.pageId) ? opened.pageId : ROOT_PAGE;
  const openPage = (id: string) => setOpened({ profileId: profile.id, pageId: id });
  const view = useMemo(() => viewPage(profile, pageId), [profile, pageId]);
  const names: NameLookup = (type, id) => type === 'page' ? pageName(profile, id) : profiles.find((item) => item.id === id)?.name;

  const displays = useDisplays(profiles, view, pageId, dialState, notify);
  const notice = useVolumeNotice(view, names, hardware.live, settings.volumeNotice, notify);
  useOutputs(view, names, dialState, displays.widget, notice, notify);
  const { explaining, closeExplanation } = useBackground(profiles, profile.id, settings, notify);
  const changeSettings = (next: Settings) => { setSettings(next); saveSettings(next); };
  useActions(view, settings, (id) => {
    if (profiles.some((item) => item.id === id)) activate(id);
    else notify('Nie ma już profilu wybranego w tej akcji.');
  }, (target) => {
    const id = targetPage(profile, pageId, target);
    if (id) openPage(id);
    else notify('Nie ma już strony wybranej w tej akcji.');
  }, setDialState, notify);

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
      const typing = event.target instanceof HTMLInputElement && event.target.type !== 'range';
      if (event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === 'z' && !typing) { event.preventDefault(); undoRef.current(); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const editProfile: EditProfile = (change, options) => commit({ profiles: profiles.map((item) => item.id === profile.id ? change(item) : item), activeId: profile.id }, options);
  const editView: EditProfile = (change, options) => {
    const changed = storePage(profile, pageId, change(viewPage(profile, pageId)));
    const kept = pruneFolders(changed);
    const removed = changed.pages.find((item) => !kept.pages.includes(item) && !kept.pages.some((other) => other.id === item.id));
    editProfile(() => kept, removed ? { ...options, message: `Usunięto folder z zawartością: ${removed.name || 'Folder'}` } : options);
  };
  const addProfile = (added: Profile, message: string) => commit({ profiles: [...profiles, added], activeId: added.id }, { message });

  return (
    <div className="app">
      <nav className="rail" aria-label="Menu główne">
        <BrandMark />
        {NAV.map(([id, name, Icon]) => <button key={id} aria-current={page === id ? 'page' : undefined} onClick={() => { setPage(id); setPanel(null); }}><Icon size={22} strokeWidth={1.7} />{name}</button>)}
      </nav>
      <header className="topbar">
        {page === 'studio' && <ProfileTabs profiles={profiles} active={profile} onActivate={activate}
          onAdd={(name) => addProfile({ ...newProfile(`profile-${Date.now()}`, name), lights: profile.lights, screens: profile.screens }, `Dodano profil: ${name}`)}
          onDuplicate={(name) => addProfile({ ...structuredClone(profile), id: `profile-${Date.now()}`, name, createdAt: Date.now() }, `Utworzono kopię: ${name}`)}
          onRename={(name) => editProfile((current) => ({ ...current, name }), { message: `Zmieniono nazwę na: ${name}` })}
          onDelete={() => { const rest = profiles.filter((item) => item.id !== profile.id); commit({ profiles: rest, activeId: rest[0].id }, { message: `Usunięto profil: ${profile.name}` }); }} />}
        <span className="spacer" />
        {page === 'studio' && (panel
          ? <button className="button primary" onClick={() => setPanel(null)}><Check size={18} />Gotowe</button>
          : <>
            <button className="button quiet" onClick={() => setPanel('light')}><Lightbulb size={18} />Oświetlenie</button>
            <button className="button quiet" onClick={() => setPanel('layout')}><Move size={18} />Zmień układ</button>
          </>)}
        <HardwareButton hardware={hardware} />
      </header>
      <main>
        {page === 'studio' && <Studio profile={view} profiles={profiles} names={names} pageId={pageId} onPage={openPage} hardware={hardware} dialState={dialState} displays={displays} notice={notice} panel={panel} edit={editView} editProfile={editProfile} notify={notify} />}
        {page === 'automation' && <AutomationPage />}
        {page === 'integrations' && <IntegrationsPage />}
        {page === 'settings' && <SettingsPage settings={settings} onSettings={changeSettings} hardware={hardware} notify={notify} profiles={profiles}
          onImport={(added) => commit({ profiles: [...profiles, ...added], activeId: added[0].id }, { message: `Wczytano profile: ${added.map(({ name }) => name).join(', ')}` })} />}
      </main>
      {explaining && <CloseDialog onCancel={closeExplanation} onAccept={() => {
        closeExplanation();
        changeSettings({ ...settings, backgroundExplained: true });
        hideWindow().catch((error) => notify(String(error)));
      }} />}
      {toast && <div className="toast" role="status"><span>{toast.text}</span>{toast.undo && <button onClick={undo}>Cofnij</button>}</div>}
    </div>
  );
}

/** Shown once, so that the application does not seem to be gone. */
function CloseDialog({ onCancel, onAccept }: { onCancel: () => void; onAccept: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog className="dialog" ref={ref} onClose={onCancel} aria-labelledby="close-title">
      <h2 id="close-title">MasterHUB X będzie działać w tle</h2>
      <p>Przyciski, wskaźniki i minutniki działają dalej. Ikonę znajdziesz przy zegarze, czasem pod strzałką. Kliknij ją, żeby otworzyć okno, albo kliknij prawym przyciskiem i wybierz Zakończ.</p>
      <p className="hint">Możesz to zmienić w Ustawieniach.</p>
      <div className="dialog-buttons"><button className="button field-button" onClick={onCancel}>Anuluj</button><button className="button primary" autoFocus onClick={onAccept}>Rozumiem, zamknij okno</button></div>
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
  const field = (initial: string) => <NameField key={naming} label="Nazwa profilu" initial={initial} onFinish={finish} onCancel={() => setNaming(null)} />;
  return (
    <div className="profiles">
      <div className="tabs">
        {profiles.map((item) => item.id === active.id && naming === 'rename' ? field(item.name)
          : <button key={item.id} className="tab" aria-current={item.id === active.id ? 'true' : undefined} onClick={() => onActivate(item.id)}>{item.name}</button>)}
        {naming === 'new' && field(freeName('Nowy profil'))}
      </div>
      <button className="icon-button" title="Nowy profil" aria-label="Nowy profil" onClick={() => setNaming('new')}><Plus size={18} /></button>
      <div className="menu-anchor" ref={menu.ref}>
        <button className="icon-button" title="Opcje profilu" aria-label="Opcje profilu" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}><Ellipsis size={18} /></button>
        {menu.open && <div className="menu">
          <button onClick={run(() => setNaming('rename'))}><Pencil size={18} />Zmień nazwę</button>
          <button onClick={run(() => onDuplicate(freeName(`${active.name} kopia`)))}><Copy size={18} />Duplikuj</button>
          {profiles.length > 1 && <button onClick={run(onDelete)}><Trash2 size={18} />Usuń profil</button>}
        </div>}
      </div>
    </div>
  );
}

function HardwareButton({ hardware }: { hardware: Hardware }) {
  const menu = useMenu();
  const { phase, devices } = hardware;
  if (!hardware.desktop) return <span className="hardware-state"><i className="dot" />Podgląd bez sprzętu</span>;
  if (phase === 'starting' || phase === 'connecting') return <span className="hardware-state"><i className="dot busy" />{phase === 'starting' ? 'Uruchamianie…' : 'Łączenie…'}</span>;
  if (phase === 'off') return <button className="button primary" onClick={() => void hardware.connect()}><Power size={18} />Połącz sprzęt</button>;

  const supported = devices.filter((device) => device.supported);
  const ready = supported.filter((device) => device.state === 'ready').length;
  const problem = supported.some((device) => device.state === 'error');
  const [tone, text] = problem ? ['warn', 'Moduł wymaga uwagi']
    : supported.some((device) => device.state === 'initializing') ? ['busy', 'Uruchamianie modułów…']
      : ready === 0 ? ['', 'Brak modułów'] : ['ok', 'Sprzęt połączony'];
  return (
    <div className="menu-anchor right" ref={menu.ref}>
      <button className="button quiet hardware-state" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}><i className={`dot ${tone}`} />{text}</button>
      {menu.open && <div className="menu">
        {devices.map((device) => {
          const label = deviceStateLabel(device);
          const color = device.state === 'error' ? 'warn' : device.state === 'initializing' ? 'busy' : device.connected ? 'ok' : '';
          return <div key={device.id} title={device.detail}><i className={`dot ${color}`} /><span>{device.label}</span>{color !== 'ok' && <small>{label}</small>}</div>;
        })}
        <hr />
        <button onClick={() => { menu.setOpen(false); void hardware.disconnect(); }}><Power size={18} />Rozłącz sprzęt</button>
      </div>}
    </div>
  );
}
