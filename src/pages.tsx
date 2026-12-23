import { useEffect, useState } from 'react';
import { Blocks, Workflow, type LucideIcon } from 'lucide-react';
import license from '../LICENSE?raw';
import { version } from '../package.json';
import { getStartup, openProfilesFile, saveProfilesFile, setAutostart, tryAction } from './lib';
import { describeEvent, deviceStateLabel } from './model';
import { DEFAULT_TIMES, DOUBLE_RANGE, HOLD_RANGE, exportProfiles, importProfiles, type Settings } from './storage';
import type { Profile } from './types';
import { Segmented, Slider } from './ui';
import type { Hardware } from './useHardware';
import { LANGUAGES, errorText, locale, localize, t } from './i18n';

const REPOSITORY = 'https://github.com/AzureVein/MasterHUB-X';

const timeOf = (timestampMs: number) => new Date(timestampMs).toLocaleTimeString(locale());

function Planned({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text: string }) {
  return <section className="page"><div className="planned"><Icon size={34} strokeWidth={1.5} /><h1>{title}</h1><p>{text}</p></div></section>;
}

export const AutomationPage = () => <Planned icon={Workflow} title={t('Automatyzacje są w przygotowaniu')}
  text={t('Tutaj ustawisz reguły, na przykład zmianę profilu po uruchomieniu programu. Powstaną w jednej z kolejnych wersji.')} />;
export const IntegrationsPage = () => <Planned icon={Blocks} title={t('Integracje są w przygotowaniu')}
  text={t('Tutaj połączysz MasterHUB X z innymi programami. W planach są Bitfocus Companion i OBS Studio.')} />;

function About() {
  return (
    <>
      <h2>{t('O programie')}</h2>
      <div className="group">
        <div className="row"><span>MasterHUB X<small>Made by AzureVein x Entevo</small></span><em>{t('Wersja {0}', version)}</em></div>
        <div className="row"><span>{t('Kod źródłowy')}<small>{REPOSITORY.replace('https://', '')}</small></span>
          <button className="button field-button" onClick={() => void tryAction({ type: 'web', param: REPOSITORY })}>{t('Otwórz')}</button></div>
        <details className="license"><summary className="row"><span>{t('Licencja')}<small>{t('Otwarte oprogramowanie, bezpłatne także do użytku komercyjnego')}</small></span><em>MIT</em></summary><pre>{license}</pre></details>
        <div className="row"><span>{t('Ikony')}<small>{t('Font Awesome Free, Fonticons, Inc., licencja CC BY 4.0')}</small></span>
          <button className="button field-button" onClick={() => void tryAction({ type: 'web', param: 'https://fontawesome.com/license/free' })}>{t('Otwórz')}</button></div>
        <div className="row"><span className="hint">{t('Niezależny projekt, niepowiązany z firmą Cooler Master.')}</span></div>
      </div>
    </>
  );
}

function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return <button className="switch" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} />;
}

/** Windows keeps this setting, so it is read from there. */
function AutostartRow({ notify }: { notify: (message: string) => void }) {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => { getStartup().then(({ autostart }) => setOn(autostart), (error) => notify(errorText(error))); }, [notify]);
  const label = t('Uruchamiaj razem z Windows');
  return (
    <div className="row"><span>{label}<small>{on === null ? t('Dostępne w zainstalowanej aplikacji.') : t('Startuje w tle, bez okna, i sama łączy się ze sprzętem.')}</small></span>
      {on !== null && <Switch label={label} checked={on} onChange={(next) => { setAutostart(next).then(setOn, (error) => notify(errorText(error))); }} />}</div>
  );
}

function ProfilesGroup({ profiles, onImport, notify }: { profiles: Profile[]; onImport: (profiles: Profile[]) => void; notify: (message: string) => void }) {
  const run = (action: () => Promise<void>) => () => { action().catch((error) => notify(errorText(error))); };
  const save = run(async () => {
    const path = await saveProfilesFile(exportProfiles(profiles));
    if (path) notify(t('Zapisano profile: {0}', path));
  });
  const open = run(async () => {
    const text = await openProfilesFile();
    if (text !== null) onImport(importProfiles(text, profiles));
  });
  return (
    <>
      <h2>{t('Profile')}</h2>
      <div className="group">
        <div className="row"><span>{t('Zapisz do pliku')}<small>{t('Wszystkie profile z akcjami, wyglądem i obrazkami.')}</small></span><button className="button field-button" data-field="export" onClick={save}>{t('Zapisz')}</button></div>
        <div className="row"><span>{t('Wczytaj z pliku')}<small>{t('Profile z pliku dołączą do obecnych.')}</small></span><button className="button field-button" data-field="import" onClick={open}>{t('Wczytaj')}</button></div>
      </div>
    </>
  );
}

interface SettingsPageProps {
  settings: Settings;
  onSettings: (settings: Settings) => void;
  hardware: Hardware;
  profiles: Profile[];
  onImport: (profiles: Profile[]) => void;
  notify: (message: string) => void;
}

export function SettingsPage({ settings, onSettings, hardware, profiles, onImport, notify }: SettingsPageProps) {
  return (
    <section className="page"><div className="page-content">
      <h1>{t('Ustawienia')}</h1>
      <h2>{t('Język')}</h2>
      <div className="group">
        <div className="row" data-field="language"><span>{t('Język programu')}<small>{t('Nazwy nadane przez Ciebie nie zmieniają się.')}</small></span>
          <Segmented label="" value={settings.language} options={LANGUAGES} onChange={(language) => onSettings({ ...settings, language })} /></div>
      </div>
      <h2>{t('Sprzęt')}</h2>
      <div className="group">
        <div className="row"><span>{t('Łącz ze sprzętem po uruchomieniu')}<small>{t('Zamknij wcześniej oryginalny program Cooler Master.')}</small></span>
          <Switch label={t('Łącz ze sprzętem po uruchomieniu')} checked={settings.autoConnect} onChange={(autoConnect) => onSettings({ ...settings, autoConnect })} /></div>
      </div>
      {hardware.desktop && <>
        <h2>{t('Praca w tle')}</h2>
        <div className="group">
          <div className="row"><span>{t('Działaj dalej po zamknięciu okna')}<small>{t('Aplikacja zostaje przy zegarze. Zakończysz ją z menu ikony.')}</small></span>
            <Switch label={t('Działaj dalej po zamknięciu okna')} checked={settings.background} onChange={(background) => onSettings({ ...settings, background })} /></div>
          <AutostartRow notify={notify} />
        </div>
        <ProfilesGroup profiles={profiles} onImport={onImport} notify={notify} />
      </>}
      <h2>Dial</h2>
      <div className="group">
        <div className="row"><span>{t('Pokazuj, czym sterujesz')}<small>{t('Gdy zmieniasz głośność faderem lub pokrętłem, Dial pokazuje nazwę aplikacji i poziom. Znika sekundę po zatrzymaniu.')}</small></span>
          <Switch label={t('Pokazuj, czym sterujesz')} checked={settings.volumeNotice} onChange={(volumeNotice) => onSettings({ ...settings, volumeNotice })} /></div>
      </div>
      <h2>{t('Przyciski')}</h2>
      <div className="group">
        <div className="row"><span>{t('Czas przytrzymania')}<small>{t('Po takim czasie działa akcja przytrzymania.')}</small></span>
          <Slider label="" name={t('Czas przytrzymania')} unit=" ms" step={50} {...HOLD_RANGE} value={settings.holdTime} onChange={(holdTime) => onSettings({ ...settings, holdTime })} /></div>
        <div className="row"><span>{t('Czas dwukliku')}<small>{t('Najdłuższa przerwa między naciśnięciami. O tyle później działa też pojedyncze naciśnięcie, ale tylko na przyciskach z dwuklikiem.')}</small></span>
          <Slider label="" name={t('Czas dwukliku')} unit=" ms" step={50} {...DOUBLE_RANGE} value={settings.doubleTime} onChange={(doubleTime) => onSettings({ ...settings, doubleTime })} /></div>
        {(settings.holdTime !== DEFAULT_TIMES.holdTime || settings.doubleTime !== DEFAULT_TIMES.doubleTime)
          && <div className="row"><span className="hint">{t('Domyślnie {0} ms i {1} ms.', DEFAULT_TIMES.holdTime, DEFAULT_TIMES.doubleTime)}</span><button className="button field-button" onClick={() => onSettings({ ...settings, ...DEFAULT_TIMES })}>{t('Przywróć domyślne')}</button></div>}
      </div>
      <h2>{t('Diagnostyka')}</h2>
      <div className="group">
        {hardware.devices.map((device) => <div className="row" key={device.id}><span>{device.label}<small>{localize(device.detail)}</small></span><em>{deviceStateLabel(device)}</em></div>)}
      </div>
      <h2>{t('Ostatnie zdarzenia ze sprzętu')}</h2>
      <div className="group events">
        {hardware.events.slice(0, 12).map((event, index) => <div className="row" key={`${event.timestampMs}-${index}`}><span>{describeEvent(event)}</span><em>{timeOf(event.timestampMs)}</em></div>)}
        {!hardware.events.length && <div className="row"><span className="hint">{t('Połącz sprzęt i porusz dowolnym elementem.')}</span></div>}
      </div>
      <About />
    </div></section>
  );
}
