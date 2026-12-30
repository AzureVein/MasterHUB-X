import { useEffect, useRef, useState, type ReactNode } from 'react';
import license from '../LICENSE?raw';
import { version } from '../package.json';
import { dataFolder, getStartup, logFolder, openProfilesFile, readBackupFile, saveProfilesFile, setAutostart, tryAction, type Backup } from './lib';
import { takeAnimations, withAnimations } from './animations';
import { CloudFields } from './CloudFields';
import { shrinkPictures } from './faces';
import { controlName, describeEvent, deviceStateLabel } from './model';
import { Activity, Bell, ChevronDown, Info, Keyboard, Languages, Layers, Plug, RefreshCw, Volume2 } from 'lucide-react';
import { WARNINGS, WARNING_IDS } from './moduleLights';
import { DARK_AFTER, DEFAULT_TIMES, DOUBLE_RANGE, HOLD_RANGE, THRESHOLD_RANGE, animationsOf, exportProfiles, forgetHabits, importProfiles, readBackup, type Imported, type Settings, type Stored } from './storage';
import type { DeviceStatus, Macro, Profile, Rule, Theme } from './types';
import { Segmented, Slider, Switch } from './ui';
import { UpdatesGroup } from './UpdatesGroup';
import type { SharedState } from './useShared';
import { BACKUP_REASONS, type Backups } from './useBackups';
import type { Updates } from './useUpdates';
import type { AllHardware } from './useHardware';
import { LANGUAGES, errorText, locale, localize, t } from './i18n';

export const REPOSITORY = 'https://github.com/AzureVein/MasterHUB-X';

const timeOf = (timestampMs: number) => new Date(timestampMs).toLocaleTimeString(locale());

function About({ notify }: { notify: (message: string) => void }) {
  const open = (param: string) => void tryAction({ type: 'web', param }).catch((error) => notify(errorText(error)));
  return (
    <>
      <div className="group">
        <div className="row"><span>MasterHUB X<small>Made by AzureVein x Entevo</small></span><em>{t('Wersja {0}', version)}</em></div>
        <div className="row"><span>{t('Kod źródłowy')}<small>{REPOSITORY.replace('https://', '')}</small></span>
          <button className="button field-button" onClick={() => open(REPOSITORY)}>{t('Otwórz')}</button></div>
        <div className="row"><span>{t('Lista zmian')}<small>{t('Co doszło w każdej wersji, po angielsku')}</small></span>
          <button className="button field-button" onClick={() => open(`${REPOSITORY}/releases`)}>{t('Otwórz')}</button></div>
        <details className="license"><summary className="row"><span>{t('Licencja')}<small>{t('Otwarte oprogramowanie, bezpłatne także do użytku komercyjnego')}</small></span><em>MIT</em></summary><pre>{license}</pre></details>
        <div className="row"><span>{t('Ikony')}<small>{t('Font Awesome Free, Fonticons, Inc., licencja CC BY 4.0')}</small></span>
          <button className="button field-button" onClick={() => open('https://fontawesome.com/license/free')}>{t('Otwórz')}</button></div>
        <div className="row"><span>HubDeck<small>{t('Część rozwiązań, The HubDeck contributors, licencja MIT')}</small></span>
          <button className="button field-button" onClick={() => open('https://github.com/Przemotar/hubdeck')}>{t('Otwórz')}</button></div>
        <div className="row"><span className="hint">{t('Niezależny projekt, niepowiązany z firmą Cooler Master.')}</span></div>
      </div>
    </>
  );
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

/** What the user has to finish by hand after loading a profile of the original program. */
function ImportReport({ report, onClose }: { report: NonNullable<Imported['original']>; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog className="dialog import-report" ref={ref} onClose={onClose} aria-labelledby="import-title">
      <h2 id="import-title">{t('Profil wczytany, kilka rzeczy wymaga uwagi')}</h2>
      {report.filter(({ leftovers }) => leftovers.length).map(({ profile, leftovers }) => (
        <section key={profile}>
          {report.length > 1 && <h3>{profile}</h3>}
          <ul>{leftovers.map(({ control, page, action, reason }, index) => <li key={index}><b>{page && `${page}, `}{controlName(control)}</b><span>{action}: {reason}</span></li>)}</ul>
        </section>
      ))}
      <div className="dialog-buttons"><button className="button primary" autoFocus onClick={onClose}>{t('Rozumiem')}</button></div>
    </dialog>
  );
}

const dateOf = (time: number) => new Date(time).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' });

function BackupDialog({ list, onPick, onClose }: { list: Backup[]; onPick: (backup: Backup) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog className="dialog backup-dialog" ref={ref} onClose={onClose} aria-labelledby="backup-title">
      <h2 id="backup-title">{t('Przywróć kopię zapasową')}</h2>
      <p>{t('Profile, motywy, makra i reguły wrócą do stanu z wybranej chwili. Obecny stan też trafi do kopii, więc możesz do niego wrócić.')}</p>
      <div className="group">
        {list.map((backup) => <div className="row" key={backup.id}><span>{dateOf(backup.time)}<small>{t(BACKUP_REASONS[backup.reason])}</small></span>
          <button className="button field-button" data-backup={backup.id} onClick={() => onPick(backup)}>{t('Przywróć')}</button></div>)}
      </div>
      <div className="dialog-buttons"><button className="button field-button" onClick={onClose}>{t('Anuluj')}</button></div>
    </dialog>
  );
}

function ProfilesGroup({ shared, profiles, macros, rules, themes, backups, onImport, onRestore, notify }: Pick<SettingsPageProps, 'profiles' | 'macros' | 'rules' | 'themes' | 'backups' | 'shared' | 'onImport' | 'onRestore' | 'notify'>) {
  const [choosing, setChoosing] = useState(false);
  const restore = ({ id, time }: Backup) => { setChoosing(false); run(async () => onRestore(readBackup(await readBackupFile(id)), t('Przywrócono kopię: {0}', dateOf(time))))(); };
  const run = (action: () => Promise<void>) => () => { action().catch((error) => notify(errorText(error))); };
  const save = run(async () => {
    const path = await saveProfilesFile(await withAnimations(exportProfiles(profiles, macros, themes, rules), animationsOf(profiles, themes)));
    if (path) notify(t('Zapisano profile: {0}', path));
  });
  const open = run(async () => {
    const text = await openProfilesFile();
    if (text === null) return;
    const { original, ...added } = importProfiles(await takeAnimations(text), profiles, macros, themes, rules);
    onImport(original ? { ...added, profiles: await Promise.all(added.profiles.map(shrinkPictures)) } : added);
    if (original?.some(({ leftovers }) => leftovers.length)) setReport(original);
  });
  const [report, setReport] = useState<NonNullable<Imported['original']> | null>(null);
  return (
    <>
      <div className="group">
        <div className="row"><span>{t('Zapisz do pliku')}<small>{t('Wszystkie profile z akcjami i obrazkami oraz motywy, makra i reguły.')}</small></span><button className="button field-button" data-field="export" onClick={save}>{t('Zapisz')}</button></div>
        <div className="row"><span>{t('Wczytaj z pliku')}<small>{t('Profile z pliku dołączą do obecnych. Możesz też wybrać plik .mhz z oryginalnego MasterHUB.')}</small></span><button className="button field-button" data-field="import" onClick={open}>{t('Wczytaj')}</button></div>
        <div className="row"><span>{t('Kopie zapasowe')}<small>{t('Powstają same: raz dziennie oraz przed wczytaniem pliku, usunięciem profilu i przywróceniem kopii. Zostaje 30 ostatnich.')}{backups.list[0] && ` ${t('Ostatnia: {0}.', dateOf(backups.list[0].time))}`}</small></span>
          <button className="button field-button" data-field="backup" onClick={() => void backups.make('manual').then((made) => { if (made) notify(t('Zrobiono kopię zapasową.')); })}>{t('Zrób teraz')}</button>
          <button className="button field-button" data-field="restore" disabled={!backups.list.length} onClick={() => setChoosing(true)}>{t('Przywróć')}</button></div>
        <div className="row"><span>{t('Folder z danymi')}<small>{t('Każdy profil jest osobnym plikiem. Zanim coś tam zmienisz, zamknij program.')}</small></span>
          <button className="button field-button" data-field="data-folder" onClick={run(async () => tryAction({ type: 'folder', param: await dataFolder() }))}>{t('Otwórz')}</button></div>
      </div>
      <CloudFields shared={shared} notify={notify} />
      {choosing && <BackupDialog list={backups.list} onPick={restore} onClose={() => setChoosing(false)} />}
      {report && <ImportReport report={report} onClose={() => setReport(null)} />}
    </>
  );
}

const SECTIONS = [
  { id: 'general', name: 'Język i praca w tle', Icon: Languages }, { id: 'hardware', name: 'Sprzęt', Icon: Plug }, { id: 'warnings', name: 'Światła, które ostrzegają', Icon: Bell },
  { id: 'volume', name: 'Głośność', Icon: Volume2 }, { id: 'keys', name: 'Przyciski', Icon: Keyboard }, { id: 'profiles', name: 'Profile i kopie', Icon: Layers },
  { id: 'updates', name: 'Aktualizacje', Icon: RefreshCw }, { id: 'diagnostics', name: 'Diagnostyka', Icon: Activity }, { id: 'about', name: 'O programie', Icon: Info },
] as const;
type SectionId = typeof SECTIONS[number]['id'];

const Section = ({ id, children }: { id: SectionId; children: ReactNode }) => <section id={`settings-${id}`}><h2>{t(SECTIONS.find((item) => item.id === id)!.name)}</h2>{children}</section>;

/** The section at the top of the window, or the last one after scrolling to the end. */
function sectionAt(page: HTMLElement, ids: SectionId[]): SectionId {
  if (page.scrollTop + page.clientHeight >= page.scrollHeight - 4) return ids[ids.length - 1];
  const top = page.getBoundingClientRect().top + 80;
  return ids.filter((id) => document.getElementById(`settings-${id}`)!.getBoundingClientRect().top <= top).pop() ?? ids[0];
}

interface SettingsPageProps {
  onTest: () => void;
  settings: Settings;
  onSettings: (settings: Settings) => void;
  hardware: AllHardware;
  /** The name of the base of a module, with several bases. */
  baseOf: (device: DeviceStatus) => string | undefined;
  profiles: Profile[];
  macros: Macro[];
  rules: Rule[];
  themes: Theme[];
  backups: Backups;
  shared: SharedState;
  updates: Updates;
  onImport: (added: Omit<Imported, 'original'>) => void;
  onRestore: (stored: Stored, message: string) => void;
  notify: (message: string) => void;
}

export function SettingsPage({ baseOf, onTest, settings, onSettings, hardware, profiles, macros, rules, themes, backups, updates, shared, onImport, onRestore, notify }: SettingsPageProps) {
  const [open, setOpen] = useState<SectionId>('general');
  const shown = SECTIONS.filter(({ id }) => id === 'profiles' ? hardware.desktop : id === 'updates' ? updates.possible : true);
  return (
    <div className="settings">
      <nav className="list" aria-label={t('Części ustawień')}>{shown.map(({ id, name, Icon }) => <button key={id} data-section={id} aria-current={id === open || undefined}
        onClick={() => { setOpen(id); document.getElementById(`settings-${id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }}><Icon size={18} /><span>{t(name)}</span></button>)}</nav>
      <div className="page" onScroll={({ currentTarget }) => setOpen(sectionAt(currentTarget, shown.map(({ id }) => id)))}><div className="page-content">
        <Section id="general">
          <div className="group">
        <div className="row" data-field="language"><span>{t('Język programu')}<small>{t('Nazwy nadane przez Ciebie nie zmieniają się.')}</small></span>
          <Segmented label="" value={settings.language} options={LANGUAGES} onChange={(language) => onSettings({ ...settings, language })} /></div>
        <div className="row" data-field="half-day-clock"><span>{t('Zegar na ekranach')}<small>{t('Dotyczy zegarów na przyciskach i na Dialu.')}</small></span>
          <Segmented label="" value={settings.halfDayClock ? 'half' : 'full'} options={[['full', t('24 godziny')], ['half', t('12 godzin')]]} onChange={(value) => onSettings({ ...settings, halfDayClock: value === 'half' })} /></div>
            {hardware.desktop && <>
          <div className="row"><span>{t('Działaj dalej po zamknięciu okna')}<small>{t('Aplikacja zostaje przy zegarze. Zakończysz ją z menu ikony.')}</small></span>
            <Switch label={t('Działaj dalej po zamknięciu okna')} checked={settings.background} onChange={(background) => onSettings({ ...settings, background })} /></div>
          <AutostartRow notify={notify} />
            </>}
          </div>
        </Section>
        <Section id="hardware">
          <div className="group">
        <div className="row"><span>{t('Zaznaczaj element, którego używasz')}<small>{t('Gdy okno Studio jest aktywne, naciśnięcie lub poruszenie elementu na module zaznacza go na ekranie.')}</small></span>
          <Switch label={t('Zaznaczaj element, którego używasz')} checked={settings.followTouch} onChange={(followTouch) => onSettings({ ...settings, followTouch })} /></div>
        <div className="row" data-field="keep-place"><span>{t('Pusty przycisk zapamiętuje miejsce')}<small>{t('Przytrzymaj go ponad sekundę, a dostanie stronę, folder albo program, który masz teraz przed sobą.')}</small></span>
          <Switch label={t('Pusty przycisk zapamiętuje miejsce')} checked={settings.keepPlace} onChange={(keepPlace) => onSettings({ ...settings, keepPlace })} /></div>
        <div className="row" data-field="next-key"><span>{t('Podświetlaj następny przycisk')}<small>{t('Program liczy, co zwykle naciskasz po danym przycisku, programie lub rozpoczęciu rozmowy, i obwodzi ten przycisk ramką. Dane zostają na tym komputerze.')}</small></span>
          {settings.nextKey && <button className="button field-button" data-field="forget-next" onClick={() => { forgetHabits(); notify(t('Zapomniano Twoje nawyki. Program uczy się od nowa.')); }}>{t('Zapomnij')}</button>}
          <Switch label={t('Podświetlaj następny przycisk')} checked={settings.nextKey} onChange={(nextKey) => onSettings({ ...settings, nextKey })} /></div>
        <div className="row"><span>{t('Łącz ze sprzętem po uruchomieniu')}<small>{t('Zamknij wcześniej oryginalny program Cooler Master.')}</small></span>
          <Switch label={t('Łącz ze sprzętem po uruchomieniu')} checked={settings.autoConnect} onChange={(autoConnect) => onSettings({ ...settings, autoConnect })} /></div>
        <div className="row"><span>{t('Test modułów')}<small>{t('Program poprosi o użycie każdego elementu i pokaże, co nie odpowiada.')}</small></span>
          <button className="button field-button" data-field="module-test" onClick={onTest}>{t('Rozpocznij')}</button></div>
        <div className="row" data-field="fader-threshold"><span>{t('Próg faderów')}<small>{t('Fader, który stoi, reaguje dopiero po takiej zmianie. Większy próg pomaga, gdy wartość sama pływa. Przy 1% liczy się każda zmiana.')}</small></span>
          <Slider label="" name={t('Próg faderów')} unit="%" {...THRESHOLD_RANGE} value={settings.faderThreshold} onChange={(faderThreshold) => onSettings({ ...settings, faderThreshold })} /></div>
        <div className="row" data-field="dark-after"><span>{t('Wygaś moduły, gdy nikogo nie ma')}<small>{t('Ekrany i światła gasną, gdy przez ten czas nie używasz myszy, klawiatury ani modułów. Pierwszy ruch je budzi.')}</small></span>
          <div className="select"><select className="input" aria-label={t('Wygaś moduły, gdy nikogo nie ma')} value={settings.darkAfter} onChange={(event) => onSettings({ ...settings, darkAfter: Number(event.target.value) })}>
            {DARK_AFTER.map((minutes) => <option key={minutes} value={minutes}>{minutes ? t('Po {0} min', minutes) : t('Nigdy')}</option>)}
          </select><ChevronDown size={18} /></div></div>
        <div className="row"><span>{t('Wygaś moduły po zablokowaniu komputera')}<small>{t('Zapalą się po odblokowaniu.')}</small></span>
          <Switch label={t('Wygaś moduły po zablokowaniu komputera')} checked={settings.darkLocked} onChange={(darkLocked) => onSettings({ ...settings, darkLocked })} /></div>
          </div>
        </Section>
        <Section id="warnings">
          <div className="group" data-field="warnings">
        {WARNING_IDS.map((id) => <div className="row" key={id}><span>{t(WARNINGS[id].name)}<small>{t(WARNINGS[id].detail)}</small></span>
          <Switch label={t(WARNINGS[id].name)} checked={settings.warnings[id]} onChange={(on) => onSettings({ ...settings, warnings: { ...settings.warnings, [id]: on } })} /></div>)}
          </div>
        </Section>
        <Section id="volume">
          <div className="group">
        <div className="row"><span>{t('Pokazuj okienko głośności Windows')}<small>{t('Pojawia się, gdy zmieniasz głośność całego systemu z modułów, tak jak przy klawiszach głośności.')}</small></span>
          <Switch label={t('Pokazuj okienko głośności Windows')} checked={settings.volumePopup} onChange={(volumePopup) => onSettings({ ...settings, volumePopup })} /></div>
        <div className="row"><span>{t('Wolne pokrętło przejmuje grający program')}<small>{t('Pokrętło bez akcji obrotu zmienia głośność programu, który właśnie gra, a naciśnięte wycisza go. Po minucie ciszy znowu jest wolne.')}</small></span>
          <Switch label={t('Wolne pokrętło przejmuje grający program')} checked={settings.help.freeKnob} onChange={(freeKnob) => onSettings({ ...settings, help: { ...settings.help, freeKnob } })} /></div>
          </div>
        </Section>
        <Section id="keys">
          <div className="group">
        <div className="row"><span>{t('Pobieraj ikony stron internetowych')}<small>{t('Przycisk ze stroną pokazuje jej ikonę. Program pobiera ją prosto z tej strony i zapamiętuje.')}</small></span>
          <Switch label={t('Pobieraj ikony stron internetowych')} checked={settings.siteIcons} onChange={(siteIcons) => onSettings({ ...settings, siteIcons })} /></div>
        <div className="row"><span>{t('Czas przytrzymania')}<small>{t('Po takim czasie działa akcja przytrzymania.')}</small></span>
          <Slider label="" name={t('Czas przytrzymania')} unit=" ms" step={50} {...HOLD_RANGE} value={settings.holdTime} onChange={(holdTime) => onSettings({ ...settings, holdTime })} /></div>
        <div className="row"><span>{t('Czas dwukliku')}<small>{t('Najdłuższa przerwa między naciśnięciami. O tyle później działa też pojedyncze naciśnięcie, ale tylko na przyciskach z dwuklikiem.')}</small></span>
          <Slider label="" name={t('Czas dwukliku')} unit=" ms" step={50} {...DOUBLE_RANGE} value={settings.doubleTime} onChange={(doubleTime) => onSettings({ ...settings, doubleTime })} /></div>
        {(settings.holdTime !== DEFAULT_TIMES.holdTime || settings.doubleTime !== DEFAULT_TIMES.doubleTime)
          && <div className="row"><span className="hint">{t('Domyślnie {0} ms i {1} ms.', DEFAULT_TIMES.holdTime, DEFAULT_TIMES.doubleTime)}</span><button className="button field-button" onClick={() => onSettings({ ...settings, ...DEFAULT_TIMES })}>{t('Przywróć domyślne')}</button></div>}
          </div>
        </Section>
        {hardware.desktop && <Section id="profiles"><ProfilesGroup shared={shared} profiles={profiles} macros={macros} rules={rules} themes={themes} backups={backups} onImport={onImport} onRestore={onRestore} notify={notify} /></Section>}
        {updates.possible && <Section id="updates"><UpdatesGroup updates={updates} automatic={settings.checkUpdates} onAutomatic={(checkUpdates) => onSettings({ ...settings, checkUpdates })} notify={notify} /></Section>}
        <Section id="diagnostics">
          <div className="group">
        {hardware.devices.map((device) => <div className="row" key={device.id}><span>{device.label}<small>{[baseOf(device), localize(device.detail)].filter(Boolean).join(' · ')}</small></span><em>{deviceStateLabel(device)}</em></div>)}
        {hardware.desktop && <div className="row"><span>{t('Dziennik modułów')}<small>{t('Mały plik z rozłączeniami i błędami wysyłania. Nie ma w nim nazw programów ani treści profili.')}</small></span>
          <button className="button field-button" data-field="log-folder" onClick={() => { logFolder().then((param) => tryAction({ type: 'folder', param })).catch((error) => notify(errorText(error))); }}>{t('Otwórz')}</button></div>}
          </div>
          <h3>{t('Ostatnie zdarzenia ze sprzętu')}</h3>
          <div className="group events">
        {hardware.events.slice(0, 12).map((event, index) => <div className="row" key={`${event.timestampMs}-${index}`}><span>{describeEvent(event)}</span><em>{timeOf(event.timestampMs)}</em></div>)}
        {!hardware.events.length && <div className="row"><span className="hint">{t('Połącz sprzęt i porusz dowolnym elementem.')}</span></div>}
          </div>
        </Section>
        <Section id="about"><About notify={notify} /></Section>
      </div></div>
    </div>
  );
}
