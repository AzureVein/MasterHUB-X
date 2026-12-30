import { useState } from 'react';
import { Bell, Check, ChevronDown, Layers, Lightbulb, Pencil, Server } from 'lucide-react';
import type { Hub, HubSetup } from './hubs';
import { t } from './i18n';
import { NameField, useMenu } from './ui';

export const hubTitle = (hub: Pick<Hub, 'name'> | undefined, index: number): string => hub?.name ?? (index ? t('Baza {0}', index + 1) : t('Główna baza'));

interface HubMenuProps {
  hubs: Hub[];
  /** The base that the window shows. */
  focus: number;
  setup?: HubSetup;
  /** The base whose dial tells the news. Empty: the one that was used last. */
  newsOn: string;
  onFocus: (index: number) => void;
  onName: (name: string) => void;
  /** The base shows the profile of the main one. */
  onSame: (same: boolean) => void;
  onNews: (unit: string) => void;
  onPoint: () => void;
}

/** Which base the window shows, with the settings of that base. Only with several of them. */
export function HubMenu({ hubs, focus, setup, newsOn, onFocus, onName, onSame, onNews, onPoint }: HubMenuProps) {
  const menu = useMenu();
  const [naming, setNaming] = useState(false);
  const hub = hubs[focus];
  const title = hubTitle(hub, focus);
  const same = setup?.profileId === undefined;
  const news = newsOn === hub.unit;
  const check = (on: boolean) => on ? <Check size={16} /> : null;
  return (
    <div className="menu-anchor hubs" ref={menu.ref}>
      <button className="button profile-button" data-field="hubs" title={t('Baza: {0}', title)} aria-expanded={menu.open} onClick={() => { setNaming(false); menu.setOpen(!menu.open); }}><Server size={18} /><span>{title}</span><ChevronDown size={18} /></button>
      {menu.open && <div className="menu">
        {hubs.map((item, index) => <button key={item.unit || index} data-hub={index} aria-current={index === focus ? 'true' : undefined} onClick={() => { menu.setOpen(false); onFocus(index); }}><Server size={18} /><span>{hubTitle(item, index)}</span>{check(index === focus)}</button>)}
        <hr />
        <button data-field="which-hub" onClick={onPoint} title={t('Baza pokazuje na chwilę swój numer i mruga na biało.')}><Lightbulb size={18} /><span>{t('Która to baza?')}</span></button>
        {naming ? <NameField label={t('Nazwa bazy')} initial={title} onFinish={(name) => { setNaming(false); onName(name.trim()); }} onCancel={() => setNaming(false)} />
          : <button data-field="name-hub" onClick={() => setNaming(true)}><Pencil size={18} /><span>{t('Zmień nazwę')}</span></button>}
        {focus > 0 && <button role="menuitemcheckbox" aria-checked={same} data-field="same-profile" title={t('Wyłącz, żeby ta baza miała własny profil.')} onClick={() => onSame(!same)}><Layers size={18} /><span>{t('Ten sam profil co na głównej')}</span>{check(same)}</button>}
        <button role="menuitemcheckbox" aria-checked={news} data-field="news-hub" title={t('Bez tego powiadomienia pokazuje dial bazy użytej jako ostatnia.')} onClick={() => onNews(news ? '' : hub.unit)}><Bell size={18} /><span>{t('Powiadomienia zawsze tutaj')}</span>{check(news)}</button>
      </div>}
    </div>
  );
}
