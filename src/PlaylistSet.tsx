import { useContext, useEffect, useState } from 'react';
import { Check, ListVideo } from 'lucide-react';
import { errorText, t } from './i18n';
import { listPlaylists } from './lib';
import { loadCover, readyCover } from './playlistCovers';
import type { Playlist } from './spotify';
import { SpotifyContext } from './useSpotify';

/** Chooses playlists by their covers and puts them on the keys. */
export function PlaylistSet({ onPick, notify }: { onPick: (lists: Playlist[]) => void; notify: (message: string) => void }) {
  const connected = useContext(SpotifyContext).phase === 'connected';
  const [open, setOpen] = useState(false);
  const [lists, setLists] = useState<Playlist[]>();
  /** In the order of choosing. */
  const [chosen, setChosen] = useState<string[]>([]);
  const [, setLoaded] = useState(0);
  const shown = open && connected;
  useEffect(() => {
    if (!shown) return;
    let current = true;
    listPlaylists().then((all) => {
      if (!current) return;
      setLists(all);
      for (const { id, cover } of all) if (cover) loadCover(id, cover).then(() => { if (current) setLoaded((count) => count + 1); }, () => {});
    }, (error) => { if (current) { setOpen(false); notify(errorText(error)); } });
    return () => { current = false; };
  }, [shown, notify]);
  const all = lists?.length === chosen.length;
  return (
    <>
      <div className="row" data-field="playlist-set"><span>{t('Playlisty z okładkami')}<small>{connected ? t('Każda wybrana playlista dostaje swój przycisk w nowym folderze.') : t('Najpierw połącz Spotify, żeby wybrać playlisty.')}</small></span>
        <button className="button field-button" disabled={!connected} aria-expanded={shown} onClick={() => setOpen(!open)}>{shown ? t('Zamknij') : t('Wybierz playlisty')}</button></div>
      {shown && <div className="playlists">
        {!lists ? <p className="hint">{t('Wczytuję playlisty…')}</p> : !lists.length ? <p className="hint">{t('Nie masz jeszcze żadnej playlisty w Spotify.')}</p> : <>
          <div className="playlist-tiles">{lists.map(({ id, name }) => {
            const picture = readyCover(id);
            const on = chosen.includes(id);
            return <button key={id} data-playlist={id} aria-pressed={on} title={name} onClick={() => setChosen(on ? chosen.filter((item) => item !== id) : [...chosen, id])}>
              <i>{picture ? <img src={picture} alt="" /> : <ListVideo size={28} />}{on && <b><Check size={15} strokeWidth={3} /></b>}</i><span>{name}</span></button>;
          })}</div>
          <div className="playlist-tools"><span className="hint">{t('Wybrane: {0}', chosen.length)}</span>
            <button className="button quiet" onClick={() => setChosen(all ? [] : lists.map(({ id }) => id))}>{all ? t('Odznacz wszystkie') : t('Zaznacz wszystkie')}</button>
            <button className="button primary" data-field="add-playlists" disabled={!chosen.length} onClick={() => onPick(chosen.flatMap((id) => lists.find((list) => list.id === id) ?? []))}>{t('Ustaw na przyciskach')}</button></div>
        </>}
      </div>}
    </>
  );
}
