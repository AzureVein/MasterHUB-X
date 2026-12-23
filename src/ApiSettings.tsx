import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { API_PORTS, apiCommand, validPort, type ApiTarget } from './api';
import { REPOSITORY } from './pages';
import { errorText, t } from './i18n';
import { INTEGRATIONS } from './integrations';
import { getApiToken, inDesktopApp, renewApiToken, tryAction } from './lib';
import { DEFAULT_API, type Settings } from './storage';
import type { Macro, Profile } from './types';
import { Switch } from './ui';
import type { ApiState } from './useApi';

interface ApiSettingsProps {
  settings: Settings;
  onSettings: (settings: Settings) => void;
  state: ApiState;
  macros: Macro[];
  profiles: Profile[];
  notify: (message: string) => void;
}

function PortRow({ port, onChange }: { port: number; onChange: (port: number) => void }) {
  const [text, setText] = useState(String(port));
  /** After typing, because every change starts the server again. */
  const finish = () => {
    const next = Number(text);
    const valid = validPort(next) ? next : DEFAULT_API.port;
    setText(String(valid));
    if (valid !== port) onChange(valid);
  };
  return (
    <div className="row" data-field="api-port"><span>{'Port'}<small>{t('Zmień tylko wtedy, gdy ten port jest zajęty. Od {0} do {1}.', API_PORTS.min, API_PORTS.max)}</small></span>
      <input className="input port" aria-label={'Port'} inputMode="numeric" value={text} onChange={(event) => setText(event.target.value)} onBlur={finish} onKeyDown={(event) => { if (event.key === 'Enter') finish(); }} /></div>
  );
}

export function ApiSettings({ settings, onSettings, state, macros, profiles, notify }: ApiSettingsProps) {
  const { api } = settings;
  const [chosen, setChosen] = useState('');
  const targets: [string, ApiTarget['kind'], { id: string; name: string }[]][] = [[t('Makra'), 'macros', macros], [t('Profile'), 'profiles', profiles]];
  const options = targets.flatMap(([, kind, items]) => items.map(({ id }) => ({ kind, id })));
  const keyOf = ({ kind, id }: ApiTarget) => `${kind}/${id}`;
  const target = options.find((option) => keyOf(option) === chosen) ?? options[0];
  const change = (next: Settings['api']) => onSettings({ ...settings, api: next });
  const copy = async (make: (token: string) => string | null, done: string) => {
    try {
      const text = make(await getApiToken());
      if (!text) { notify(t('Nie da się utworzyć polecenia dla tego elementu.')); return; }
      await navigator.clipboard.writeText(text);
      notify(done);
    } catch (error) { notify(errorText(error)); }
  };
  const renew = () => renewApiToken().then(() => notify(t('Poprzedni token już nie działa. Skopiuj nowy do swoich programów.')), (error) => notify(errorText(error)));
  const works = state.phase === 'ok';
  return (
    <>
      <div className="group">
        <div className="row" data-field="api"><span>{t('Lokalne API')}<small className={state.problem ? 'problem' : undefined}>{state.problem ?? t(INTEGRATIONS.api.description)}</small></span>
          <em data-phase={works ? 'connected' : 'off'}>{works ? t('Działa') : state.problem ? t('Wymaga uwagi') : t('Wyłączone')}</em>
          <Switch label={t('Lokalne API')} checked={api.enabled} onChange={(enabled) => change({ ...api, enabled })} /></div>
        {api.enabled && inDesktopApp() && <>
          <div className="row" data-field="api-token"><span>{'Token'}<small>{t('Działa jak hasło: kto go ma, ten może uruchamiać makra na tym komputerze. Nowy token odłącza dotychczasowe programy.')}</small></span>
            <button className="button field-button" onClick={() => void copy((token) => token, t('Skopiowano token'))}>{t('Kopiuj token')}</button>
            <button className="button field-button" onClick={() => void renew()}>{t('Nowy token')}</button></div>
          <PortRow port={api.port} onChange={(port) => change({ ...api, port })} />
        </>}
      </div>
      {works && target && <>
        <h2>{t('Gotowe polecenie')}</h2>
        <div className="group">
          <div className="row" data-field="api-command"><span>{t('Co uruchomić')}<small>{t('Wklej polecenie do skryptu, skrótu albo terminala. Zawiera token.')}</small></span>
            <div className="select"><select className="input" aria-label={t('Co uruchomić')} value={keyOf(target)} onChange={(event) => setChosen(event.target.value)}>
              {targets.filter(([, , items]) => items.length).map(([label, kind, items]) => <optgroup key={kind} label={label}>{items.map(({ id, name }) => <option key={id} value={keyOf({ kind, id })}>{name}</option>)}</optgroup>)}
            </select><ChevronDown size={18} /></div>
            <button className="button field-button" onClick={() => void copy((token) => apiCommand(target, api.port, token), t('Skopiowano polecenie'))}>{t('Kopiuj polecenie')}</button></div>
          <div className="row"><span>{t('Opis dla programistów')}<small>{t('Wszystkie adresy i odpowiedzi API.')}</small></span>
            <button className="button field-button" onClick={() => void tryAction({ type: 'web', param: `${REPOSITORY}/blob/main/docs/api.md` })}>{t('Otwórz')}</button></div>
        </div>
      </>}
    </>
  );
}
