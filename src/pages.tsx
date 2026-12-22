import { Blocks, Workflow, type LucideIcon } from 'lucide-react';
import license from '../LICENSE?raw';
import { version } from '../package.json';
import { tryAction } from './lib';
import { describeEvent, deviceStateLabel } from './model';
import { DEFAULT_TIMES, DOUBLE_RANGE, HOLD_RANGE, type Settings } from './storage';
import { Slider } from './ui';
import type { Hardware } from './useHardware';

const REPOSITORY = 'https://github.com/AzureVein/MasterHUB-X';

const timeOf = (timestampMs: number) => new Date(timestampMs).toLocaleTimeString('pl-PL');

function Planned({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text: string }) {
  return <section className="page"><div className="planned"><Icon size={34} strokeWidth={1.5} /><h1>{title}</h1><p>{text}</p></div></section>;
}

export const AutomationPage = () => <Planned icon={Workflow} title="Automatyzacje są w przygotowaniu"
  text="Tutaj ustawisz reguły, na przykład zmianę profilu po uruchomieniu programu. Powstaną w jednej z kolejnych wersji." />;
export const IntegrationsPage = () => <Planned icon={Blocks} title="Integracje są w przygotowaniu"
  text="Tutaj połączysz MasterHUB X z innymi programami. W planach są Bitfocus Companion i OBS Studio." />;

function About() {
  return (
    <>
      <h2>O programie</h2>
      <div className="group">
        <div className="row"><span>MasterHUB X<small>Made by AzureVein x Entevo</small></span><em>Wersja {version}</em></div>
        <div className="row"><span>Kod źródłowy<small>{REPOSITORY.replace('https://', '')}</small></span>
          <button className="button field-button" onClick={() => void tryAction({ type: 'web', param: REPOSITORY })}>Otwórz</button></div>
        <details className="license"><summary className="row"><span>Licencja<small>Otwarte oprogramowanie, bezpłatne także do użytku komercyjnego</small></span><em>MIT</em></summary><pre>{license}</pre></details>
        <div className="row"><span>Ikony<small>Font Awesome Free, Fonticons, Inc., licencja CC BY 4.0</small></span>
          <button className="button field-button" onClick={() => void tryAction({ type: 'web', param: 'https://fontawesome.com/license/free' })}>Otwórz</button></div>
        <div className="row"><span className="hint">Niezależny projekt, niepowiązany z firmą Cooler Master.</span></div>
      </div>
    </>
  );
}

function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return <button className="switch" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} />;
}

export function SettingsPage({ settings, onSettings, hardware }: { settings: Settings; onSettings: (settings: Settings) => void; hardware: Hardware }) {
  return (
    <section className="page"><div className="page-content">
      <h1>Ustawienia</h1>
      <h2>Sprzęt</h2>
      <div className="group">
        <div className="row"><span>Łącz ze sprzętem po uruchomieniu<small>Zamknij wcześniej oryginalny program Cooler Master.</small></span>
          <Switch label="Łącz ze sprzętem po uruchomieniu" checked={settings.autoConnect} onChange={(autoConnect) => onSettings({ ...settings, autoConnect })} /></div>
      </div>
      <h2>Przyciski</h2>
      <div className="group">
        <div className="row"><span>Czas przytrzymania<small>Po takim czasie działa akcja przytrzymania.</small></span>
          <Slider label="" name="Czas przytrzymania" unit=" ms" step={50} {...HOLD_RANGE} value={settings.holdTime} onChange={(holdTime) => onSettings({ ...settings, holdTime })} /></div>
        <div className="row"><span>Czas dwukliku<small>Najdłuższa przerwa między naciśnięciami. O tyle później działa też pojedyncze naciśnięcie, ale tylko na przyciskach z dwuklikiem.</small></span>
          <Slider label="" name="Czas dwukliku" unit=" ms" step={50} {...DOUBLE_RANGE} value={settings.doubleTime} onChange={(doubleTime) => onSettings({ ...settings, doubleTime })} /></div>
        {(settings.holdTime !== DEFAULT_TIMES.holdTime || settings.doubleTime !== DEFAULT_TIMES.doubleTime)
          && <div className="row"><span className="hint">Domyślnie {DEFAULT_TIMES.holdTime} ms i {DEFAULT_TIMES.doubleTime} ms.</span><button className="button field-button" onClick={() => onSettings({ ...settings, ...DEFAULT_TIMES })}>Przywróć domyślne</button></div>}
      </div>
      <h2>Diagnostyka</h2>
      <div className="group">
        {hardware.devices.map((device) => <div className="row" key={device.id}><span>{device.label}<small>{device.detail}</small></span><em>{deviceStateLabel(device)}</em></div>)}
      </div>
      <h2>Ostatnie zdarzenia ze sprzętu</h2>
      <div className="group events">
        {hardware.events.slice(0, 12).map((event, index) => <div className="row" key={`${event.timestampMs}-${index}`}><span>{describeEvent(event)}</span><em>{timeOf(event.timestampMs)}</em></div>)}
        {!hardware.events.length && <div className="row"><span className="hint">Połącz sprzęt i porusz dowolnym elementem.</span></div>}
      </div>
      <About />
    </div></section>
  );
}
