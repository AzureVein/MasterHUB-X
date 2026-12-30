import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, Copy, Download, Ellipsis, FolderInput, Gamepad2, Images, Layers, MonitorCheck, Pencil, Plus, Puzzle, Search, Star, StarOff, Trash2 } from 'lucide-react';
import { t } from './i18n';
import { freeName as findFreeName } from './names';
import { GameDialog } from './GamePicker';
import { InstalledDialog, type ReadyFor } from './InstalledDialog';
import { KNOWN_GAMES, setOfGame } from './games';
import { ActionIcon } from './icons';
import { ruleName } from './programProfiles';
import { PROGRAM_SETS, nameOf, type ProgramSet } from './programSets';
import type { Profile } from './types';
import { NameField, useMenu } from './ui';

/** With fewer profiles all of them can be seen at once. */
const SEARCH_FROM = 6;

interface ProfileMenuProps {
  profiles: Profile[];
  active: Profile;
  onActivate: (id: string) => void;
  onAdd: (name: string) => void;
  /** A profile with functions of a program. */
  onReady: (set: ProgramSet, name: string, game: boolean) => void;
  notify: (message: string) => void;
  onGallery: () => void;
  /** Ready profiles for the programs of this computer. */
  onInstalled: (chosen: ReadyFor[]) => void;
  /** Copies what the missing modules turn to those that are here. */
  onFit: (profile: Profile) => void;
  onDuplicate: (profile: Profile, name: string) => void;
  onRename: (profile: Profile, name: string) => void;
  onGroup: (profile: Profile, group?: string) => void;
  onDefault: (profile: Profile, on: boolean) => void;
  onExport?: (profile: Profile) => void;
  onDelete: (profile: Profile) => void;
}

const groupsOf = (profiles: Profile[]) => [...new Set(profiles.flatMap(({ group }) => group ?? []))].sort((a, b) => a.localeCompare(b));

/** The name of the open profile. Its menu lists all of them, with the options of each. */
export function ProfileMenu({ profiles, active, onActivate, onAdd, onReady, onGallery, onInstalled, onFit, onDuplicate, onRename, onGroup, onDefault, onExport, onDelete, notify }: ProfileMenuProps) {
  const menu = useMenu();
  /** The list, the ready profiles, or the options of one profile. */
  const [view, setView] = useState<'list' | 'new' | { id: string }>('list');
  const [naming, setNaming] = useState<'new' | string | null>(null);
  const [grouping, setGrouping] = useState<Profile | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [search, setSearch] = useState('');
  const groups = groupsOf(profiles);
  const wanted = search.trim().toLowerCase();
  const sections = [...groups, undefined].map((group) => ({ group, items: profiles.filter((item) => item.group === group && `${item.name} ${group ?? ''}`.toLowerCase().includes(wanted)) })).filter(({ items }) => items.length);
  const freeName = (base: string) => findFreeName(base, profiles.map((item) => item.name));
  const show = (next: typeof view) => { setSearch(''); setNaming(null); setView(next); };
  const pick = (id: string) => { menu.setOpen(false); onActivate(id); };
  const target = typeof view === 'object' ? profiles.find(({ id }) => id === view.id) : undefined;
  const run = (action: (profile: Profile) => void) => () => { menu.setOpen(false); action(target!); };
  const finish = (text: string) => {
    const name = text.trim();
    const renamed = profiles.find(({ id }) => id === naming);
    setNaming(null);
    if (naming === 'new' && name) { menu.setOpen(false); onAdd(freeName(name)); }
    else if (renamed && name && name !== renamed.name) onRename(renamed, freeName(name));
  };
  const field = (initial: string) => <NameField key="naming" label={t('Nazwa profilu')} initial={initial} onFinish={finish} onCancel={() => setNaming(null)} />;
  const back = (title: string) => <div className="menu-title"><button className="icon-button" title={t('Wróć do profili')} aria-label={t('Wróć do profili')} onClick={() => show('list')}><ArrowLeft size={18} /></button><b>{title}</b></div>;
  const [sets, games] = [PROGRAM_SETS, KNOWN_GAMES].map((all) => all.filter((set) => nameOf(set).toLowerCase().includes(wanted)));
  const pickReady = (set: ProgramSet, game: boolean) => { menu.setOpen(false); onReady(set, freeName(nameOf(set)), game); };
  const readyRow = (set: ProgramSet, game: boolean) => <button key={set.id} data-profile={set.id} onClick={() => pickReady(set, game)}><ActionIcon action={{ type: 'keys', icon: set.icon }} size={18} /><span>{nameOf(set)}</span></button>;
  const searchField = (label: string, onEnter: () => void) => <label className="search"><Search size={18} /><input className="input" autoFocus value={search} placeholder={label} aria-label={label} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') onEnter(); }} /></label>;
  return (
    <div className="menu-anchor profiles" ref={menu.ref}>
      <button className="button profile-button" data-field="profiles" title={t('Profil: {0}', active.name)} aria-expanded={menu.open} onClick={() => { show('list'); menu.setOpen(!menu.open); }}><Layers size={18} /><span>{active.name}</span><ChevronDown size={18} /></button>
      {menu.open && <div className="menu profile-list">
        {view === 'list' && <>
          {profiles.length >= SEARCH_FROM && searchField(t('Szukaj profilu'), () => { if (sections.length) pick(sections[0].items[0].id); })}
          <div className="profile-sections">
            {sections.map(({ group, items }) => <section key={group ?? ''}>
              {groups.length > 0 && <h3>{group ?? t('Bez grupy')}</h3>}
              {items.map((item) => naming === item.id ? field(item.name) : <div className="profile-row" key={item.id} data-profile={item.id}>
                <button aria-current={item.id === active.id ? 'true' : undefined} title={item.programs.length ? t('Włącza się przy: {0}', item.programs.map(ruleName).join(', ')) : undefined} onClick={() => pick(item.id)}><span>{item.name}</span>{item.isDefault && <Star size={14} aria-label={t('Profil domyślny')} />}{item.id === active.id && <Check size={16} />}</button>
                <button className="icon-button" title={t('Opcje profilu')} aria-label={`${t('Opcje profilu')}: ${item.name}`} onClick={() => show({ id: item.id })}><Ellipsis size={18} /></button>
              </div>)}
            </section>)}
            {!sections.length && <p className="hint">{t('Nie ma takiego profilu.')}</p>}
            {naming === 'new' && field(freeName(t('Nowy profil')))}
          </div>
          <hr />
          <button data-field="new-profile" onClick={() => show('new')}><Plus size={18} /><span>{t('Nowy profil')}</span></button>
        </>}
        {view === 'new' && <>
          {back(t('Nowy profil'))}
          <button data-profile="empty" onClick={() => { show('list'); setNaming('new'); }}><Plus size={18} /><span>{t('Pusty profil')}</span></button>
          <button data-field="installed-profiles" onClick={() => { menu.setOpen(false); setInstalled(true); }}><MonitorCheck size={18} /><span>{t('Dla Twoich programów')}</span></button>
          <button data-field="gallery" onClick={() => { menu.setOpen(false); onGallery(); }}><Images size={18} /><span>{t('Z galerii')}</span></button>
          <hr />
          <p className="hint">{t('Gotowy profil ma na przyciskach najważniejsze funkcje programu i włącza się razem z nim.')}</p>
          {searchField(t('Szukaj programu lub gry'), () => { if (sets.length) pickReady(sets[0], false); else if (games.length) pickReady(games[0], true); })}
          <div className="profile-sections">
            {(games.length > 0 || !wanted) && <section><h3>{t('Gry')}</h3>
              {!wanted && <button data-field="game-profile" onClick={() => { menu.setOpen(false); setChoosing(true); }}><Gamepad2 size={18} /><span>{t('Dla zainstalowanej gry')}</span></button>}
              {games.map((set) => readyRow(set, true))}</section>}
            {sets.length > 0 && <section><h3>{t('Programy')}</h3>{sets.map((set) => readyRow(set, false))}</section>}
            {!sets.length && !games.length && <p className="hint">{t('Nie ma takiego programu.')}</p>}
          </div>
        </>}
        {target && <>
          {back(target.name)}
          <button onClick={() => { const { id } = target; show('list'); setNaming(id); }}><Pencil size={18} /><span>{t('Zmień nazwę')}</span></button>
          <button onClick={run((item) => onDefault(item, !item.isDefault))} title={t('Włącza się po uruchomieniu i gdy wyjdziesz z programu, który ma swój profil.')}>{target.isDefault ? <StarOff size={18} /> : <Star size={18} />}<span>{target.isDefault ? t('Przestań używać jako domyślny') : t('Ustaw jako domyślny')}</span></button>
          <button onClick={run((item) => onDuplicate(item, freeName(t('{0} kopia', item.name))))}><Copy size={18} /><span>{t('Duplikuj')}</span></button>
          <button data-field="fit-profile" onClick={run(onFit)} title={t('To, co obracają moduły, których nie masz, trafi też na te, które są podłączone. Nic nie znika.')}><Puzzle size={18} /><span>{t('Dopasuj do modułów')}</span></button>
          <button onClick={run(setGrouping)}><FolderInput size={18} /><span>{t('Przenieś do grupy')}</span></button>
          {onExport && <button onClick={run(onExport)}><Download size={18} /><span>{t('Zapisz do pliku')}</span></button>}
          {profiles.length > 1 && <><hr /><button className="danger" onClick={run(onDelete)}><Trash2 size={18} /><span>{t('Usuń profil')}</span></button></>}
        </>}
      </div>}
      {installed && <InstalledDialog profiles={profiles} onAccept={onInstalled} onClose={() => setInstalled(false)} notify={notify} />}
      {choosing && <GameDialog onPick={(game) => pickReady(setOfGame(game), true)} onClose={() => setChoosing(false)} notify={notify} />}
      {grouping && <GroupDialog profile={grouping} groups={groups} onClose={() => setGrouping(null)} onAccept={(group) => { setGrouping(null); if (group !== grouping.group) onGroup(grouping, group); }} />}
    </div>
  );
}

function GroupDialog({ profile, groups, onAccept, onClose }: { profile: Profile; groups: string[]; onAccept: (group?: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog className="dialog" ref={ref} onClose={onClose} aria-labelledby="group-title">
      <form onSubmit={(event) => { event.preventDefault(); if (name.trim()) onAccept(name.trim()); }}>
        <h2 id="group-title">{t('Przenieś do grupy: {0}', profile.name)}</h2>
        <p>{t('Grupy porządkują profile, na przykład Praca, Gry i Streaming.')}</p>
        {groups.length > 0 && <div className="field"><span>{t('Istniejące grupy')}</span><div className="group-chips">
          {groups.map((group) => <button key={group} type="button" className="chip" aria-pressed={group === profile.group} onClick={() => onAccept(group)}>{group}</button>)}
          {profile.group && <button type="button" className="chip" onClick={() => onAccept(undefined)}>{t('Bez grupy')}</button>}
        </div></div>}
        <label className="field"><span>{t('Nowa grupa')}</span><input className="input" maxLength={24} autoFocus value={name} placeholder={t('np. Praca')} onChange={(event) => setName(event.target.value)} /></label>
        <div className="dialog-buttons"><button type="button" className="button field-button" onClick={onClose}>{t('Anuluj')}</button><button className="button primary" disabled={!name.trim()}>{t('Przenieś')}</button></div>
      </form>
    </dialog>
  );
}
