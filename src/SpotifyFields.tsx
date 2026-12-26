import { useContext, useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { errorText, t } from './i18n';
import { inDesktopApp, listPlaylists } from './lib';
import { playlistId, type Playlist } from './spotify';
import type { Action } from './types';
import { SpotifyContext } from './useSpotify';

/** For a playlist that is not on the list, for example of somebody else. */
const OWN = '+';

/** A playlist of the user, or a link to any other one. */
export function PlaylistField({ action, onChange, notify }: { action: Action; onChange: (text: string, name?: string) => void; notify: (message: string) => void }) {
  const connected = useContext(SpotifyContext).phase === 'connected' && inDesktopApp();
  const [lists, setLists] = useState<Playlist[]>();
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    if (!connected) return;
    let current = true;
    listPlaylists().then((all) => { if (current) setLists(all); }, (error) => { if (current) { setLists([]); notify(errorText(error)); } });
    return () => { current = false; };
  }, [connected, notify]);
  const id = playlistId(action.param);
  const known = lists?.some((list) => list.id === id);
  const byLink = typing || !connected || (lists !== undefined && Boolean(action.param) && !known && !action.name);
  return (
    <>
      {connected && <label className="field"><span>{t('Playlista')}</span><div className="select"><select className="input" data-field="playlist" disabled={!lists} value={byLink ? OWN : id} onChange={(event) => {
        const { value } = event.target;
        setTyping(value === OWN);
        onChange(value === OWN ? '' : value, lists?.find((list) => list.id === value)?.name);
      }}>
        <option value="">{lists ? t('Wybierz playlistę') : t('Wczytuję playlisty…')}</option>
        {id && !known && !byLink && <option value={id}>{action.name || id}</option>}
        {lists?.map((list) => <option key={list.id} value={list.id}>{list.name}</option>)}
        <option value={OWN}>{t('Inna, z linku')}</option>
      </select><ChevronDown size={18} /></div></label>}
      {byLink && <label className="field"><span>{t('Link do playlisty')}</span><input className="input" data-field="playlist-link" spellCheck={false} value={action.param ?? ''} placeholder={'https://open.spotify.com/playlist/…'} onChange={(event) => onChange(event.target.value)} />
        <small className="hint">{t('W Spotify: Udostępnij, a potem Kopiuj link do playlisty.')}</small></label>}
    </>
  );
}
