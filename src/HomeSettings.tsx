import { useContext, useEffect, useState } from 'react';
import { homePhaseText } from './home';
import { errorText, t } from './i18n';
import { hasHomeToken, inDesktopApp, setHomeToken } from './lib';
import { DEFAULT_HOME, type Settings } from './storage';
import { Switch } from './ui';
import { HomeContext } from './useHome';

/** The token goes straight to Windows and never comes back, so the field is always empty at first. */
function TokenRow({ refused, notify }: { refused: boolean; notify: (message: string) => void }) {
  const [stored, setStored] = useState(false);
  const [text, setText] = useState('');
  const refresh = () => hasHomeToken().then(setStored, (error) => notify(errorText(error)));
  useEffect(() => { void refresh(); }, []);
  const save = async (token: string | null) => {
    try {
      await setHomeToken(token);
      setText('');
      notify(token === null ? t('Usunięto token Home Assistant') : t('Zapisano token Home Assistant'));
    } catch (error) { notify(errorText(error)); }
    await refresh();
  };
  return (
    <form className="row" data-field="home-token" onSubmit={(event) => { event.preventDefault(); if (text.trim()) void save(text); }}>
      <span>{t('Token dostępu')}<small className={refused ? 'problem' : undefined}>{refused && stored ? t('Home Assistant odrzucił zapisany token. Wklej nowy.') : stored ? t('Zapisane w Windows. Nie trafia do profili ani do eksportu.') : t('Wklej token utworzony w Home Assistant.')}</small></span>
      <input className="input" type="password" autoComplete="off" aria-label={t('Token dostępu')} placeholder={stored ? '••••••••' : ''} value={text} onChange={(event) => setText(event.target.value)} />
      <button className="button field-button" disabled={!text.trim()}>{t('Zapisz')}</button>
      {stored && <button className="button field-button" type="button" onClick={() => void save(null)}>{t('Usuń')}</button>}
    </form>
  );
}

export function HomeSettings({ settings, onSettings, notify }: { settings: Settings; onSettings: (settings: Settings) => void; notify: (message: string) => void }) {
  const { phase, entities } = useContext(HomeContext);
  const { home } = settings;
  const [address, setAddress] = useState(home.address);
  /** After typing, because every change connects again. */
  const finish = () => {
    const next = address.trim() || DEFAULT_HOME.address;
    setAddress(next);
    if (next !== home.address) onSettings({ ...settings, home: { ...home, address: next } });
  };
  const detail = phase === 'connected' ? t('Znalezione urządzenia, czujniki i sceny: {0}', entities.length)
    : phase === 'waiting' ? t('Pod tym adresem nic nie odpowiada. Sprawdź adres i to, czy Home Assistant działa.')
      : phase === 'unsupported' ? t('Pod tym adresem nie ma Home Assistant albo jest on starszy niż 2022.4.')
        : phase === 'certificate' ? t('Windows nie ufa certyfikatowi pod tym adresem. W sieci domowej użyj adresu, który zaczyna się od http://.') : undefined;
  return (
    <>
      <div className="group">
        <div className="row" data-field="home"><span>{t('Połączenie z Home Assistant')}{detail && <small>{detail}</small>}</span>
          <em data-phase={phase}>{homePhaseText(phase)}</em>
          <Switch label={t('Połączenie z Home Assistant')} checked={home.enabled} onChange={(enabled) => onSettings({ ...settings, home: { ...home, enabled } })} /></div>
        {home.enabled && inDesktopApp() && <>
          <div className="row" data-field="home-address"><span>{t('Adres')}<small>{t('Ten, pod którym otwierasz Home Assistant w przeglądarce.')}</small></span>
            <input className="input wide" aria-label={t('Adres')} spellCheck={false} value={address} onChange={(event) => setAddress(event.target.value)} onBlur={finish} onKeyDown={(event) => { if (event.key === 'Enter') finish(); }} /></div>
          <TokenRow refused={phase === 'wrongToken' || phase === 'needsToken'} notify={notify} />
        </>}
      </div>
      {home.enabled && phase !== 'connected' && <>
        <h2>{t('Jak utworzyć token')}</h2>
        <ol className="group obs-steps">
          <li>{t('W Home Assistant kliknij swoje imię na dole menu, a potem otwórz kartę Zabezpieczenia.')}</li>
          <li>{t('Na dole strony, w części „Tokeny dostępu długoterminowego”, kliknij „Utwórz token” i nadaj mu nazwę, na przykład MasterHUB X.')}</li>
          <li>{t('Skopiuj token i wklej go powyżej. Home Assistant pokazuje go tylko raz.')}</li>
        </ol>
      </>}
    </>
  );
}
