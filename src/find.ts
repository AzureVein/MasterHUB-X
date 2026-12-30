import { aboutAction } from './actionHelp.ts';
import { hasMenu, isMenuSlot, menuSlots } from './dialMenu.ts';
import { currentLanguage, t } from './i18n.ts';
import { INTEGRATIONS, INTEGRATION_IDS, type IntegrationId } from './integrations.ts';
import { ROOT_PAGE, pageName, viewPage } from './keyPages.ts';
import { ACTIONS, ACTION_TYPES, actionName, actionTitle, controlName, gesturesOf, paramText, type NameLookup } from './model.ts';
import { MOMENTS } from './moments.ts';
import { PROGRAM_SETS, functionAction, nameOf } from './programSets.ts';
import { thenText, whenText } from './rules.ts';
import type { Action, ActionType, Gesture, Macro, PageId, Profile, Rule, ThemePart } from './types.ts';
import { WARNINGS } from './moduleLights.ts';

/** Where a found item leads. */
/** A part of the page with themes. */
export interface LookPlace {
  tab?: 'themes' | 'pages' | 'more';
  /** A part of the theme to edit. */
  edit?: ThemePart;
  /** Id of the theme, unless it is the one of the open page. */
  theme?: string;
  /** The light to edit. */
  light?: string;
  /** Opens the screen saver on the last tab. */
  saver?: true;
}

export interface Place {
  page: PageId;
  /** The window for reporting a problem or an idea. */
  report?: true;
  profileId?: string;
  pageId?: string;
  control?: string;
  gesture?: Gesture;
  /** An action to look for in the library. */
  action?: ActionType;
  search?: string;
  dialSettings?: true;
  macroId?: string;
  ruleId?: string;
  automation?: 'macros' | 'programs' | 'rules';
  integration?: IntegrationId;
  look?: LookPlace;
  /** A heading or a setting to scroll to, as it is written in the window. */
  text?: string;
}
export type FoundKind = 'profile' | 'page' | 'control' | 'action' | 'macro' | 'rule' | 'setting';
export interface Found { id: string; kind: FoundKind; title: string; where: string; /** Other words that people use for it. */ words?: string; action?: Action; place: Place }

/** Without capital letters and accents, because people type without them. */
export const plain = (text: string) => text.toLowerCase().replace(/\u0142/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** How well a word fits: the start of the title, the start of one of its words, other words, the middle, and an inflected end. 0 is not at all. */
function fit(word: string, title: string, rest: string): number {
  if (title.startsWith(word)) return 5;
  if (title.includes(` ${word}`)) return 4;
  if (` ${rest}`.includes(` ${word}`)) return 3;
  if (word.length > 2 && title.includes(word)) return 2;
  const stem = word.length > 7 ? word.slice(0, -3) : word.length > 5 ? word.slice(0, -2) : '';
  return stem && ` ${title} ${rest}`.includes(` ${stem}`) ? 1 : 0;
}

/** Items that every word fits, the best first. The order of the items decides between equal ones. */
export function search(items: Found[], text: string, most = 12): Found[] {
  const words = plain(text).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return items.map((item, order) => {
    const title = plain(item.title);
    const scores = words.map((word) => fit(word, title, plain(`${item.words ?? ''} ${item.where}`)));
    const score = scores.includes(0) ? 0 : scores.reduce((sum, value) => sum + value, 0) / words.length + (title === words.join(' ') ? 3 : 0);
    return { item, order, score };
  }).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score || a.order - b.order).slice(0, most).map(({ item }) => item);
}

/** Settings of the application: the text in the window and other words for it, without accents. */
export const SETTINGS: [text: string, words?: string][] = [
  ['Język programu', 'angielski polski english language'], ['Zaznaczaj element, którego używasz'], ['Podświetlaj następny przycisk', 'nawyki podpowiedz uczy sie next key habits'], ['Łącz ze sprzętem po uruchomieniu', 'automatyczne polaczenie connect'],
  ['Wygaś moduły, gdy nikogo nie ma', 'uspienie wygaszacz sleep dark'], ['Wygaś moduły po zablokowaniu komputera', 'blokada lock'],
  ['Światła, które ostrzegają', 'nagrywanie rozmowa mikrofon kolor bazy warning'], ['Język i praca w tle', 'autostart uruchamianie z windows zamkniecie okna background'], ['Profile i kopie', 'kopia zapasowa przywroc wczytaj import eksport backup'],
  ['Pokazuj okienko głośności Windows'], ['Wolne pokrętło przejmuje grający program'], ['Pobieraj ikony stron internetowych', 'favicon www'],
  ['Czas przytrzymania', 'hold'], ['Czas dwukliku', 'double'], ['Próg faderów', 'plywanie drganie suwak threshold jitter'], ['Zegar na ekranach', '12 24 godziny am pm clock hours'], ['Diagnostyka', 'moduly stan sprzetu'], ['Dziennik modułów', 'log plik rozlaczenia bledy'], ['Ostatnie zdarzenia ze sprzętu', 'log'],
  ['Aktualizacje', 'nowa wersja update'], ['O programie', 'autorzy licencja about'],
];
/** Settings of the dial, in its own tab in the Studio. */
const dialSettings = () => [...Object.values(MOMENTS).map(({ name }) => name), 'Co liczy się jako utwór', 'Najkrótsze nagranie', 'Pokazuj na Dialu, czym sterujesz', 'Przytrzymany przycisk oddaje swoją wartość Dialowi'];

interface Contents { profiles: Profile[]; macros: Macro[]; rules: Rule[]; names: NameLookup }

/** Everything that the window can show, in the order of importance. */
export function findable({ profiles, macros, rules, names }: Contents): Found[] {
  const found: Found[] = [];
  const add = (kind: FoundKind, title: string, where: string, place: Place, more: Pick<Found, 'words' | 'action'> = {}) => found.push({ id: String(found.length), kind, title, where, place, ...more });
  for (const { id, name, group } of profiles) add('profile', name, group ? `${t('Profil')} · ${group}` : t('Profil'), { page: 'studio', profileId: id });
  for (const profile of profiles) {
    const nameOfPage: NameLookup = (type, id) => type === 'page' ? pageName(profile, id) : names(type, id);
    for (const pageId of [ROOT_PAGE, ...profile.pages.map(({ id }) => id)]) {
      const view = viewPage(profile, pageId);
      const page = pageName(profile, pageId) || 'Folder';
      if (pageId !== ROOT_PAGE) add('page', page, `${t('Strona')} · ${profile.name}`, { page: 'studio', profileId: profile.id, pageId });
      for (const [control, own] of Object.entries(view.bindings)) {
        const keys = control.startsWith('button-');
        // Everything but the keys is the same on every page.
        if (!keys && pageId !== ROOT_PAGE) continue;
        for (const [gesture, action] of Object.entries(own) as [Gesture, Action][]) {
          if (isMenuSlot(gesture) !== hasMenu(profile, control)) continue;
          const label = gesture === 'press' || !keys ? view.looks[control]?.label?.replace(/\s+/g, ' ') : undefined;
          const detail = paramText(action, nameOfPage);
          const title = label || (detail && detail !== actionTitle(action) ? `${actionTitle(action)}: ${detail}` : actionTitle(action));
          const how = isMenuSlot(gesture) ? t('Funkcja {0}', menuSlots(own).indexOf(gesture) + 1) : gesturesOf(control).find(([id]) => id === gesture)?.[1];
          add('control', title, [controlName(control), how, keys ? page : '', profile.name].filter(Boolean).join(' · '), { page: 'studio', profileId: profile.id, pageId, control, gesture }, { action, words: `${actionTitle(action)} ${detail ?? ''}` });
        }
      }
    }
  }
  for (const { id, name } of macros) add('macro', name, t('Makro'), { page: 'automation', automation: 'macros', macroId: id });
  for (const rule of rules) add('rule', `${whenText(rule.when)}: ${thenText(rule, names)}`, t('Reguła'), { page: 'automation', automation: 'rules', ruleId: rule.id });
  for (const type of ACTION_TYPES) {
    const { integration, menuOnly } = ACTIONS[type];
    if (!menuOnly) add('action', actionName(type), integration ? `${t('Akcja')} · ${INTEGRATIONS[integration].name}` : t('Akcja'), { page: 'studio', action: type, search: actionName(type) }, { action: { type }, words: aboutAction(type) });
  }
  for (const set of PROGRAM_SETS) for (const item of set.functions) add('action', nameOf(item), nameOf(set), { page: 'studio', action: 'keys', search: `${nameOf(item)} ${nameOf(set)}` }, { action: functionAction(item), words: item.keys.replaceAll(' + ', ' ') });
  // The other words are in both languages, so only the title is translated.
  for (const [text, words] of SETTINGS) add('setting', t(text), t('Ustawienia'), { page: 'settings', text: t(text) }, { words: currentLanguage() === 'en' ? `${words ?? ''} ${text}` : words });
  add('setting', t('Zgłoś problem lub pomysł'), 'MasterHUB X', { page: 'studio', report: true }, { words: 'blad bug report sugestia kontakt github' });
  for (const { name } of Object.values(WARNINGS)) add('setting', t(name), t('Ustawienia'), { page: 'settings', text: t(name) }, { words: t('Światła, które ostrzegają') });
  for (const text of dialSettings()) add('setting', t(text), 'IPS Dial', { page: 'studio', control: 'dial', dialSettings: true, text: t(text) });
  add('setting', t('Zapis w chmurze'), t('Ustawienia'), { page: 'settings', text: t('Zapis w chmurze') }, { words: 'onedrive google drive dysk dropbox chmura synchronizacja drugi komputer konto cloud sync' });
  const look = t('Wygląd i oświetlenie');
  add('setting', t('Motywy'), look, { page: 'look', look: { tab: 'themes' } }, { words: 'styl kolory themes style' });
  add('setting', t('Motywy stron'), look, { page: 'look', look: { tab: 'pages' } }, { words: 'folder strona pages' });
  add('setting', t('Tło przycisków'), look, { page: 'look', look: { edit: 'background' } }, { words: 'obraz tapeta gradient wallpaper background' });
  add('setting', t('Światło modułów'), look, { page: 'look', look: { edit: 'lights' } }, { words: 'podswietlenie oswietlenie rgb led kolor efekt tecza baza pokretla fadery lights' });
  add('setting', t('Zmiana strony'), look, { page: 'look', look: { tab: 'more' } }, { words: 'animacja ruch motion' });
  add('setting', t('Jasność ekranów'), look, { page: 'look', look: { tab: 'more' } }, { words: 'przyciski dial brightness' });
  add('setting', t('Tryb nocny'), look, { page: 'look', look: { tab: 'more' } }, { words: 'dzien noc przyciemnij wieczor godziny night dark dim' });
  add('setting', t('Ruchome tła'), look, { page: 'look', look: { tab: 'more' } }, { words: 'scena animacja plynnosc klatki bateria gra live scene motion' });
  add('setting', t('Wygaszacz ekranów'), look, { page: 'look', look: { tab: 'more', saver: true } }, { words: 'zegar godzina bezczynnosc screen saver clock idle' });
  add('setting', t('Test modułów'), t('Ustawienia'), { page: 'settings', text: t('Test modułów') }, { words: 'diagnostyka sprawdz przycisk nie dziala uszkodzony check broken' });
  add('setting', t('Profile i strony'), t('Automatyzacje'), { page: 'automation', automation: 'programs' }, { words: 'program wlacza profil' });
  for (const id of INTEGRATION_IDS) add('setting', t(INTEGRATIONS[id].name), t('Integracje'), { page: 'integrations', integration: id });
  return found;
}
