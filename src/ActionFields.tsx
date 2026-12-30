import { useEffect, useRef, useState } from 'react';
import { ChevronDown, FolderOpen, Keyboard, Plus } from 'lucide-react';
import { ClaudeFields, PlaceFields } from './ClaudeFields';
import { WhatsAppChatFields } from './WhatsAppFields';
import { HTTP_METHODS, readRequest, requestText, type HttpRequest } from './http';
import { CalendarFields, GaugeSetFields, PomodoroFields, ValueFields, WeatherFields } from './FeedFields';
import { HomeFields } from './HomeFields';
import { errorText, t } from './i18n';
import { PAGE_TARGETS, ROOT_PAGE, findPlace, pageRoute, placeTarget } from './keyPages';
import { checkAction, checkSteps, inDesktopApp, listAudioPrograms, pickPath } from './lib';
import { Switch } from './ui';
import { ACTIONS, pressesKeys, startsProgram, turnShortcuts, withoutHeld } from './model';
import { ClipFields } from './ClipFields';
import { MonitorInputFields, TurnInputFields } from './MonitorInputFields';
import { ObsFields } from './ObsFields';
import { CameraSetFields, CameraTurnFields } from './CameraFields';
import { StreamlabsFields } from './StreamlabsFields';
import { TWITCH_LIMITS } from './twitch';
import { ChatModeFields, TwitchTitleFields } from './TwitchFields';
import { GameFields } from './GamePicker';
import { ProgramDialog, ProgramSelect } from './ProgramPicker';
import { SoundFields } from './SoundFields';
import { SoundDeviceFields } from './SoundDeviceFields';
import { DeviceField, PlaylistField } from './SpotifyFields';
import { ScreenPartFields, WindowField, WindowSetFields } from './WindowFields';
import { EXTRA_KEYS, modifierText, shortcutText, withExtraKey } from './shortcut';
import type { Action, MacroStep, Profile } from './types';

/** Asks the action engine whether the action can work, so the user does not find out only on the hardware. */
export function useProblem(action?: Action): string | null {
  const [problem, setProblem] = useState<string | null>(null);
  const { type, param } = action ?? {};
  useEffect(() => {
    setProblem(null);
    if (!type || !inDesktopApp()) return;
    let current = true;
    checkAction({ type, param }).then((result) => { if (current) setProblem(result); }, () => {});
    return () => { current = false; };
  }, [type, param]);
  return problem;
}

/** What is wrong with each step. */
export function useProblems(steps: MacroStep[]): (string | null)[] {
  const [problems, setProblems] = useState<(string | null)[]>([]);
  useEffect(() => {
    if (!inDesktopApp()) return;
    let current = true;
    checkSteps(steps).then((result) => { if (current) setProblems(result); }, () => {});
    return () => { current = false; };
  }, [steps]);
  return problems;
}

function PathField({ action, onChange, notify }: { action: Action; onChange: ParamFieldProps['onChange']; notify: (message: string) => void }) {
  const { label, placeholder } = ACTIONS[action.type].param!;
  const [choosing, setChoosing] = useState(false);
  const browse = async () => {
    try {
      const path = await pickPath(action.type);
      if (path) onChange(path);
    } catch (error) { notify(errorText(error)); }
  };
  return (
    <div className="field"><span>{t(label)}</span><div className="field-row">
      <input className="input" aria-label={t(label)} value={action.param ?? ''} placeholder={placeholder && t(placeholder)} onChange={(event) => onChange(event.target.value)} />
      {inDesktopApp() && <button className="button field-button" onClick={() => { if (action.type === 'app') setChoosing(true); else void browse(); }}><FolderOpen size={18} />{t('Wybierz')}</button>}
    </div>{choosing && <ProgramDialog wanted="start" onPick={onChange} onClose={() => setChoosing(false)} notify={notify} />}</div>
  );
}

/** A program that starts together with opening a page or a folder of keys. */
export function StartField({ value, onChange, notify }: { value: string; onChange: (command: string) => void; notify: (message: string) => void }) {
  const [choosing, setChoosing] = useState(false);
  return (
    <div className="field"><span>{t('Uruchom też program (niewymagane)')}</span><div className="field-row">
      <input className="input" data-field="start" aria-label={t('Uruchom też program (niewymagane)')} value={value} placeholder={t('np. C:\\Program Files\\OBS\\obs64.exe')} onChange={(event) => onChange(event.target.value)} />
      {inDesktopApp() && <button className="button field-button" onClick={() => setChoosing(true)}><FolderOpen size={18} />{t('Wybierz')}</button>}
    </div>{choosing && <ProgramDialog wanted="start" onPick={onChange} onClose={() => setChoosing(false)} notify={notify} />}</div>
  );
}

/** What happens to a program that already runs. */
export function RunningField({ action, onKey = false, onScreen = false, onChange }: { action: Action; onKey?: boolean; /** The key can tell whether the program runs. */ onScreen?: boolean; onChange: (action: Action) => void }) {
  if (action.type === 'game' && action.param && onScreen) return <div className="setting"><span>{t('Pokazuj, czy gra działa')}</span><Switch label={t('Pokazuj, czy gra działa')} checked={action.shows === true} onChange={(on) => { const { shows: _, ...silent } = action; onChange(on ? { ...silent, shows: true } : silent); }} /></div>;
  const { running, ...rest } = action;
  if (action.type === 'web') return <><div className="setting" data-field="open-tab"><span>{t('Przejdź do otwartej karty')}</span><Switch label={t('Przejdź do otwartej karty')} checked={running === true} onChange={(on) => onChange(on ? { ...rest, running: true } : rest)} /></div>
    <p className="hint field-hint">{t(running ? 'Gdy ta strona jest już otwarta w przeglądarce, pokaże się jej karta. W przeciwnym razie otworzy się nowa.' : 'Każde naciśnięcie otwiera stronę w nowej karcie.')}</p></>;
  if (!startsProgram(action)) return null;
  const { shows, ...silent } = action;
  return (
    <>
      <div className="setting"><span>{t('Przejdź do uruchomionego programu')}</span><Switch label={t('Przejdź do uruchomionego programu')} checked={running === true} onChange={(on) => onChange(on ? { ...rest, running: true } : rest)} /></div>
      <p className="hint field-hint">{t(running ? onKey && action.type === 'app' ? 'Pokazuje okno działającego programu albo go uruchamia. Kolejne naciśnięcie chowa okno, a gdy jest ich kilka, przechodzi do następnego.' : 'Gdy program już działa, pokaże się jego okno. Gdy nie działa, uruchomi się.' : 'Za każdym razem uruchomi się od nowa. Część programów i tak pozwala tylko na jedno okno.')}</p>
      {onScreen && action.type === 'app' && <div className="setting"><span>{t('Pokazuj, czy program działa')}</span><Switch label={t('Pokazuj, czy program działa')} checked={shows === true} onChange={(on) => onChange(on ? { ...silent, shows: true } : silent)} /></div>}
    </>
  );
}

/** For games and programs that ignore usual shortcuts. */
export function GameField({ action, onChange }: { action: Action; onChange: (action: Action) => void }) {
  if (!pressesKeys(action.type)) return null;
  const { game, ...rest } = action;
  return <GameSwitch on={game === true} onChange={(on) => onChange(on ? { ...rest, game: true } : rest)} />;
}
/** A key that works like the one on a keyboard, for example Shift. */
export function HeldField({ action, onChange }: { action: Action; onChange: (action: Action) => void }) {
  if (action.type !== 'keys') return null;
  const { held, ...rest } = action;
  return (
    <><div className="setting" data-field="held"><span>{t('Trzymaj klawisze razem z przyciskiem')}</span><Switch label={t('Trzymaj klawisze razem z przyciskiem')} checked={held === true} onChange={(on) => onChange(on ? { ...rest, held: true } : rest)} /></div>
      <p className="hint field-hint">{t('Skrót działa tak długo, jak trzymasz przycisk. Przydatne dla samego Shift, Ctrl lub Alt.')}</p></>
  );
}
export const GameSwitch = ({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) => (
  <><div className="setting" data-field="game"><span>{t('Tryb gier (emulowana klawiatura)')}</span><Switch label={t('Tryb gier (emulowana klawiatura)')} checked={on} onChange={onChange} /></div>
    <p className="hint field-hint">{t('Klawisze działają jak na prawdziwej klawiaturze. Włącz, gdy gra albo program nie reaguje na zwykły skrót.')}</p></>
);

/** Stays with the program also when it is closed. */
function ProgramField({ action, inMacro, onChange, notify }: Pick<ParamFieldProps, 'action' | 'inMacro' | 'onChange' | 'notify'>) {
  return (
    <div className="field"><span>Program</span>
      <ProgramSelect value={action.param ?? ''} name={action.name} first={AUDIO_PROGRAMS} onChange={onChange} notify={notify} />
      <p className="hint field-hint">{inMacro ? t('Poziom zamkniętego programu ustawi się, gdy zacznie on grać.') : t('Przypisanie zostaje na stałe, także gdy program jest zamknięty.')}</p></div>
  );
}
const AUDIO_PROGRAMS = { title: 'Mają teraz dźwięk', load: listAudioPrograms };

export function ShortcutField({ value, label = ACTIONS.keys.param!.label, onChange }: { value: string; label?: string; onChange: (text: string) => void }) {
  const { placeholder } = ACTIONS.keys.param!;
  const [recording, setRecording] = useState(false);
  /** Modifiers that are down. They become the shortcut when they are released without another key. */
  const alone = useRef<string | null>(null);
  return (
    <div className="field"><span>{t(label)}</span><div className="field-row">
      <input className="input" aria-label={t(label)} value={value} placeholder={placeholder && t(placeholder)} onChange={(event) => onChange(event.target.value)} />
      <button className="button field-button" aria-pressed={recording} onClick={() => setRecording(!recording)} onBlur={() => setRecording(false)}
        onKeyDown={(event) => {
          if (!recording) return;
          event.preventDefault();
          event.nativeEvent.stopImmediatePropagation();
          alone.current = modifierText(event);
          const text = shortcutText(event);
          if (text) { onChange(text); setRecording(false); }
        }}
        onKeyUp={(event) => {
          if (!recording || !alone.current) return;
          event.preventDefault();
          onChange(alone.current);
          alone.current = null;
          setRecording(false);
        }}><Keyboard size={18} />{recording ? t('Naciśnij skrót') : t('Nagraj')}</button>
    </div>
    <div className="select extra-keys"><select className="input" aria-label={t('Klawisze F13–F24')} value={EXTRA_KEYS.find((name) => value.toUpperCase().split('+').at(-1)?.trim() === name) ?? ''} onChange={(event) => onChange(withExtraKey(value, event.target.value))}>
      <option value="">{t('Klawisze F13–F24')}</option>
      {EXTRA_KEYS.map((name) => <option key={name}>{name}</option>)}
    </select><ChevronDown size={18} /></div></div>
  );
}

/** Names that the engine fills in. They depend on the language only here. */
function TextField({ param = '', copied = false, onChange }: { param?: string; copied?: boolean; onChange: (text: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const insert = (name: string) => {
    const { selectionStart, selectionEnd } = ref.current!;
    onChange(param.slice(0, selectionStart) + name + param.slice(selectionEnd));
    ref.current!.focus();
  };
  return (
    <div className="field"><span>{t('Tekst')}</span>
      <textarea className="input" ref={ref} rows={5} maxLength={4000} aria-label={t('Tekst')} value={param} onChange={(event) => onChange(event.target.value)} />
      <div className="field-row insert-row">{['{data}', '{godzina}'].map((name) => <button key={name} className="button field-button" onClick={() => insert(t(name))}><Plus size={16} />{name === '{data}' ? t('Data') : t('Godzina')}</button>)}</div>
      <p className="hint field-hint">{t(copied ? 'Tekst zastąpi to, co jest w schowku. Nie wpisuj tu haseł, bo tekst zapisuje się w pliku z profilami.' : 'Tekst trafia do programu, który jest wtedy aktywny. Nie wpisuj tu haseł, bo tekst zapisuje się w pliku z profilami.')}</p></div>
  );
}

/** One shortcut for each direction. */
function TurnShortcutFields({ action, onChange }: { action: Action; onChange: (text: string) => void }) {
  const [left, right] = turnShortcuts(action.param);
  return (
    <>
      <ShortcutField label={'W lewo lub w dół'} value={left} onChange={(text) => onChange(`${text.replaceAll('|', '')} | ${right}`)} />
      <ShortcutField label={'W prawo lub w górę'} value={right} onChange={(text) => onChange(`${left} | ${text.replaceAll('|', '')}`)} />
    </>
  );
}

export function TimerFields({ param = '', onChange }: { param?: string; onChange: (text: string) => void }) {
  const [minutes, seconds = '0'] = param.split(':');
  const change = (newMinutes: string, newSeconds: string) => {
    const rest = Math.min(59, Math.max(0, Math.floor(Number(newSeconds))));
    onChange(`${Math.min(599, Math.max(0, Math.floor(Number(newMinutes))))}${rest ? `:${String(rest).padStart(2, '0')}` : ''}`);
  };
  return (
    <div className="field-row timer-fields">
      <label className="field"><span>{t('Minuty')}</span><input className="input" type="number" min={0} max={599} value={String(Number(minutes))} onChange={(event) => change(event.target.value, seconds)} /></label>
      <label className="field"><span>{t('Sekundy')}</span><input className="input" type="number" min={0} max={59} value={String(Number(seconds))} onChange={(event) => change(minutes, event.target.value)} /></label>
    </div>
  );
}

function HttpFields({ param, onChange }: { param?: string; onChange: (text: string) => void }) {
  const request = readRequest(param);
  const change = (part: Partial<HttpRequest>) => onChange(requestText({ ...request, ...part }));
  return (
    <>
      <label className="field"><span>{t('Metoda')}</span><div className="select"><select className="input" value={request.method} onChange={(event) => change({ method: event.target.value })}>
        {HTTP_METHODS.map((method) => <option key={method}>{method}</option>)}
      </select><ChevronDown size={18} /></div></label>
      <label className="field"><span>{t('Adres')}</span><input className="input" spellCheck={false} value={request.address} placeholder={t('np. http://192.168.1.10/webhook')} onChange={(event) => change({ address: event.target.value })} /></label>
      <label className="field"><span>{t('Nagłówki (niewymagane)')}</span>
        <textarea className="input" rows={2} spellCheck={false} value={request.headers} placeholder={'Authorization: Bearer …'} onChange={(event) => change({ headers: event.target.value })} /></label>
      {request.method !== 'GET' && <label className="field"><span>{t('Treść (niewymagana)')}</span>
        <textarea className="input" rows={4} spellCheck={false} value={request.body} placeholder={'{ "text": "MasterHUB X" }'} onChange={(event) => change({ body: event.target.value })} /></label>}
      <p className="hint field-hint">{t('Adres, nagłówki i treść trafiają do pliku z profilami, więc nie udostępniaj go, jeśli zawierają hasła lub klucze.')}</p>
    </>
  );
}

interface ParamFieldProps {
  action: Action;
  /** Profiles that can be chosen. */
  profiles: Profile[];
  inMacro?: boolean;
  /** `name` comes with a program from the list. */
  onChange: (text: string, name?: string) => void;
  notify: (message: string) => void;
}

/** The setting of an action, the same in the Studio and in a macro. */
export function ParamField({ action, profiles, inMacro, onChange, notify }: ParamFieldProps) {
  const { type } = action;
  const { param } = ACTIONS[type];
  if (!param) return null;
  if (type === 'appVolume' || type === 'muteProgram') return <ProgramField action={action} inMacro={inMacro} onChange={onChange} notify={notify} />;
  if (type === 'windowView' || type === 'peekWindow') return <WindowField action={action} onChange={onChange} notify={notify} />;
  if (type === 'windowSet') return <WindowSetFields action={action} onChange={onChange} notify={notify} />;
  if (type === 'pomodoro') return <PomodoroFields param={action.param} onChange={onChange} />;
  if (type === 'weather') return <WeatherFields param={action.param} onChange={onChange} />;
  if (type === 'calendar') return <CalendarFields param={action.param} onChange={onChange} />;
  if (type === 'webValue' || type === 'scriptValue') return <ValueFields key={type} param={action.param} command={type === 'scriptValue'} onChange={onChange} />;
  if (type === 'gauges') return <GaugeSetFields param={action.param} onChange={onChange} />;
  if (type === 'turnInput') return <TurnInputFields param={action.param} onChange={onChange} notify={notify} />;
  if (type === 'sound') return <SoundFields param={action.param} onChange={onChange} notify={notify} />;
  if (type === 'screenPart') return <ScreenPartFields action={action} onChange={onChange} notify={notify} />;
  if (type === 'keys') return <ShortcutField value={action.param ?? ''} onChange={onChange} />;
  if (type === 'text' || type === 'copyText') return <TextField param={action.param} copied={type === 'copyText'} onChange={onChange} />;
  if (type === 'soundDevice') return <SoundDeviceFields param={action.param} onChange={onChange} notify={notify} />;
  if (type === 'clipSave') return <ClipFields param={action.param} onChange={onChange} notify={notify} />;
  if (type === 'monitorInput') return <MonitorInputFields param={action.param} onChange={onChange} notify={notify} />;
  if (type === 'http') return <HttpFields param={action.param} onChange={onChange} />;
  if (type === 'turnKeys') return <TurnShortcutFields action={action} onChange={onChange} />;
  if (type === 'game') return <GameFields action={action} onChange={onChange} notify={notify} />;
  if (type === 'app' || type === 'folder' || type === 'script') return <PathField action={action} onChange={onChange} notify={notify} />;
  if (ACTIONS[type].integration === 'home') return <HomeFields action={action} onChange={onChange} />;
  if (type === 'claudePrompt' || type === 'claudePick' || type === 'claudeNew') return <ClaudeFields action={action} onChange={onChange} notify={notify} />;
  if (type === 'claudeSession' || type === 'claudeStop' || type === 'claudeAnswer') return <PlaceFields action={action} onChange={onChange} />;
  if (type === 'whatsappChat') return <WhatsAppChatFields action={action} onChange={onChange} />;
  if (type === 'spotifyDevice') return <DeviceField action={action} onChange={onChange} notify={notify} />;
  if (type === 'spotifyAdd' || type === 'spotifyPlay') return <PlaylistField action={action} onChange={onChange} notify={notify} />;
  if (type === 'camera') return <CameraTurnFields action={action} onChange={onChange} notify={notify} />;
  if (type === 'cameraSet') return <CameraSetFields action={action} onChange={onChange} notify={notify} />;
  if (type === 'twitchMode') return <ChatModeFields action={action} onChange={onChange} />;
  if (type === 'twitchTitle') return <TwitchTitleFields action={action} onChange={onChange} />;
  if (ACTIONS[type].integration === 'streamlabs' && !param.options) return <StreamlabsFields action={action} onChange={onChange} />;
  if (type === 'scene' || type === 'sourceVisibility' || type === 'obsMute' || type === 'obsVolume' || (type.startsWith('obs') && !ACTIONS[type].param?.options && type !== 'obsSplit' && type !== 'obsChapter')) return <ObsFields action={action} onChange={onChange} />;
  if (type === 'profile' || param.options) return (
    <label className="field"><span>{t(param.label)}</span>
      <div className="select"><select className="input" value={action.param ?? ''} onChange={(event) => onChange(event.target.value)}>
        {type === 'profile' && <option value="">{profiles.length ? t('Wybierz profil') : t('Najpierw dodaj drugi profil')}</option>}
        {type === 'profile' ? profiles.map((item) => <option key={item.id} value={item.id}>{item.name}</option>) : (inMacro ? withoutHeld(param.options!) : param.options!).map((name) => <option key={name} value={name}>{t(name)}</option>)}
      </select><ChevronDown size={18} /></div></label>
  );
  return <label className="field"><span>{t(param.label)}</span><input className="input" maxLength={type === 'twitchChat' ? TWITCH_LIMITS.message : type === 'twitchMarker' ? TWITCH_LIMITS.marker : undefined} value={action.param ?? ''} placeholder={param.placeholder && t(param.placeholder)} onChange={(event) => onChange(event.target.value)} /></label>;
}

/** For macros and rules, which work in every profile, so each page is shown with its profile. */
export function PageField({ target, profiles, onChange }: { target: string; profiles: Profile[]; onChange: (target: string) => void }) {
  const known = target === ROOT_PAGE || PAGE_TARGETS.some(([id]) => id === target) || findPlace(profiles, target);
  return (
    <label className="field"><span>{t('Dokąd')}</span><div className="select"><select className="input" data-field="page-target" value={target} onChange={(event) => onChange(event.target.value)}>
      {!known && <option value={target}>{t('Nie ma już tej strony')}</option>}
      <optgroup label={t('W otwartym profilu')}>
        <option value={ROOT_PAGE}>{t('Główna')}</option>
        {PAGE_TARGETS.map(([id, name]) => <option key={id} value={id}>{t(name)}</option>)}
      </optgroup>
      {profiles.map((profile) => <optgroup key={profile.id} label={t('Profil: {0}', profile.name)}>
        {[ROOT_PAGE, ...profile.pages.map(({ id }) => id)].map((id) => <option key={id} value={placeTarget(profile.id, id)}>{pageRoute(profile, id)}</option>)}
      </optgroup>)}
    </select><ChevronDown size={18} /></div></label>
  );
}
