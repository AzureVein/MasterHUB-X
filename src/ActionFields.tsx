import { useEffect, useState } from 'react';
import { ChevronDown, FolderOpen, Keyboard } from 'lucide-react';
import { HTTP_METHODS, readRequest, requestText, type HttpRequest } from './http';
import { errorText, t } from './i18n';
import { PAGE_TARGETS, ROOT_PAGE } from './keyPages';
import { checkAction, checkSteps, inDesktopApp, listAudioPrograms, pickPath } from './lib';
import { ACTIONS, programName, turnShortcuts } from './model';
import { ObsFields } from './ObsFields';
import { shortcutText } from './shortcut';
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

function PathField({ action, onChange, notify }: { action: Action; onChange: (text: string) => void; notify: (message: string) => void }) {
  const { label, placeholder } = ACTIONS[action.type].param!;
  const browse = async () => {
    try {
      const path = await pickPath(action.type);
      if (path) onChange(path);
    } catch (error) { notify(errorText(error)); }
  };
  return (
    <div className="field"><span>{t(label)}</span><div className="field-row">
      <input className="input" aria-label={t(label)} value={action.param ?? ''} placeholder={placeholder && t(placeholder)} onChange={(event) => onChange(event.target.value)} />
      {inDesktopApp() && <button className="button field-button" onClick={() => void browse()}><FolderOpen size={18} />{t('Wybierz')}</button>}
    </div>{action.type === 'sound' && <p className="hint field-hint">{t('Kolejne naciśnięcie zatrzymuje dźwięk.')}</p>}</div>
  );
}

/** File name of a program chosen in the system dialog. A shortcut has another name than the program that it starts. */
export async function pickProgram(notify: (message: string) => void): Promise<string | null> {
  try {
    const name = (await pickPath('appVolume'))?.split('\\').pop()!.toLowerCase();
    if (!name) return null;
    if (name.endsWith('.exe')) return name;
    notify(t('Wybierz plik programu z końcówką .exe.'));
  } catch (error) { notify(errorText(error)); }
  return null;
}

/** Programs that play sound now, the chosen one even when it is closed, or any file. */
function ProgramField({ action, inMacro, onChange, notify }: { action: Action; inMacro?: boolean; onChange: (text: string) => void; notify: (message: string) => void }) {
  const [running, setRunning] = useState<string[]>([]);
  const refresh = () => { if (inDesktopApp()) listAudioPrograms().then(setRunning, (error) => notify(errorText(error))); };
  useEffect(refresh, []);
  const chosen = action.param ?? '';
  const options = [...new Set([...running, ...(chosen ? [chosen] : [])])];
  const browse = async () => {
    const program = await pickProgram(notify);
    if (program) onChange(program);
  };
  return (
    <div className="field"><span>Program</span><div className="field-row">
      <div className="select"><select className="input" aria-label="Program" value={chosen} onFocus={refresh} onChange={(event) => onChange(event.target.value)}>
        <option value="">{t('Wybierz program')}</option>
        {options.map((file) => <option key={file} value={file}>{programName(file)}</option>)}
      </select><ChevronDown size={18} /></div>
      {inDesktopApp() && <button className="button field-button" onClick={() => void browse()} title={t('Wybierz plik programu')} aria-label={t('Wybierz plik programu')}><FolderOpen size={18} /></button>}
    </div>
    <p className="hint field-hint">{inMacro ? t('Na liście są programy, które mają teraz dźwięk. Poziom zamkniętego programu ustawi się, gdy zacznie on grać.') : t('Na liście są programy, które mają teraz dźwięk. Przypisanie zostaje na stałe, także gdy program jest zamknięty.')}</p></div>
  );
}

function ShortcutField({ value, label = ACTIONS.keys.param!.label, onChange }: { value: string; label?: string; onChange: (text: string) => void }) {
  const { placeholder } = ACTIONS.keys.param!;
  const [recording, setRecording] = useState(false);
  return (
    <div className="field"><span>{t(label)}</span><div className="field-row">
      <input className="input" aria-label={t(label)} value={value} placeholder={placeholder && t(placeholder)} onChange={(event) => onChange(event.target.value)} />
      <button className="button field-button" aria-pressed={recording} onClick={() => setRecording(!recording)} onBlur={() => setRecording(false)}
        onKeyDown={(event) => {
          if (!recording) return;
          event.preventDefault();
          event.nativeEvent.stopImmediatePropagation();
          const text = shortcutText(event);
          if (text) { onChange(text); setRecording(false); }
        }}><Keyboard size={18} />{recording ? t('Naciśnij skrót') : t('Nagraj')}</button>
    </div></div>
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

function HttpFields({ param, onChange }: { param?: string; onChange: (text: string) => void }) {
  const request = readRequest(param);
  const change = (part: Partial<HttpRequest>) => onChange(requestText({ ...request, ...part }));
  return (
    <>
      <label className="field"><span>{t('Metoda')}</span><div className="select"><select className="input" value={request.method} onChange={(event) => change({ method: event.target.value })}>
        {HTTP_METHODS.map((method) => <option key={method}>{method}</option>)}
      </select><ChevronDown size={18} /></div></label>
      <label className="field"><span>{t('Adres')}</span><input className="input" spellCheck={false} value={request.address} placeholder={t('np. http://192.168.1.10/webhook')} onChange={(event) => change({ address: event.target.value })} /></label>
      {request.method !== 'GET' && <label className="field"><span>{t('Treść (niewymagana)')}</span>
        <textarea className="input" rows={4} spellCheck={false} value={request.body} placeholder={'{ "text": "MasterHUB X" }'} onChange={(event) => change({ body: event.target.value })} /></label>}
      <p className="hint field-hint">{t('Adres i treść trafiają do pliku z profilami, więc nie udostępniaj go, jeśli zawierają hasła lub klucze.')}</p>
    </>
  );
}

interface ParamFieldProps {
  action: Action;
  /** Profiles that can be chosen. */
  profiles: Profile[];
  inMacro?: boolean;
  onChange: (text: string) => void;
  notify: (message: string) => void;
}

/** The setting of an action, the same in the Studio and in a macro. */
export function ParamField({ action, profiles, inMacro, onChange, notify }: ParamFieldProps) {
  const { type } = action;
  const { param } = ACTIONS[type];
  if (!param) return null;
  if (type === 'appVolume') return <ProgramField action={action} inMacro={inMacro} onChange={onChange} notify={notify} />;
  if (type === 'keys') return <ShortcutField value={action.param ?? ''} onChange={onChange} />;
  if (type === 'http') return <HttpFields param={action.param} onChange={onChange} />;
  if (type === 'turnKeys') return <TurnShortcutFields action={action} onChange={onChange} />;
  if (type === 'app' || type === 'folder' || type === 'script' || type === 'sound') return <PathField action={action} onChange={onChange} notify={notify} />;
  if (type === 'scene' || type === 'sourceVisibility' || type === 'obsMute' || type === 'obsVolume') return <ObsFields action={action} onChange={onChange} />;
  if (type === 'profile' || param.options) return (
    <label className="field"><span>{t(param.label)}</span>
      <div className="select"><select className="input" value={action.param ?? ''} onChange={(event) => onChange(event.target.value)}>
        {type === 'profile' && <option value="">{profiles.length ? t('Wybierz profil') : t('Najpierw dodaj drugi profil')}</option>}
        {type === 'profile' ? profiles.map((item) => <option key={item.id} value={item.id}>{item.name}</option>) : param.options!.map((name) => <option key={name} value={name}>{t(name)}</option>)}
      </select><ChevronDown size={18} /></div></label>
  );
  return <label className="field"><span>{t(param.label)}</span><input className="input" value={action.param ?? ''} placeholder={param.placeholder && t(param.placeholder)} onChange={(event) => onChange(event.target.value)} /></label>;
}

/** Pages of one profile do not exist in another one, so only the targets that every profile has. */
export function PageField({ target, onChange }: { target: string; onChange: (target: string) => void }) {
  return (
    <label className="field"><span>{t('Dokąd')}</span><div className="select"><select className="input" value={target} onChange={(event) => onChange(event.target.value)}>
      <option value={ROOT_PAGE}>{t('Główna')}</option>
      {PAGE_TARGETS.map(([id, name]) => <option key={id} value={id}>{t(name)}</option>)}
    </select><ChevronDown size={18} /></div></label>
  );
}
