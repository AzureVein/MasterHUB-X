import { useContext, useEffect, useState } from 'react';
import { LogIn, LogOut } from 'lucide-react';
import { errorText, t } from './i18n';
import { hasStreamlabsToken, inDesktopApp, setStreamlabsToken, setTwitchClient, signInTwitch, signOutTwitch, stopTwitchSignIn, subscribeTwitchCode } from './lib';
import type { Settings } from './storage';
import { streamlabsPhaseText } from './streamlabs';
import { TWITCH_APP, twitchPhaseText } from './twitch';
import { Switch } from './ui';
import { StreamlabsContext, TwitchContext } from './useStreaming';

interface SettingsProps { settings: Settings; onSettings: (settings: Settings) => void; notify: (message: string) => void }

export function TwitchSettings({ settings, onSettings, notify }: SettingsProps) {
  const { phase, name } = useContext(TwitchContext);
  const [waiting, setWaiting] = useState(false);
  const [code, setCode] = useState('');
  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribeTwitchCode(setCode);
    // Nobody waits for the browser after leaving the page.
    return () => { void stop.then((unlisten) => unlisten(), () => {}); void stopTwitchSignIn(); };
  }, []);
  /** From now on the app of this program is used. */
  const forgetOwnApp = () => { if (settings.twitch.clientId) onSettings({ ...settings, twitch: { clientId: '' } }); };
  const signIn = async () => {
    setWaiting(true);
    try { await setTwitchClient(TWITCH_APP); forgetOwnApp(); await signInTwitch(); notify(t('Połączono z Twitchem')); } catch (error) { notify(errorText(error)); }
    setWaiting(false);
    setCode('');
  };
  const signOut = () => signOutTwitch().then(() => { forgetOwnApp(); notify(t('Odłączono Twitch')); }, (error) => notify(errorText(error)));
  const connected = phase === 'connected';
  return (
    <>
      <div className="group">
        <div className="row" data-field="twitch"><span>{t('Połączenie z Twitchem')}<small>{waiting ? t('Potwierdź na stronie Twitcha, która otworzyła się w przeglądarce.') : connected ? name ? t('Kanał: {0}. Logowanie jest zapisane w Windows.', name) : t('Logowanie jest zapisane w Windows. Nie trafia do profili ani do eksportu.') : t('Otworzy się strona Twitcha. Potwierdź na niej połączenie ze swoim kontem.')}</small></span>
          <em data-phase={phase}>{twitchPhaseText(phase)}</em>
          {waiting ? <button className="button field-button" onClick={() => void stopTwitchSignIn()}>{t('Anuluj')}</button>
            : connected ? <button className="button field-button" data-field="sign-out" onClick={() => void signOut()}><LogOut size={18} />{t('Odłącz')}</button>
              : <button className="button field-button" data-field="sign-in" disabled={!inDesktopApp()} onClick={() => void signIn()}><LogIn size={18} />{t('Zaloguj kontem Twitch')}</button>}</div>
        {waiting && code && <div className="row" data-field="twitch-code"><span>{t('Kod logowania')}<small>{t('Sprawdź, czy strona pokazuje ten sam kod. Jeśli o niego pyta, wpisz go.')}</small></span><code className="copyable">{code}</code></div>}
      </div>
    </>
  );
}

/** The token goes straight to Windows and never comes back, so the field is always empty at first. */
function TokenRow({ wanted, notify }: { wanted: boolean; notify: (message: string) => void }) {
  const [stored, setStored] = useState(false);
  const [text, setText] = useState('');
  const refresh = () => hasStreamlabsToken().then(setStored, (error) => notify(errorText(error)));
  useEffect(() => { void refresh(); }, []);
  const save = async (token: string | null) => {
    try {
      await setStreamlabsToken(token);
      setText('');
      notify(token === null ? t('Usunięto token Streamlabs') : t('Zapisano token Streamlabs'));
    } catch (error) { notify(errorText(error)); }
    await refresh();
  };
  return (
    <form className="row" data-field="streamlabs-token" onSubmit={(event) => { event.preventDefault(); if (text.trim()) void save(text.trim()); }}>
      <span>{t('Token')}<small className={wanted ? 'problem' : undefined}>{wanted ? (stored ? t('Streamlabs odrzucił zapisany token. Wklej aktualny.') : t('Streamlabs wymaga tokenu. Wklej go tutaj.')) : t('Zapisane w Windows. Nie trafia do profili ani do eksportu.')}</small></span>
      <input className="input" type="password" autoComplete="off" aria-label={t('Token')} placeholder={stored ? '••••••••' : ''} value={text} onChange={(event) => setText(event.target.value)} />
      <button className="button field-button" disabled={!text.trim()}>{t('Zapisz')}</button>
      {stored && <button className="button field-button" type="button" onClick={() => void save(null)}>{t('Usuń')}</button>}
    </form>
  );
}

export function StreamlabsSettings({ settings, onSettings, notify }: SettingsProps) {
  const { phase, scenes, inputs } = useContext(StreamlabsContext);
  const { enabled } = settings.streamlabs;
  const detail = phase === 'connected' ? t('Sceny: {0}, źródła dźwięku: {1}', scenes.length, inputs.length) : phase === 'waiting' ? t('Połączy się sam, gdy uruchomisz Streamlabs Desktop z włączonym zdalnym sterowaniem.') : undefined;
  return (
    <>
      <div className="group">
        <div className="row" data-field="streamlabs"><span>{t('Połączenie ze Streamlabs')}{detail && <small>{detail}</small>}</span>
          <em data-phase={phase}>{streamlabsPhaseText(phase)}</em>
          <Switch label={t('Połączenie ze Streamlabs')} checked={enabled} onChange={(on) => onSettings({ ...settings, streamlabs: { enabled: on } })} /></div>
        {enabled && inDesktopApp() && <TokenRow wanted={phase === 'needsToken' || phase === 'wrongToken'} notify={notify} />}
      </div>
      {enabled && phase !== 'connected' && <>
        <h2>{t('Skąd wziąć token')}</h2>
        <ol className="group obs-steps">
          <li>{t('W Streamlabs Desktop otwórz Ustawienia, a potem „Remote Control”.')}</li>
          <li>{t('Pokaż kod QR i kliknij szczegóły połączenia pod nim.')}</li>
          <li>{t('Skopiuj „API Token” i wklej go powyżej. Token pozwala sterować programem, więc nie pokazuj go na transmisji.')}</li>
        </ol>
      </>}
    </>
  );
}
