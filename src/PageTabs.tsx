import { Fragment, useEffect, useRef, useState } from 'react';
import { ChevronDown, Copy, Ellipsis, Folder, Pencil, Plus, Trash2 } from 'lucide-react';
import { PARENT_PAGE, ROOT_PAGE, newPage, pageName, pagePath, removePage, targetPage, topPages } from './keyPages';
import { copyPage } from './controls';
import type { EditProfile, KeyPage, Profile } from './types';
import { freeName } from './names';
import { NameField, useMenu } from './ui';
import { t } from './i18n';

interface PageTabsProps {
  profile: Profile;
  profiles: Profile[];
  /** Folders that a macro or a rule opens. */
  kept: string[];
  pageId: string;
  onPage: (id: string) => void;
  edit: EditProfile;
  /** Pages can be added, renamed and removed. */
  editable: boolean;
}

/** Pages of the keys. Opening one here also opens it on the hardware. A folder has a tab only while it is open. */
export function PageTabs({ profile, profiles, kept, pageId, onPage, edit, editable }: PageTabsProps) {
  const menu = useMenu();
  const adding = useMenu();
  const [copying, setCopying] = useState(false);
  const [naming, setNaming] = useState(false);
  const page = profile.pages.find((item) => item.id === pageId);
  const pages = topPages(profile);
  const names = pages.map((item) => item.name);
  const [top, ...folders] = pagePath(profile, page?.id ?? ROOT_PAGE);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { void list.current?.querySelector('[aria-current]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' }); }, [pageId]);
  const tab = (id: string, name: string, folder = false) => naming && id === pageId
    ? <NameField key={id} label={t('Nazwa')} initial={name} onFinish={rename} onCancel={() => setNaming(false)} />
    : <button key={id} className="tab" data-page={id} title={folder ? pagePath(profile, id).map((item) => pageName(profile, item) || t('Folder')).join(' › ') : undefined} aria-current={id === pageId ? 'true' : undefined} onClick={() => onPage(id)}>{folder && <Folder size={16} />}{name}</button>;
  const add = (create: (id: string, name: string) => KeyPage[], wanted = t('Strona {0}', pages.length + 2)) => {
    adding.setOpen(false);
    const [added, ...folders] = create(`page-${Date.now()}`, freeName(wanted, names));
    edit((current) => ({ ...current, pages: [...current.pages, added, ...folders] }), { message: t('Dodano stronę: {0}', added.name) });
    onPage(added.id);
  };
  const rename = (text: string) => {
    const name = text.trim();
    setNaming(false);
    if (page && name && name !== page.name) edit((current) => ({ ...current, pages: current.pages.map((item) => item.id === page.id ? { ...item, name: page.parent ? name : freeName(name, names) } : item) }), { message: t('Zmieniono nazwę na: {0}', name) });
  };
  const remove = () => {
    menu.setOpen(false);
    onPage(targetPage(profile, pageId, PARENT_PAGE) ?? ROOT_PAGE);
    edit((current) => removePage(current, pageId, kept), { message: t(page!.parent ? 'Usunięto folder: {0}' : 'Usunięto stronę: {0}', page!.name) });
  };
  return (
    <div className="page-tabs" role="group" aria-label={t('Strony przycisków')}>
      <div className="tabs" ref={list}>
        {[ROOT_PAGE, ...pages.map((item) => item.id)].map((id) => <Fragment key={id}>
          {tab(id, pageName(profile, id)!)}
          {id === top && folders.slice(-2).map((folder) => tab(folder, pageName(profile, folder) || t('Folder'), true))}
        </Fragment>)}
      </div>
      {editable && page && <div className="menu-anchor" ref={menu.ref}>
        <button className="icon-button" title={t('Opcje otwartej strony')} aria-label={t('Opcje otwartej strony')} aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}><Ellipsis size={18} /></button>
        {menu.open && <div className="menu">
          <button onClick={() => { menu.setOpen(false); setNaming(true); }}><Pencil size={18} /><span>{t('Zmień nazwę')}</span></button>
          <button className="danger" onClick={remove}><Trash2 size={18} /><span>{t(page.parent ? 'Usuń folder' : 'Usuń stronę')}</span></button>
        </div>}
      </div>}
      {editable && <div className="menu-anchor" ref={adding.ref}>
        <button className="icon-button" title={t('Nowa strona przycisków')} aria-label={t('Nowa strona przycisków')} aria-expanded={adding.open} onClick={() => adding.setOpen(!adding.open)}><Plus size={18} /></button>
        {adding.open && <div className="menu">
          <button onClick={() => add((id, name) => [newPage(id, name)])}><Plus size={18} /><span>{t('Pusta strona')}</span></button>
          <button onClick={() => { adding.setOpen(false); setCopying(true); }}><Copy size={18} /><span>{t('Kopia innej strony')}</span></button>
        </div>}
      </div>}
      {copying && <CopyPageDialog profile={profile} profiles={profiles} pageId={pageId} onClose={() => setCopying(false)} onCopy={(source, from) => {
        let folder = 0;
        add((id, name) => copyPage(source, from, profile, name, () => folder++ ? `${id}-${folder}` : id), pageName(source, from) || 'Folder');
      }} />}
    </div>
  );
}

/** Any page or folder of any profile. */
function CopyPageDialog({ profile, profiles, pageId, onCopy, onClose }: { profile: Profile; profiles: Profile[]; pageId: string; onCopy: (source: Profile, pageId: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [source, setSource] = useState({ id: profile.id, page: pageId });
  useEffect(() => ref.current?.showModal(), []);
  // The open profile is shown as it stands now, which does not change its pages.
  const from = profiles.find((item) => item.id === source.id) ?? profile;
  const path = (id: string) => pagePath(from, id).map((item) => pageName(from, item) || t('Folder')).join(' › ');
  return (
    <dialog className="dialog" ref={ref} onClose={onClose} aria-labelledby="copy-page-title">
      <h2 id="copy-page-title">{t('Kopia innej strony')}</h2>
      <p className="hint">{t('Nowa strona dostanie te same przyciski, z wyglądem i zawartością folderów.')}</p>
      <label className="field"><span>{t('Profil')}</span><div className="select"><select className="input" data-field="copy-profile" value={source.id} onChange={(event) => setSource({ id: event.target.value, page: ROOT_PAGE })}>
        {profiles.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select><ChevronDown size={18} /></div></label>
      <label className="field"><span>{t('Strona przycisków')}</span><div className="select"><select className="input" data-field="copy-page" value={source.page} onChange={(event) => setSource({ ...source, page: event.target.value })}>
        {[ROOT_PAGE, ...from.pages.map(({ id }) => id)].map((id) => <option key={id} value={id}>{path(id)}</option>)}
      </select><ChevronDown size={18} /></div></label>
      <div className="dialog-buttons"><button className="button field-button" onClick={onClose}>{t('Anuluj')}</button><button className="button primary" onClick={() => { onCopy(from, source.page); onClose(); }}><Copy size={18} />{t('Utwórz kopię')}</button></div>
    </dialog>
  );
}
