import { Fragment, useState } from 'react';
import { ChevronRight, Ellipsis, Pencil, Plus, Trash2 } from 'lucide-react';
import { PARENT_PAGE, ROOT_PAGE, newPage, pageName, pagePath, removePage, targetPage, topPages } from './keyPages';
import type { EditProfile } from './Studio';
import type { Profile } from './types';
import { freeName } from './names';
import { NameField, useMenu } from './ui';
import { t } from './i18n';

interface PageStripProps {
  profile: Profile;
  pageId: string;
  onPage: (id: string) => void;
  edit: EditProfile;
}

/** Pages of the keys. Opening one here also opens it on the hardware. */
export function PageStrip({ profile, pageId, onPage, edit }: PageStripProps) {
  const menu = useMenu();
  const [naming, setNaming] = useState(false);
  const page = profile.pages.find((item) => item.id === pageId);
  const pages = topPages(profile);
  const names = pages.map((item) => item.name);
  const [top, ...folders] = pagePath(profile, page?.id ?? ROOT_PAGE);
  const chip = (id: string, name: string, pressed: boolean) => naming && id === pageId
    ? <NameField key={id} label={t('Nazwa')} initial={name} onFinish={rename} onCancel={() => setNaming(false)} />
    : <button key={id} className="chip" aria-pressed={pressed} onClick={() => onPage(id)}>{name}</button>;
  const add = () => {
    const added = newPage(`page-${Date.now()}`, freeName(t('Strona {0}', pages.length + 2), names));
    edit((current) => ({ ...current, pages: [...current.pages, added] }), { message: t('Dodano stronę: {0}', added.name) });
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
    edit((current) => removePage(current, pageId), { message: t(page!.parent ? 'Usunięto folder: {0}' : 'Usunięto stronę: {0}', page!.name) });
  };
  return (
    <div className="page-strip" role="group" aria-label={t('Strony przycisków')}>
      <span>{t('Strona przycisków')}</span>
      {[ROOT_PAGE, ...pages.map((item) => item.id)].map((id) => <Fragment key={id}>
        {chip(id, pageName(profile, id)!, id === top && !folders.length)}
        {id === top && folders.map((folder, index) => <Fragment key={folder}><ChevronRight size={16} aria-hidden />{chip(folder, pageName(profile, folder) || 'Folder', index === folders.length - 1)}</Fragment>)}
      </Fragment>)}
      {page && <div className="menu-anchor" ref={menu.ref}>
        <button className="icon-button" title={t('Opcje otwartej strony')} aria-label={t('Opcje otwartej strony')} aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}><Ellipsis size={18} /></button>
        {menu.open && <div className="menu">
          <button onClick={() => { menu.setOpen(false); setNaming(true); }}><Pencil size={18} />{t('Zmień nazwę')}</button>
          <button onClick={remove}><Trash2 size={18} />{t(page.parent ? 'Usuń folder' : 'Usuń stronę')}</button>
        </div>}
      </div>}
      <button className="icon-button" title={t('Nowa strona przycisków')} aria-label={t('Nowa strona przycisków')} onClick={add}><Plus size={18} /></button>
    </div>
  );
}
