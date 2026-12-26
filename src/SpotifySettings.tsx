import { useContext, useEffect, useState } from 'react';
import { ExternalLink, LogIn, LogOut } from 'lucide-react';
import { errorText, t } from './i18n';
import { inDesktopApp, signInSpotify, signOutSpotify, spotifyRedirect, stopSpotifySignIn, tryAction } from './lib';
import { spotifyPhaseText } from './spotify';
import type { Settings } from './storage';
import { SpotifyContext } from './useSpotify';

const DASHBOARD = 'https://developer.spotify.com/dashboard';

export function SpotifySettings({ settings, onSettings, notify }: { settings: Settings; onSettings: (settings: Settings) => void; notify: (message: string) => void }) {
  const { phase } = useContext(SpotifyContext);
  const [clientId, setClientId] = useState(settings.spotify.clientId);
  const [waiting, setWaiting] = useState(false);
  const [redirect, setRedirect] = useState('');
  useEffect(() => {
    if (!inDesktopApp()) return;
    spotifyRedirect().then(setRedirect, () => {});
    // Nobody waits for the browser after leaving the page.
    return () => { void stopSpotifySignIn(); };
  }, []);
  const finish = () => {
    const next = clientId.trim();
    setClientId(next);
    if (next !== settings.spotify.clientId) onSettings({ ...settings, spotify: { clientId: next } });
  };
  const signIn = async () => {
    setWaiting(true);
    try { await signInSpotify(); notify(t('Połączono ze Spotify')); } catch (error) { notify(errorText(error)); }
    setWaiting(false);
  };
  const signOut = () => signOutSpotify().then(() => notify(t('Odłączono Spotify')), (error) => notify(errorText(error)));
  const connected = phase === 'connected';
  return (
    <>
      <div className="group">
        <div className="row" data-field="spotify"><span>{t('Połączenie ze Spotify')}<small>{waiting ? t('Dokończ logowanie w przeglądarce.') : connected ? t('Logowanie jest zapisane w Windows. Nie trafia do profili ani do eksportu.') : t('Najpierw wklej Client ID, a potem zaloguj się w przeglądarce.')}</small></span>
          <em data-phase={phase}>{spotifyPhaseText(phase)}</em>
          {waiting ? <button className="button field-button" onClick={() => void stopSpotifySignIn()}>{t('Anuluj')}</button>
            : connected ? <button className="button field-button" data-field="sign-out" onClick={() => void signOut()}><LogOut size={18} />{t('Odłącz')}</button>
              : <button className="button field-button" data-field="sign-in" disabled={!settings.spotify.clientId || !inDesktopApp()} onClick={() => void signIn()}><LogIn size={18} />{t('Połącz')}</button>}</div>
        {!connected && <div className="row" data-field="spotify-client"><span>Client ID<small>{t('Numer Twojej aplikacji ze strony Spotify dla programistów. To nie jest hasło.')}</small></span>
          <input className="input wide" aria-label={'Client ID'} spellCheck={false} disabled={waiting} value={clientId} onChange={(event) => setClientId(event.target.value)} onBlur={finish} onKeyDown={(event) => { if (event.key === 'Enter') finish(); }} /></div>}
      </div>
      {!connected && <>
        <h2>{t('Jak zdobyć Client ID')}</h2>
        <ol className="group obs-steps">
          <li>{t('Zaloguj się na stronie Spotify dla programistów i kliknij „Create app”. Potrzebne jest konto Premium.')}<button className="button small" onClick={() => { tryAction({ type: 'web', param: DASHBOARD }).catch((error) => notify(errorText(error))); }}><ExternalLink size={16} />{t('Otwórz stronę')}</button></li>
          <li>{t('Wpisz dowolną nazwę i opis, a w polu „Redirect URIs” dodaj ten adres:')} <code className="copyable">{redirect}</code></li>
          <li>{t('Zaznacz „Web API”, zapisz, skopiuj Client ID i wklej go powyżej. „Client secret” nie jest potrzebny.')}</li>
        </ol>
      </>}
    </>
  );
}
