import { ArrowLeft } from 'lucide-react';
import { ActionIcon } from './icons';
import { t } from './i18n';
import { PARENT_PAGE } from './keyPages';
import { SHEET_NAMES, type OpenSheet } from './sheet';
import type { ActionType, Bindings } from './types';

const ICONS: Record<OpenSheet['kind'], ActionType> = { windows: 'windows', clips: 'clips', games: 'game', tabs: 'tabs' };
const PRESS: Record<OpenSheet['kind'], [press: string, hold?: string]> = {
  windows: ['Przechodzi do okna', 'Podgląda okno, dopóki trzymasz'], clips: ['Wkleja', 'Przypina na liście albo odpina'], games: ['Uruchamia grę albo do niej przechodzi'], tabs: ['Przechodzi do karty', 'Zamyka kartę'],
};

/** What a key of an open list does. The functions of the page under it are not shown, so nobody changes them by mistake. */
export function SheetPanel({ sheet, own, pageName }: { sheet: OpenSheet; /** Of the chosen key. */ own?: Bindings; pageName: string }) {
  const { type, param } = own?.press ?? {};
  const [press, hold] = !own?.press ? [undefined] : type === 'page' ? [param === PARENT_PAGE ? 'Zamyka listę' : 'Pokazuje dalszą część listy'] : param === 'clear' ? ['Opróżnia schowek i listę. Przypięte rzeczy zostają.'] : PRESS[sheet.kind];
  return (
    <aside className="side" aria-label={t('Ustawienia elementu')} data-field="sheet">
      <header className="side-head"><ActionIcon action={{ type: ICONS[sheet.kind] }} size={24} /><div><h1>{t(SHEET_NAMES[sheet.kind])}</h1><small>{sheet.pages > 1 ? t('Lista na przyciskach, strona {0} z {1}', sheet.page + 1, sheet.pages) : t('Lista na przyciskach')}</small></div></header>
      <div className="side-scroll">
        {press ? <dl className="sheet-key"><div><dt>{t('Naciśnięcie')}</dt><dd>{t(press)}</dd></div>{hold && <div><dt>{t('Przytrzymanie')}</dt><dd>{t(hold)}</dd></div>}</dl>
          : own && <p className="hint">{t('Ten przycisk jest teraz pusty.')}</p>}
        <p className="hint">{t('Program układa tę listę sam, dlatego nie zmienia się tu jej przycisków. Strona „{0}” czeka pod nią bez zmian.', pageName)}</p>
        <button className="button" data-field="close-sheet" onClick={sheet.close}><ArrowLeft size={18} />{t('Wróć do strony')}</button>
      </div>
    </aside>
  );
}
