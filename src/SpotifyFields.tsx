import { useContext, useEffect, useState } from 'react';
import { ChevronDown, RefreshCw } from 'lucide-react';
import { errorText, t } from './i18n';
import { inDesktopApp, listPlaylists, listSpotifyDevices } from './lib';
import { deviceParam, playlistId, type Playlist, type SpotifyDevice } from './spotify';
import type { Action } from './types';
import { SpotifyContext } from './useSpotify';

/** For a playlist that is not on the list, for example of somebody else. */
const OWN = '+';

/** A device on which Spotify is open now, the one chosen before, or every time the next one. */
export function DeviceField({ action, onChange, notify }: { action: Action; onChange: (text: string, name?: string) => void; notify: (message: string) => void }) {
  const connected = useContext(SpotifyContext).phase === 'connected' && inDesktopApp();
  const [devices, setDevices] = useState<SpotifyDevice[]>();
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    if (!connected) return;
    let current = true;
    listSpotifyDevices().then((all) => { if (current) setDevices(all); }, (error) => { if (current) { setDevices([]); notify(errorText(error)); } });
    return () => { current = false; };
  }, [connected, asked, notify]);
  const [id, name] = (action.param ?? '').split('\n');
  const known = devices?.find((device) => device.id === id) ?? devices?.find((device) => device.name === name);
  return (
    <>
      <label className="field"><span>{t('Urządzenie')}</span><div className="select"><select className="input" data-field="spotify-device" value={known ? deviceParam(known) : action.param ?? ''} onChange={(event) => onChange(event.target.value, devices?.find((device) => deviceParam(device) === event.target.value)?.name)}>
        <option value="">{t('Za każdym razem następne')}</option>
        {action.param && !known && <option value={action.param}>{devices ? t('{0} (teraz niewidoczne)', name) : name}</option>}
        {devices?.map((device) => <option key={device.id} value={deviceParam(device)}>{device.name}</option>)}
      </select><ChevronDown size={18} /></div></label>
      {connected && <button className="button field-button" type="button" data-field="spotify-devices" onClick={() => setAsked(asked + 1)}><RefreshCw size={18} />{t('Odśwież listę')}</button>}
      <p className="hint field-hint">{t('Lista ma tylko urządzenia, na których Spotify jest teraz włączony.')}</p>
    </>
  );
}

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
