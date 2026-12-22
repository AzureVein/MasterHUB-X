import { useState } from 'react';
import { Ellipsis, Pencil, Plus, Trash2 } from 'lucide-react';
import { ROOT_PAGE, newPage, removePage } from './keyPages';
import type { EditProfile } from './Studio';
import type { Profile } from './types';
import { NameField, freeName, useMenu } from './ui';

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
  const names = profile.pages.map((item) => item.name);
  const add = () => {
    const added = newPage(`page-${Date.now()}`, freeName(`Strona ${profile.pages.length + 2}`, names));
    edit((current) => ({ ...current, pages: [...current.pages, added] }), { message: `Dodano stronę: ${added.name}` });
    onPage(added.id);
  };
  const rename = (text: string) => {
    const name = text.trim();
    setNaming(false);
    if (page && name && name !== page.name) edit((current) => ({ ...current, pages: current.pages.map((item) => item.id === page.id ? { ...item, name: freeName(name, names) } : item) }), { message: `Zmieniono nazwę strony na: ${name}` });
  };
  const remove = () => {
    menu.setOpen(false);
    onPage(ROOT_PAGE);
    edit((current) => removePage(current, pageId), { message: `Usunięto stronę: ${page!.name}` });
  };
  return (
    <div className="page-strip" role="group" aria-label="Strony przycisków">
      <span>Strona przycisków</span>
      {[{ id: ROOT_PAGE, name: 'Główna' }, ...profile.pages].map((item) => naming && item.id === pageId
        ? <NameField key={item.id} label="Nazwa strony" initial={item.name} onFinish={rename} onCancel={() => setNaming(false)} />
        : <button key={item.id} className="chip" aria-pressed={item.id === (page?.id ?? ROOT_PAGE)} onClick={() => onPage(item.id)}>{item.name}</button>)}
      {page && <div className="menu-anchor" ref={menu.ref}>
        <button className="icon-button" title="Opcje strony" aria-label="Opcje strony" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}><Ellipsis size={18} /></button>
        {menu.open && <div className="menu">
          <button onClick={() => { menu.setOpen(false); setNaming(true); }}><Pencil size={18} />Zmień nazwę</button>
          <button onClick={remove}><Trash2 size={18} />Usuń stronę</button>
        </div>}
      </div>}
      <button className="icon-button" title="Nowa strona przycisków" aria-label="Nowa strona przycisków" onClick={add}><Plus size={18} /></button>
    </div>
  );
}
