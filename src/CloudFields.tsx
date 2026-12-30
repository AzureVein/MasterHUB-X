import { faDropbox } from '@fortawesome/free-brands-svg-icons';
import { Cloud as CloudIcon, LogIn, LogOut } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { drawn, GoogleDriveIcon } from './icons';
import { errorText, locale, t } from './i18n';
import { inDesktopApp, listClouds, signInCloud, signOutCloud, stopCloudSignIn, type Cloud, type CloudService } from './lib';
import { CLOUDS } from './storage';
import type { SharedState } from './useShared';

const SERVICES: Record<CloudService, { name: string; signIn: string; icon: ReactNode }> = {
  googleDrive: { name: 'Dysk Google', signIn: 'Zaloguj z Google', icon: <GoogleDriveIcon size={20} /> },
  oneDrive: { name: 'OneDrive', signIn: 'Zaloguj z OneDrive', icon: <CloudIcon size={20} color="#4aa3f0" fill="#4aa3f0" /> },
  dropbox: { name: 'Dropbox', signIn: 'Zaloguj z Dropbox', icon: drawn(faDropbox, '#0f7bff', 20) },
};

/** The account on which the profiles and the settings are kept besides this computer. */
export function CloudFields({ shared, notify }: { shared: SharedState; notify: (message: string) => void }) {
  const [clouds, setClouds] = useState<Cloud[]>([]);
  /** The service that waits for the browser. */
  const [waiting, setWaiting] = useState<CloudService | null>(null);
  const { cloud: active, error, time, count, choose } = shared;
  const look = useCallback(() => { if (inDesktopApp()) listClouds().then(setClouds, (problem) => notify(errorText(problem))); }, [notify]);
  // A permission can also be taken back on the page of the service, which comes out with the next look.
  useEffect(look, [look, error]);
  // Nobody waits for the browser after leaving the page.
  useEffect(() => () => { if (inDesktopApp()) void stopCloudSignIn(); }, []);
  const signIn = async (service: CloudService) => {
    setWaiting(service);
    try {
      await signInCloud(service);
      // The files stay on the other account, only this computer leaves it.
      if (active && active !== service) await signOutCloud(active);
      choose(service);
      notify(t('Zalogowano. Zmiany zapisują się teraz same.'));
    } catch (problem) { notify(errorText(problem)); }
    setWaiting((now) => now === service ? null : now);
    look();
  };
  const signOut = async (service: CloudService) => {
    try {
      await signOutCloud(service);
      choose('');
      notify(t('Wylogowano. Wszystko zostało na tym komputerze i w chmurze.'));
    } catch (problem) { notify(errorText(problem)); }
    look();
  };
  return (
    <>
      <div className="functions-head"><h2>{t('Zapis w chmurze')}</h2><small>{t('Zaloguj się raz, a zmiany będą zapisywać się same i trafią na Twoje inne komputery.')}</small></div>
      <div className="group" data-field="clouds">
        {CLOUDS.map((service) => {
          const { name, signIn: label, icon } = SERVICES[service];
          const { ready = false, signedIn = false } = clouds.find((item) => item.service === service) ?? {};
          const on = active === service && signedIn;
          const text = waiting === service ? t('Zaloguj się na stronie, która otworzyła się w przeglądarce.')
            : on ? error ?? (time ? t('Sprawdzono o {0}. Profile w chmurze: {1}.', new Date(time).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }), count ?? 0) : t('Sprawdzam…'))
              : active === service && clouds.length ? t('Logowanie wygasło. Zaloguj się ponownie.')
                : clouds.length && !ready ? t('Logowanie nie jest jeszcze dostępne w tej wersji.') : active ? t('Zalogowanie tutaj przeniesie zapis na to konto.') : t('Niezalogowano');
          return (
            <div key={service} className="row" data-cloud={service}><i className="lead">{icon}</i><span>{t(name)}<small className={on && error ? 'problem' : undefined}>{text}</small></span>
              {on && !error && <em data-phase="connected">{t('Połączono')}</em>}
              {waiting === service ? <button className="button field-button" data-field="cloud-stop" onClick={() => void stopCloudSignIn()}>{t('Anuluj')}</button>
                : on ? <button className="button field-button" data-field="cloud-sign-out" onClick={() => void signOut(service)}><LogOut size={18} />{t('Wyloguj')}</button>
                  : <button className="button field-button" data-field="cloud-sign-in" disabled={!ready || waiting !== null} onClick={() => void signIn(service)}><LogIn size={18} />{t(label)}</button>}</div>
          );
        })}
      </div>
      <p className="hint">{t('W chmurze są profile z obrazkami, makra, motywy, reguły i ustawienia programu. Program widzi tylko własne pliki, a nie resztę Twojego dysku. Gdy coś już tam jest, ustawienia z chmury zastąpią te z tego komputera, a profile się połączą. Hasła i połączenia z integracjami zostają tylko tutaj.')}</p>
    </>
  );
}
