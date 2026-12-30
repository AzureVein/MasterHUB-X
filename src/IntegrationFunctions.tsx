import { ChevronRight, Info } from 'lucide-react';
import { useContext } from 'react';
import { aboutAction } from './actionHelp';
import { t } from './i18n';
import { ActionIcon } from './icons';
import { SHARED_WITH, WORKS_WITH, type IntegrationId } from './integrations';
import { ACTIONS, ACTION_TYPES, actionName } from './model';
import { PlaylistSet } from './PlaylistSet';
import type { Playlist } from './spotify';
import type { ActionType } from './types';
import { ObsContext } from './useObs';

/** What other programs can do through the local API. They are not actions, so they cannot be put on a key. */
const API_FUNCTIONS = [
  ['Uruchamianie i zatrzymywanie makr', 'Inny program uruchamia albo zatrzymuje makro, które masz w zakładce Automatyzacje.'],
  ['Zmiana profilu', 'Inny program włącza wybrany profil modułów.'],
  ['Odczyt stanu', 'Inny program sprawdza, który profil jest włączony i które makra właśnie działają.'],
];

/** How the function is used: some need a screen, and some are turned or moved. */
const usedBy = (type: ActionType) => ACTIONS[type].kind === 'turn' ? t('Pokrętło, rolka lub fader') : ACTIONS[type].display ? t('Przycisk lub Dial') : t('Naciśnięcie');

/** Everything that the integration can do, before anything is connected. A click leads to the function in the Studio. */
export function IntegrationFunctions({ id, onOpen, onMusicSet, onClaudeSet, onObsSet, onPlaylists, notify }: { id: IntegrationId; onOpen: (type: ActionType) => void; /** Puts the song and the buttons of the player on the keys. */ onMusicSet: () => void; onClaudeSet: () => void; onObsSet: () => void; onPlaylists: (lists: Playlist[]) => void; notify: (message: string) => void }) {
  const obs = useContext(ObsContext);
  const own = ACTION_TYPES.filter((type) => ACTIONS[type].integration === id || SHARED_WITH[id]?.includes(type));
  const also = WORKS_WITH[id] ?? [];
  const list = (types: ActionType[]) => (
    <div className="group functions">
      {types.map((type) => (
        <button key={type} className="row" data-function-of={type} onClick={() => onOpen(type)}>
          <ActionIcon action={{ type }} size={20} /><span>{actionName(type)}<small>{aboutAction(type)}</small></span><em>{usedBy(type)}</em><ChevronRight size={18} />
        </button>
      ))}
    </div>
  );
  if (id === 'api') return (
    <><h2>{t('Co można zrobić')}</h2>
      <div className="group functions">{API_FUNCTIONS.map(([name, about]) => <div key={name} className="row"><Info size={20} /><span>{t(name)}<small>{t(about)}</small></span></div>)}</div></>
  );
  return (
    <>
      {id === 'spotify' && <div className="group"><div className="row" data-field="music-set"><span>{t('Gotowy zestaw muzyczny')}<small>{t('Okładka z tytułem, a pod nią poprzedni, pauza i następny. Zajmie dziewięć wolnych przycisków albo nowy folder.')}</small></span>
        <button className="button field-button" onClick={onMusicSet}>{t('Ustaw na przyciskach')}</button></div>
        <PlaylistSet onPick={onPlaylists} notify={notify} /></div>}
      {id === 'obs' && <div className="group"><div className="row" data-field="obs-set"><span>{t('Gotowy zestaw')}<small>{obs.phase === 'connected' ? t('Twoje sceny, nagrywanie, transmisja, dźwięk i źródła. Zajmie nowy folder na przyciskach.') : t('Dopasuje się do Twoich scen i źródeł, gdy program połączy się z OBS.')}</small></span>
        <button className="button field-button" disabled={obs.phase !== 'connected'} onClick={onObsSet}>{t('Ustaw na przyciskach')}</button></div></div>}
      {(id === 'claude' || id === 'codex' || id === 'gemini') && <div className="group"><div className="row" data-field="claude-set"><span>{t('Gotowy zestaw')}<small>{t('Pięć sesji w jednym rzędzie, a pod nimi odpowiedzi. Zajmie nowy folder na przyciskach.')}</small></span>
        <button className="button field-button" onClick={onClaudeSet}>{t('Ustaw na przyciskach')}</button></div></div>}
      {also.length > 0 && <>
        <div className="functions-head"><h2>{t('Funkcje bez połączenia')}</h2><small>{t('Dotyczą programu, który właśnie gra.')}</small></div>
        {list(also)}
      </>}
      <div className="functions-head"><h2>{also.length ? t('Funkcje po połączeniu') : t('Funkcje')}</h2><small>{t('Kliknij funkcję, żeby wybrać ją w Studio.')}</small></div>
      {list(own)}
    </>
  );
}
