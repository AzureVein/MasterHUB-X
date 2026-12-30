import { useContext, useEffect, useState } from 'react';
import { ArrowLeft, ChevronRight, LayoutGrid, List } from 'lucide-react';
import { ApiSettings } from './ApiSettings';
import { ClaudeSettings } from './ClaudeSettings';
import { OtherAiSettings } from './OtherAiSettings';
import { useWhatsAppInstalled, WhatsAppSettings } from './WhatsAppSettings';
import { homePhaseText, type HomePhase } from './home';
import { HomeSettings } from './HomeSettings';
import { errorText, t } from './i18n';
import { IntegrationIcon } from './icons';
import { IntegrationFunctions } from './IntegrationFunctions';
import { INTEGRATIONS, INTEGRATION_IDS, orderByUse, type IntegrationId, type IntegrationState } from './integrations';
import { hasObsPassword, inDesktopApp, setObsPassword } from './lib';
import { phaseText, type ObsPhase } from './obs';
import { spotifyPhaseText, type Playlist, type SpotifyPhase } from './spotify';
import { SpotifySettings } from './SpotifySettings';
import { StreamlabsSettings, TwitchSettings } from './StreamingSettings';
import { streamlabsPhaseText, type StreamlabsPhase } from './streamlabs';
import { twitchPhaseText } from './twitch';
import { StreamlabsContext, TwitchContext } from './useStreaming';
import { DEFAULT_OBS, type Settings } from './storage';
import type { ActionType, Macro, Profile } from './types';
import type { ApiState } from './useApi';
import { ClaudeContext } from './useClaude';
import { HomeContext } from './useHome';
import { ObsContext } from './useObs';
import { SpotifyContext } from './useSpotify';
import { Switch } from './ui';

/** The password goes straight to Windows and never comes back, so the field is always empty at first. */
function PasswordRow({ wanted, notify }: { wanted: boolean; notify: (message: string) => void }) {
  const [stored, setStored] = useState(false);
  const [text, setText] = useState('');
  const refresh = () => hasObsPassword().then(setStored, (error) => notify(errorText(error)));
  useEffect(() => { void refresh(); }, []);
  const save = async (password: string | null) => {
    try {
      await setObsPassword(password);
      setText('');
      notify(password === null ? t('Usunięto hasło do OBS') : t('Zapisano hasło do OBS'));
    } catch (error) { notify(errorText(error)); }
    await refresh();
  };
  return (
    <form className="row" data-field="obs-password" onSubmit={(event) => { event.preventDefault(); if (text) void save(text); }}>
      <span>{t('Hasło serwera')}<small className={wanted ? 'problem' : undefined}>{wanted ? (stored ? t('OBS odrzucił zapisane hasło. Wklej aktualne.') : t('OBS wymaga hasła. Wklej je tutaj.'))
        : stored ? t('Zapisane w Windows. Nie trafia do profili ani do eksportu.') : t('Potrzebne, gdy w OBS jest włączone uwierzytelnianie.')}</small></span>
      <input className="input" type="password" autoComplete="off" aria-label={t('Hasło serwera')} placeholder={stored ? '••••••••' : ''} value={text} onChange={(event) => setText(event.target.value)} />
      <button className="button field-button" disabled={!text}>{t('Zapisz')}</button>
      {stored && <button className="button field-button" type="button" onClick={() => void save(null)}>{t('Usuń')}</button>}
    </form>
  );
}

function AddressRow({ obs, onChange }: { obs: Settings['obs']; onChange: (obs: Settings['obs']) => void }) {
  const [host, setHost] = useState(obs.host);
  const [port, setPort] = useState(String(obs.port));
  /** After typing, because every change connects again. */
  const finish = () => {
    const number = Number(port);
    const next = { ...obs, host: host.trim() || DEFAULT_OBS.host, port: Number.isInteger(number) && number > 0 && number < 65536 ? number : DEFAULT_OBS.port };
    setHost(next.host);
    setPort(String(next.port));
    if (next.host !== obs.host || next.port !== obs.port) onChange(next);
  };
  const onKeyDown = (event: { key: string }) => { if (event.key === 'Enter') finish(); };
  return (
    <div className="row" data-field="obs-address"><span>{t('Adres i port')}<small>{t('Zmień tylko wtedy, gdy OBS działa na innym komputerze albo ma inny port.')}</small></span>
      <input className="input" aria-label={t('Adres')} spellCheck={false} value={host} onChange={(event) => setHost(event.target.value)} onBlur={finish} onKeyDown={onKeyDown} />
      <input className="input port" aria-label={'Port'} inputMode="numeric" value={port} onChange={(event) => setPort(event.target.value)} onBlur={finish} onKeyDown={onKeyDown} /></div>
  );
}

interface SettingsProps {
  settings: Settings;
  onSettings: (settings: Settings) => void;
  notify: (message: string) => void;
}
interface IntegrationsPageProps extends SettingsProps {
  /** The integration that the search has led to. */
  start?: IntegrationId;
  /** Shows a function of an integration in the Studio. */
  onFunction: (type: ActionType) => void;
  onMusicSet: () => void;
  onClaudeSet: () => void;
  onObsSet: () => void;
  onPlaylists: (lists: Playlist[]) => void;
  api: ApiState;
  macros: Macro[];
  profiles: Profile[];
}

const OBS_STATES: Record<ObsPhase, IntegrationState> = { off: 'off', waiting: 'waiting', connected: 'ok', needsPassword: 'problem', wrongPassword: 'problem', unsupported: 'problem' };
const HOME_STATES: Record<HomePhase, IntegrationState> = { off: 'off', waiting: 'waiting', connected: 'ok', needsToken: 'problem', wrongToken: 'problem', unsupported: 'problem', certificate: 'problem' };
const SPOTIFY_STATES: Record<SpotifyPhase, IntegrationState> = { off: 'off', connected: 'ok', refused: 'problem' };
const STREAMLABS_STATES: Record<StreamlabsPhase, IntegrationState> = { off: 'off', waiting: 'waiting', connected: 'ok', needsToken: 'problem', wrongToken: 'problem' };

const VIEWS = [['tiles', LayoutGrid, 'Kafelki'], ['list', List, 'Lista']] as const;

export function IntegrationsPage({ start, onFunction, onMusicSet, onClaudeSet, onObsSet, onPlaylists, settings, onSettings, notify, api, macros, profiles }: IntegrationsPageProps) {
  const [opened, setOpened] = useState<IntegrationId | null>(start ?? null);
  const { phase } = useContext(ObsContext);
  const home = useContext(HomeContext).phase;
  const spotify = useContext(SpotifyContext).phase;
  const twitch = useContext(TwitchContext).phase;
  const streamlabs = useContext(StreamlabsContext).phase;
  const { setup: claude, others, state: { heard } } = useContext(ClaudeContext);
  const otherAi = (provider: 'codex' | 'gemini'): [IntegrationState, string] => {
    const found = others.setups.find((one) => one.provider === provider);
    if (!found) return ['off', t('Sprawdzam')];
    if (found.on && found.elsewhere) return ['problem', t('Wymaga uwagi')];
    if ((found.on && heard[provider]) || (settings.claude.assistant && settings.claude.provider === provider)) return ['ok', t('Włączone')];
    if (found.on) return ['waiting', t('Czeka na sygnał')];
    return ['off', found.installed ? t('Wyłączone') : t('Brak aplikacji')];
  };
  const whatsapp = useWhatsAppInstalled(notify);
  const { integrationsView: view } = settings;
  const states: Record<IntegrationId, [IntegrationState, string]> = {
    obs: [OBS_STATES[phase], phaseText(phase)],
    home: [HOME_STATES[home], homePhaseText(home)],
    spotify: [SPOTIFY_STATES[spotify], spotifyPhaseText(spotify)],
    twitch: [SPOTIFY_STATES[twitch], twitchPhaseText(twitch)],
    streamlabs: [STREAMLABS_STATES[streamlabs], streamlabsPhaseText(streamlabs)],
    claude: claude.on && claude.elsewhere ? ['problem', t('Wymaga uwagi')] : claude.on || (claude.tools && settings.claude.profiles) || (settings.claude.assistant && settings.claude.provider === 'claude') ? ['ok', t('Włączone')] : ['off', t('Wyłączone')],
    codex: otherAi('codex'),
    gemini: otherAi('gemini'),
    whatsapp: whatsapp ? ['ok', t('Znaleziono')] : ['off', whatsapp === false ? t('Brak aplikacji') : t('Sprawdzam')],
    api: [api.phase, api.phase === 'ok' ? t('Działa') : api.phase === 'problem' ? t('Wymaga uwagi') : t('Wyłączone')],
  };
  if (opened) return (
    <div className="with-strip">
    <div className="strip"><button className="button quiet small back" onClick={() => setOpened(null)}><ArrowLeft size={18} />{t('Integracje')}</button></div>
    <section className="page"><div className="page-content">
      <header className="page-head"><i className="plate big"><IntegrationIcon id={opened} size={28} /></i><div><h1>{t(INTEGRATIONS[opened].name)}</h1><small>{t(INTEGRATIONS[opened].description)}</small></div></header>
      {opened === 'obs' ? <ObsSettings settings={settings} onSettings={onSettings} notify={notify} />
        : opened === 'home' ? <HomeSettings settings={settings} onSettings={onSettings} notify={notify} />
        : opened === 'spotify' ? <SpotifySettings settings={settings} onSettings={onSettings} notify={notify} />
        : opened === 'twitch' ? <TwitchSettings settings={settings} onSettings={onSettings} notify={notify} />
        : opened === 'streamlabs' ? <StreamlabsSettings settings={settings} onSettings={onSettings} notify={notify} />
        : opened === 'claude' ? <ClaudeSettings settings={settings} onSettings={onSettings} notify={notify} />
        : opened === 'codex' || opened === 'gemini' ? <OtherAiSettings key={opened} provider={opened} settings={settings} onSettings={onSettings} notify={notify} />
        : opened === 'whatsapp' ? <WhatsAppSettings notify={notify} />
        : <ApiSettings settings={settings} onSettings={onSettings} state={api} macros={macros} profiles={profiles} notify={notify} />}
      <IntegrationFunctions id={opened} onOpen={onFunction} onMusicSet={onMusicSet} onClaudeSet={onClaudeSet} onObsSet={onObsSet} onPlaylists={onPlaylists} notify={notify} />
    </div></section></div>
  );
  return (
    <div className="with-strip">
      <div className="strip"><span className="hint">{t('Programy i usługi, którymi sterujesz z modułów.')}</span><span className="spacer" />
        <div className="segmented" role="group" aria-label={t('Widok')}>{VIEWS.map(([id, Icon, name]) => <button key={id} title={t(name)} aria-label={t(name)} aria-pressed={view === id} onClick={() => onSettings({ ...settings, integrationsView: id })}><Icon size={18} /></button>)}</div></div>
    <section className="page"><div className="page-content wide">
      <div className={`integrations ${view}`}>
        {orderByUse(INTEGRATION_IDS.map((id) => ({ id, name: t(INTEGRATIONS[id].name) })), []).map((id) => {
          const [state, text] = states[id];
          return (
            <button key={id} data-integration={id} onClick={() => setOpened(id)}>
              <i className="plate"><IntegrationIcon id={id} size={22} /></i>
              <span>{t(INTEGRATIONS[id].name)}{view === 'list' && <small>{t(INTEGRATIONS[id].description)}</small>}</span>
              <em data-state={state}>{text}</em>
              {view === 'list' && <ChevronRight size={18} />}
            </button>
          );
        })}
      </div>
    </div></section></div>
  );
}

function ObsSettings({ settings, onSettings, notify }: SettingsProps) {
  const state = useContext(ObsContext);
  const { obs } = settings;
  const change = (next: Settings['obs']) => onSettings({ ...settings, obs: next });
  const { phase } = state;
  const refused = phase === 'needsPassword' || phase === 'wrongPassword';
  const detail = phase === 'connected' ? t('Sceny: {0}, źródła dźwięku: {1}', state.scenes.filter(({ group }) => !group).length, state.inputs.length)
    : phase === 'waiting' ? t('Połączy się sam, gdy uruchomisz OBS z włączonym serwerem WebSocket.')
      : phase === 'unsupported' ? t('Zaktualizuj OBS do wersji 28 lub nowszej.')
        : undefined;
  return (
    <>
      <div className="group">
        <div className="row" data-field="obs"><span>{t('Połączenie z OBS')}{detail && <small>{detail}</small>}</span>
          <em data-phase={phase}>{phaseText(phase)}</em>
          <Switch label={t('Połączenie z OBS')} checked={obs.enabled} onChange={(enabled) => change({ ...obs, enabled })} /></div>
        {obs.enabled && inDesktopApp() && <>
          <PasswordRow wanted={refused} notify={notify} />
          <AddressRow obs={obs} onChange={change} />
        </>}
      </div>
      {obs.enabled && phase !== 'connected' && <>
        <h2>{t('Jak włączyć serwer w OBS')}</h2>
        <ol className="group obs-steps">
          <li>{t('W OBS otwórz Narzędzia, a potem Ustawienia serwera WebSocket.')}</li>
          <li>{t('Zaznacz „Włącz serwer WebSocket” i kliknij Zastosuj.')}</li>
          <li>{t('Kliknij „Pokaż informacje połączenia”, skopiuj hasło serwera i wklej je powyżej.')}</li>
        </ol>
      </>}
    </>
  );
}
