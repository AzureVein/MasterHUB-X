import { useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { calendarMeeting, calendarSources } from './calendar';
import { errorText, locale, t } from './i18n';
import { inDesktopApp, readCommand, readFeed } from './lib';
import { allowCommand } from './storage';
import { useLocal } from './useLocal';
import { Fold, Segmented, Switch } from './ui';
import { WEATHER_VIEWS, readPlaces, searchAddress, weatherParts, weatherText, type Place, type WeatherSettings } from './weather';
import { VALUE_PAUSES, readValue, valueParts, valueText, type ValueSettings } from './webValue';
import { METRICS, POMODORO_LIMITS, gaugeSet, pomodoroParts, zoneCity, type Metric } from './widgets';

interface Props { param?: string; onChange: (text: string, name?: string) => void }

/** Saved when the typing ends, so that no unfinished address is read. */
function LateInput({ value, onSave, rows, ...rest }: { value: string; onSave: (text: string) => void; rows?: number; placeholder?: string; 'data-field'?: string; 'aria-label'?: string }) {
  const [text, setText] = useState(value);
  const [saved, setSaved] = useState(value);
  // A change that came from somewhere else, for example from undo.
  if (value !== saved) { setSaved(value); setText(value); }
  const props = { className: 'input', spellCheck: false, value: text, onBlur: () => { if (text !== value) onSave(text); }, ...rest };
  return rows ? <textarea rows={rows} {...props} onChange={(event) => setText(event.target.value)} />
    : <input {...props} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />;
}

/** Reads what the settings say and tells what came. */
function Check({ disabled, read }: { disabled: boolean; read: () => Promise<string> }) {
  const [result, setResult] = useState<{ text: string; wrong?: boolean }>();
  const [busy, setBusy] = useState(false);
  const check = () => {
    setBusy(true);
    read().then((text) => setResult({ text }), (error) => setResult({ text: errorText(error), wrong: true })).finally(() => setBusy(false));
  };
  return <>
    {inDesktopApp() && <button className="button field-button" data-field="check-feed" disabled={disabled || busy} onClick={check}><Search size={18} />{busy ? t('Sprawdzam…') : t('Sprawdź')}</button>}
    {result && <p className={result.wrong ? 'problem' : 'hint'} role="status">{result.text}</p>}
  </>;
}

export function WeatherFields({ param, onChange }: Props) {
  const settings = weatherParts(param);
  const [name, setName] = useState('');
  const [places, setPlaces] = useState<Place[]>();
  const [problem, setProblem] = useState('');
  const change = (part: Partial<WeatherSettings>) => onChange(weatherText({ ...settings, ...part }));
  const search = () => {
    if (name.trim().length < 2) return;
    setProblem('');
    readFeed(searchAddress(name)).then((text) => setPlaces(readPlaces(text)), (error) => { setPlaces(undefined); setProblem(errorText(error)); });
  };
  return (
    <>
      <div className="field"><span>{t('Miejscowość')}{settings.place && <>: <b>{settings.place}</b></>}</span>
        <form className="field-row" onSubmit={(event) => { event.preventDefault(); search(); }}>
          <input className="input" data-field="place" aria-label={t('Szukaj miejscowości')} value={name} placeholder={t('Szukaj miejscowości')} onChange={(event) => setName(event.target.value)} />
          <button className="button field-button" disabled={!inDesktopApp() || name.trim().length < 2}><Search size={18} />{t('Szukaj')}</button>
        </form>
        {problem && <p className="problem" role="status">{problem}</p>}
        {places && (places.length ? <ul className="places">{places.map((place) => <li key={`${place.latitude} ${place.longitude}`}><button onClick={() => { setPlaces(undefined); setName(''); change({ place: place.name, latitude: String(place.latitude), longitude: String(place.longitude) }); }}><b>{place.name}</b><small>{place.where}</small></button></li>)}</ul>
          : <p className="hint field-hint">{t('Nie ma takiej miejscowości. Sprawdź pisownię.')}</p>)}
      </div>
      <div className="field"><span>{t('Pokazuj')}</span><Segmented label="" value={settings.view} options={WEATHER_VIEWS.map(([id, text]) => [id, t(text)])} onChange={(view) => change({ view })} /></div>
      <div className="setting"><span>{t('Stopnie Fahrenheita')}</span><Switch label={t('Stopnie Fahrenheita')} checked={settings.fahrenheit} onChange={(fahrenheit) => change({ fahrenheit })} /></div>
      <p className="hint">{t('Dane: Open-Meteo.com. Usługa dostaje tylko nazwę, której szukasz, i przybliżone położenie miejscowości.')}</p>
    </>
  );
}

export function CalendarFields({ param = '', onChange }: Props) {
  const read = async () => {
    const texts = await Promise.all(calendarSources(param).map(({ address }) => readFeed(address)));
    if (!texts.every((text) => /^\s*BEGIN:VCALENDAR/i.test(text))) throw new Error(t('Pod tym adresem nie ma kalendarza w formacie iCal.'));
    const now = Date.now();
    const next = calendarMeeting(texts.map((text) => ({ at: now, text })), now);
    if (!next) return t('Kalendarz działa. Przez najbliższy tydzień nie ma spotkań.');
    return t('Kalendarz działa. Najbliższe: {0}, {1}.', next.title, new Date(next.start).toLocaleString(locale(), { weekday: 'short', day: 'numeric', month: 'short', ...(next.allDay ? {} : { hour: '2-digit', minute: '2-digit' }) }));
  };
  return (
    <div className="field"><span>{t('Adres kalendarza (iCal)')}</span>
      <LateInput rows={2} data-field="calendar" aria-label={t('Adres kalendarza (iCal)')} value={param} placeholder="https://calendar.google.com/…/basic.ics" onSave={onChange} />
      <Check key={param} disabled={!calendarSources(param).length} read={read} />
      <p className="hint field-hint">{t('Google: ustawienia kalendarza, Integrowanie kalendarza, Tajny adres w formacie iCal. Outlook: Udostępnione kalendarze, Opublikuj kalendarz, link ICS. Kilka kalendarzy wpisz w osobnych liniach.')}</p>
      <p className="hint field-hint">{t('Kto zna ten adres, widzi kalendarz. Zapisuje się w profilu, więc nie udostępniaj pliku z tym profilem.')}</p></div>
  );
}

/** Colors, the bar and what a press does. */
function ValueMore({ settings, change }: { settings: ValueSettings; change: (part: Partial<ValueSettings>) => void }) {
  const { warn, alert, below, most, page } = settings;
  const number = (text: string) => text.trim().slice(0, 12);
  return (
    <Fold title={t('Kolory, pasek i naciśnięcie')} open={Boolean(warn || alert || most || page)}>
      <div className="field-row">
        <div className="field"><span>{t(below ? 'Żółty od tej wartości w dół' : 'Żółty od')}</span><LateInput data-field="value-warn" aria-label={t('Żółty od')} value={warn} placeholder={t('np. 70')} onSave={(text) => change({ warn: number(text) })} /></div>
        <div className="field"><span>{t(below ? 'Czerwony od tej wartości w dół' : 'Czerwony od')}</span><LateInput data-field="value-alert" aria-label={t('Czerwony od')} value={alert} placeholder={t('np. 90')} onSave={(text) => change({ alert: number(text) })} /></div>
      </div>
      <div className="setting"><span>{t('Im mniej, tym gorzej')}</span><Switch label={t('Im mniej, tym gorzej')} checked={below} onChange={(on) => change({ below: on })} /></div>
      <div className="field"><span>{t('Pełny pasek przy')}</span><LateInput data-field="value-most" aria-label={t('Pełny pasek przy')} value={most} placeholder={t('puste: bez paska')} onSave={(text) => change({ most: number(text) })} /></div>
      <div className="field"><span>{t('Naciśnięcie otwiera stronę')}</span><LateInput data-field="value-page" aria-label={t('Naciśnięcie otwiera stronę')} value={page} placeholder={t('puste: odczytuje od nowa')} onSave={(text) => change({ page: text.trim() })} /></div>
    </Fold>
  );
}

/** The value from an address, or with `command` from what a command writes. */
export function ValueFields({ param, command = false, onChange }: Props & { command?: boolean }) {
  const settings = valueParts(param);
  const { commands } = useLocal();
  const change = (part: Partial<ValueSettings>) => onChange(valueText({ ...settings, ...part }));
  /** Typing it here is the consent. */
  const saveCommand = (text: string) => { const address = text.trim(); allowCommand(address); change({ address }); };
  const allowed = !command || !settings.address || commands.includes(settings.address);
  const read = async () => {
    const text = await (command ? readCommand : readFeed)(settings.address);
    const value = readValue(text, settings.path);
    if (value !== undefined) return t('Wartość: {0}', `${value} ${settings.unit}`.trim());
    throw new Error(`${t('Nie ma tu krótkiej wartości. Początek odpowiedzi:')} ${text.trim().slice(0, 200)}`);
  };
  return (
    <>
      {command ? <div className="field"><span>{t('Polecenie PowerShell')}</span><LateInput data-field="value-command" aria-label={t('Polecenie PowerShell')} value={settings.address} placeholder={t('np. & "C:\\Skrypty\\stan.ps1"')} onSave={saveCommand} />
        {!allowed && <><p className="problem" role="status">{t('To polecenie przyszło z pliku albo z kopii, więc na razie nie działa. Zezwól na nie tylko wtedy, gdy wiesz, co robi.')}</p><button className="button field-button" data-field="allow-command" onClick={() => allowCommand(settings.address)}>{t('Zezwól na to polecenie')}</button></>}
        <p className="hint field-hint">{t('Polecenie działa z Twoimi uprawnieniami, bez okna i najwyżej 20 sekund. Na ekranie widać krótki tekst, który wypisze.')}</p></div>
      : <div className="field"><span>{t('Adres')}</span><LateInput data-field="value-address" aria-label={t('Adres')} value={settings.address} placeholder={t('np. http://192.168.1.10/stan')} onSave={(address) => change({ address: address.trim() })} /></div>}
      <div className="field"><span>{t('Miejsce w odpowiedzi JSON (niewymagane)')}</span><LateInput data-field="value-path" aria-label={t('Miejsce w odpowiedzi JSON (niewymagane)')} value={settings.path} placeholder={t('np. main.temp albo items[0].name')} onSave={(path) => change({ path: path.trim() })} /></div>
      <div className="field-row">
        <div className="field"><span>{t('Jednostka')}</span><LateInput data-field="value-unit" aria-label={t('Jednostka')} value={settings.unit} placeholder="°C" onSave={(unit) => change({ unit: unit.trim().slice(0, 12) })} /></div>
        <label className="field"><span>{t('Odczytuj co')}</span><div className="select"><select className="input" value={settings.every} onChange={(event) => change({ every: Number(event.target.value) })}>
          {VALUE_PAUSES.map((pause) => <option key={pause} value={pause}>{pause === 60 ? t('1 godz.') : pause < 1 ? `${pause * 60} s` : `${pause} min`}</option>)}
        </select><ChevronDown size={18} /></div></label>
      </div>
      <ValueMore settings={settings} change={change} />
      <Check key={param} disabled={!settings.address || !allowed} read={read} />
    </>
  );
}

/** The gauges that one key goes through, in the order in which they were chosen. */
export function GaugeSetFields({ param, onChange }: Props) {
  const chosen = gaugeSet(param);
  const toggle = (id: Metric) => { const next = chosen.includes(id) ? chosen.filter((item) => item !== id) : [...chosen, id]; if (next.length) onChange(next.join(' ')); };
  return <div className="field"><span>{t('Wskaźniki')}</span><div className="group-chips" data-field="gauge-set" role="group" aria-label={t('Wskaźniki')}>{(Object.keys(METRICS) as Metric[]).map((id) => <button key={id} className="chip" aria-pressed={chosen.includes(id)} onClick={() => toggle(id)}>{t(METRICS[id][0])}</button>)}</div>
    <p className="hint field-hint">{t('Na początku widać pierwszy z zaznaczonych. Kolejność jest taka, w jakiej je zaznaczasz.')}</p></div>;
}

const POMODORO_NAMES = ['Praca (min)', 'Przerwa (min)', 'Długa przerwa (min)', 'Rundy do długiej'];
export function PomodoroFields({ param, onChange }: Props) {
  const parts = pomodoroParts(param);
  return (
    <div className="pomodoro-fields">
      {POMODORO_NAMES.map((name, index) => <label key={name} className="field"><span>{t(name)}</span><input className="input" type="number" min={1} max={POMODORO_LIMITS[index]} value={parts[index]}
        onChange={(event) => { const next = Math.min(POMODORO_LIMITS[index], Math.max(1, Math.floor(Number(event.target.value)) || 1)); onChange(parts.map((part, other) => other === index ? next : part).join(' ')); }} /></label>)}
    </div>
  );
}

/** Names of the zones as Windows and the browser know them, by the part of the world. */
const ZONES = (Intl as unknown as { supportedValuesOf: (key: string) => string[] }).supportedValuesOf('timeZone').filter((zone) => zone.includes('/') && !zone.startsWith('Etc/'));
const REGIONS: [string, string][] = [['Europe', 'Europa'], ['America', 'Ameryka'], ['Asia', 'Azja'], ['Africa', 'Afryka'], ['Australia', 'Australia'], ['Pacific', 'Pacyfik'], ['Atlantic', 'Atlantyk'], ['Indian', 'Ocean Indyjski'], ['Antarctica', 'Antarktyda'], ['Arctic', 'Arktyka']];
export function ZoneField({ value = '', label = 'Strefa czasowa', empty = 'Jak w komputerze', onChange }: { value?: string; label?: string; empty?: string; onChange: (zone: string) => void }) {
  return (
    <label className="field"><span>{t(label)}</span><div className="select"><select className="input" data-field={label === 'Strefa czasowa' ? 'zone' : 'zone2'} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">{t(empty)}</option>
      <option value="UTC">UTC</option>
      {value && value !== 'UTC' && !ZONES.includes(value) && <option value={value}>{zoneCity(value)}</option>}
      {REGIONS.map(([region, name]) => <optgroup key={region} label={t(name)}>{ZONES.filter((zone) => zone.startsWith(`${region}/`)).map((zone) => <option key={zone} value={zone}>{zoneCity(zone)}</option>)}</optgroup>)}
    </select><ChevronDown size={18} /></div></label>
  );
}
