import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, Download, Ellipsis, FolderInput, Pencil, Plus, Search, Star, StarOff, Trash2 } from 'lucide-react';
import { t } from './i18n';
import { freeName as findFreeName } from './names';
import { ActionIcon } from './icons';
import { ruleName } from './programProfiles';
import { PROGRAM_SETS, nameOf, type ProgramSet } from './programSets';
import type { Profile } from './types';
import { NameField, useMenu } from './ui';

/** With more profiles than this the list with a search is easier than the tabs. */
const LIST_FROM = 6;
/** Passing over the names must not open anything. */
const OPEN_DELAY = 450;
const CLOSE_DELAY = 350;
const MENU_WIDTH = 250;

interface ProfileTabsProps {
  profiles: Profile[];
  active: Profile;
  onActivate: (id: string) => void;
  onAdd: (name: string) => void;
  /** A profile with functions of a program. */
  onReady: (set: ProgramSet, name: string) => void;
  onDuplicate: (profile: Profile, name: string) => void;
  onRename: (profile: Profile, name: string) => void;
  onGroup: (profile: Profile, group?: string) => void;
  onDefault: (profile: Profile, on: boolean) => void;
  onExport?: (profile: Profile) => void;
  onDelete: (profile: Profile) => void;
}

const groupsOf = (profiles: Profile[]) => [...new Set(profiles.flatMap(({ group }) => group ?? []))].sort((a, b) => a.localeCompare(b));

export function ProfileTabs({ profiles, active, onActivate, onAdd, onReady, onDuplicate, onRename, onGroup, onDefault, onExport, onDelete }: ProfileTabsProps) {
  const [naming, setNaming] = useState<'new' | Profile | null>(null);
  const [grouping, setGrouping] = useState<Profile | null>(null);
  const options = useOptions();
  const groups = groupsOf(profiles);
  const shown = profiles.filter(({ group }) => group === active.group);
  const freeName = (base: string) => findFreeName(base, profiles.map((item) => item.name));
  const finish = (text: string) => {
    const name = text.trim();
    if (naming === 'new' && name) onAdd(freeName(name));
    else if (naming && naming !== 'new' && name && name !== naming.name) onRename(naming, freeName(name));
    setNaming(null);
  };
  const field = (initial: string) => <NameField key="naming" label={t('Nazwa profilu')} initial={initial} onFinish={finish} onCancel={() => setNaming(null)} />;
  const target = profiles.find(({ id }) => id === options.open?.id);
  const run = (action: (profile: Profile) => void) => () => { options.close(); if (target) action(target); };
  return (
    <div className="profiles">
      {(groups.length > 0 || profiles.length >= LIST_FROM) && <ProfileList profiles={profiles} groups={groups} active={active} onActivate={onActivate} />}
      <div className="tabs">
        {shown.map((item) => naming && naming !== 'new' && naming.id === item.id ? field(item.name) : (
          <div key={item.id} className="tab-box" {...options.anchor(item.id)}>
            <button className="tab" title={item.programs.length ? t('Włącza się przy: {0}', item.programs.map(ruleName).join(', ')) : undefined} aria-current={item.id === active.id ? 'true' : undefined} onClick={() => { options.close(); onActivate(item.id); }}>
              {item.isDefault && <Star size={14} aria-label={t('Profil domyślny')} />}{item.name}
            </button>
            {item.id === active.id && <button className="icon-button" title={t('Opcje profilu')} aria-label={t('Opcje profilu')} aria-expanded={options.open?.id === item.id} onClick={(event) => options.toggle(item.id, event.currentTarget.parentElement!)}><Ellipsis size={18} /></button>}
          </div>
        ))}
        {naming === 'new' && field(freeName(t('Nowy profil')))}
      </div>
      <NewProfile onEmpty={() => setNaming('new')} onReady={(set) => onReady(set, freeName(nameOf(set)))} />
      {options.open && target && <div className="menu profile-menu" data-profile={target.id} style={{ left: options.open.left }} {...options.menu}>
        <button onClick={run(setNaming)}><Pencil size={18} />{t('Zmień nazwę')}</button>
        <button onClick={run((item) => onDefault(item, !item.isDefault))} title={t('Włącza się po uruchomieniu i gdy wyjdziesz z programu, który ma swój profil.')}>{target.isDefault ? <StarOff size={18} /> : <Star size={18} />}{target.isDefault ? t('Przestań używać jako domyślny') : t('Ustaw jako domyślny')}</button>
        <button onClick={run((item) => onDuplicate(item, freeName(t('{0} kopia', item.name))))}><Copy size={18} />{t('Duplikuj')}</button>
        <button onClick={run(setGrouping)}><FolderInput size={18} />{t('Przenieś do grupy')}</button>
        {onExport && <button onClick={run(onExport)}><Download size={18} />{t('Zapisz do pliku')}</button>}
        {profiles.length > 1 && <button onClick={run(onDelete)}><Trash2 size={18} />{t('Usuń profil')}</button>}
      </div>}
      {grouping && <GroupDialog profile={grouping} groups={groups} onClose={() => setGrouping(null)} onAccept={(group) => { setGrouping(null); if (group !== grouping.group) onGroup(grouping, group); }} />}
    </div>
  );
}

/** The menu of a profile opens after resting on its name, with the right button or with the dots. */
function useOptions() {
  const [open, setOpen] = useState<{ id: string; left: number; hover: boolean } | null>(null);
  const timer = useRef(0);
  const ref = useRef<HTMLDivElement>(null);
  const later = (delay: number, action: () => void) => { window.clearTimeout(timer.current); timer.current = window.setTimeout(action, delay); };
  const stay = () => window.clearTimeout(timer.current);
  const close = () => { stay(); setOpen(null); };
  // The menu is outside of the tabs, because they cut off what sticks out.
  const show = (id: string, tab: Element, hover: boolean) => { stay(); setOpen({ id, hover, left: Math.max(8, Math.min(tab.getBoundingClientRect().left, window.innerWidth - MENU_WIDTH - 8)) }); };
  const leave = () => later(CLOSE_DELAY, () => setOpen((now) => now?.hover ? null : now));
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => { if (event.target instanceof Element && !ref.current?.contains(event.target) && !event.target.closest('.tab-box')) close(); };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    window.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('pointerdown', onPointer); window.removeEventListener('keydown', onKey); };
  }, [open]);
  return {
    open, close,
    toggle: (id: string, tab: Element) => { if (open?.id === id && !open.hover) close(); else show(id, tab, false); },
    anchor: (id: string) => ({
      onPointerEnter: (event: React.PointerEvent) => { const tab = event.currentTarget; if (open?.id === id) stay(); else if (event.pointerType === 'mouse') later(OPEN_DELAY, () => show(id, tab, true)); },
      onPointerLeave: leave,
      onContextMenu: (event: React.MouseEvent) => { event.preventDefault(); show(id, event.currentTarget, false); },
    }),
    menu: { ref, onPointerEnter: stay, onPointerLeave: leave },
  };
}

function NewProfile({ onEmpty, onReady }: { onEmpty: () => void; onReady: (set: ProgramSet) => void }) {
  const menu = useMenu();
  const [search, setSearch] = useState('');
  const wanted = search.trim().toLowerCase();
  const sets = PROGRAM_SETS.filter((set) => nameOf(set).toLowerCase().includes(wanted));
  const pick = (action: () => void) => { menu.setOpen(false); action(); };
  return (
    <div className="menu-anchor new-profile" ref={menu.ref}>
      <button className="icon-button" title={t('Nowy profil')} aria-label={t('Nowy profil')} aria-expanded={menu.open} onClick={() => { setSearch(''); menu.setOpen(!menu.open); }}><Plus size={18} /></button>
      {menu.open && <div className="menu profile-list">
        <button data-profile="empty" onClick={() => pick(onEmpty)}><Plus size={18} />{t('Pusty profil')}</button>
        <hr />
        <p className="hint">{t('Gotowy profil ma na przyciskach najważniejsze funkcje programu i włącza się razem z nim.')}</p>
        <label className="search"><Search size={18} /><input className="input" value={search} placeholder={t('Szukaj programu')} aria-label={t('Szukaj programu')} onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter' && sets.length) pick(() => onReady(sets[0])); }} /></label>
        <div className="profile-sections">
          {sets.map((set) => <button key={set.id} data-profile={set.id} onClick={() => pick(() => onReady(set))}><ActionIcon action={{ type: 'keys', icon: set.icon }} size={18} />{nameOf(set)}</button>)}
          {!sets.length && <p className="hint">{t('Nie ma takiego programu.')}</p>}
        </div>
      </div>}
    </div>
  );
}

function ProfileList({ profiles, groups, active, onActivate }: { profiles: Profile[]; groups: string[]; active: Profile; onActivate: (id: string) => void }) {
  const menu = useMenu();
  const [search, setSearch] = useState('');
  const wanted = search.trim().toLowerCase();
  const sections = [...groups, undefined].map((group) => ({ group, items: profiles.filter((item) => item.group === group && `${item.name} ${group ?? ''}`.toLowerCase().includes(wanted)) })).filter(({ items }) => items.length);
  const pick = (id: string) => { menu.setOpen(false); onActivate(id); };
  return (
    <div className="menu-anchor" ref={menu.ref}>
      <button className="button quiet group-button" title={t('Wszystkie profile')} aria-expanded={menu.open} onClick={() => { setSearch(''); menu.setOpen(!menu.open); }}>{active.group ?? (groups.length ? t('Bez grupy') : t('Wszystkie'))}<ChevronDown size={16} /></button>
      {menu.open && <div className="menu profile-list">
        <label className="search"><Search size={18} /><input className="input" autoFocus value={search} placeholder={t('Szukaj profilu')} aria-label={t('Szukaj profilu')} onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter' && sections.length) pick(sections[0].items[0].id); }} /></label>
        <div className="profile-sections">
          {sections.map(({ group, items }) => <section key={group ?? ''}>
            {groups.length > 0 && <h3>{group ?? t('Bez grupy')}</h3>}
            {items.map((item) => <button key={item.id} aria-current={item.id === active.id ? 'true' : undefined} onClick={() => pick(item.id)}><span>{item.name}</span>{item.isDefault && <Star size={14} aria-label={t('Profil domyślny')} />}{item.id === active.id && <Check size={16} />}</button>)}
          </section>)}
          {!sections.length && <p className="hint">{t('Nie ma takiego profilu.')}</p>}
        </div>
      </div>}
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
