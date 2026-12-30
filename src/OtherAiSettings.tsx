import { useContext, useEffect, useState } from 'react';
import { AppWindow, ExternalLink, LogIn, LogOut } from 'lucide-react';
import { AiSessions, AssistantRow } from './AiSettings';
import { PROGRAM_NAMES, PROGRAM_PAGES, PROVIDER_NAMES, talks, type OtherSetup } from './assistants';
import { errorText, locale, t } from './i18n';
import { inDesktopApp, openAiApplication, setOtherHooks, tryAction } from './lib';
import type { Settings } from './storage';
import { Switch } from './ui';
import { ClaudeContext } from './useClaude';

const ABOUT: Record<OtherSetup['provider'], string> = {
  codex: 'Po włączeniu zatwierdź nowe wpisy w Codex: w aplikacji w Settings, Hooks, a w terminalu poleceniem /hooks. Bez tego Codex ich nie uruchamia.',
  gemini: 'Widać, że sesja pracuje albo skończyła. O pytaniach i zgodach Antigravity nie mówi, więc tego moduły nie pokażą.',
};

interface OtherAiSettingsProps { provider: OtherSetup['provider']; settings: Settings; onSettings: (settings: Settings) => void; notify: (message: string) => void }

/** ChatGPT and Gemini work through the programs of their providers, with the account of the user. */
export function OtherAiSettings({ provider, settings, onSettings, notify }: OtherAiSettingsProps) {
  const { others, state } = useContext(ClaudeContext);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // The user may have installed the program or signed in meanwhile.
  useEffect(() => {
    void others.refresh();
    const look = () => void others.refresh();
    window.addEventListener('focus', look);
    return () => window.removeEventListener('focus', look);
  }, [others.refresh]);
  const setup = others.setups.find((one) => one.provider === provider);
  if (!setup) return <p className="hint">{t('Sprawdzam')}…</p>;
  const { installed, onlyApplication, on, answers, elsewhere, signedIn } = setup;
  const [name, program] = [PROVIDER_NAMES[provider], PROGRAM_NAMES[provider]];
  const off = busy || !inDesktopApp();
  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    try { await task(); } catch (error) { notify(errorText(error)); }
    setBusy(false);
  };
  const hooks = (next: boolean, answering: boolean) => run(async () => { try { await setOtherHooks(provider, next, answering); } finally { await others.refresh(); } });
  const openPage = () => void tryAction({ type: 'web', param: PROGRAM_PAGES[provider] }).catch((error) => notify(errorText(error)));
  const signOut = () => { setLeaving(false); void run(() => others.signIn(provider, true)); };
  const { claude } = settings;
  const heard = state.heard[provider];
  return (
    <>
      <div className="group" data-provider={provider}>
        {!installed && <div className="row" data-field={`${provider}-missing`}><span>{t('Nie znaleziono programu {0} na tym komputerze.', program)}<small>{t('Zainstaluj go i otwórz tę stronę ponownie.')}</small></span>
          <button className="button field-button" onClick={openPage}><ExternalLink size={18} />{t('Otwórz stronę')}</button></div>}
        {installed && onlyApplication && <div className="row" data-field={`${provider}-account`}><span>{t('Konto {0}', name)}<small>{t('Aplikacja {0} nie podaje, czy jest zalogowana. Wersja dla terminala pokaże tu stan konta, pozwoli zalogować się stąd i włączy asystenta. Konto mają wspólne.', program)}</small></span>
          <button className="button field-button" data-field={`${provider}-open`} disabled={off} onClick={() => void run(() => openAiApplication(provider))}><AppWindow size={18} />{t('Otwórz {0}', program)}</button>
          <button className="button field-button" data-field={`${provider}-command`} onClick={openPage}><ExternalLink size={18} />{t('Pobierz')}</button></div>}
        {talks(setup) && <div className="row" data-field={`${provider}-account`}><span>{t('Konto {0}', name)}<small>{leaving ? t('Wylogujesz asystenta oraz {0} w aplikacji i w terminalu na tym komputerze.', program)
          : signedIn === false ? t('Zalogujesz się w osobnym oknie, a program nie widzi Twojego hasła.') : t('Korzystają z niego asystent i {0} na tym komputerze.', program)}</small></span>
          {signedIn && !leaving && <><em data-phase="connected">{t('Zalogowane')}</em>
            <button className="button field-button" data-field={`${provider}-sign-out`} disabled={off} onClick={() => setLeaving(true)}><LogOut size={18} />{t('Wyloguj się')}</button></>}
          {signedIn && leaving && <><button className="button field-button" data-field={`${provider}-stay`} onClick={() => setLeaving(false)}>{t('Anuluj')}</button>
            <button className="button field-button danger" data-field={`${provider}-leave`} disabled={off} onClick={signOut}><LogOut size={18} />{t('Wyloguj')}</button></>}
          {!signedIn && <button className="button field-button" data-field={`${provider}-sign-in`} disabled={off || others.signing !== null} onClick={() => void others.signIn(provider, false)}><LogIn size={18} />{others.signing === provider ? t('Czekam na logowanie') : t('Zaloguj się')}</button>}</div>}
      </div>
      {(installed || on) && <div className="group">
        <div className="row" data-field={`${provider}-state`}><span>{t('Stan sesji {0}', program)}<small>{t(ABOUT[provider])}</small></span>
          <Switch label={t('Stan sesji {0}', program)} checked={on} disabled={off} onChange={(next) => void hooks(next, false)} /></div>
        {on && !elsewhere && <div className="row" data-field={`${provider}-heard`}><span>{t('Połączenie z {0}', program)}<small>{heard ? t('Ostatni sygnał o {0}.', new Date(heard).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }))
          : t('Napisz coś w {0}. Jeśli nic się tu nie zmieni, ta wersja nie przekazuje stanu sesji.', program)}</small></span>
          <em data-phase={heard ? 'connected' : undefined}>{heard ? t('Połączono') : t('Czeka na sygnał')}</em></div>}
        {provider === 'codex' && <div className="row" data-field="codex-answers"><span>{t('Zgody z modułów')}<small>{t('Zgody na wyszukiwanie i czytanie plików pokażą się na modułach. Reszta zostaje w oknie {0}.', program)}</small></span>
          <Switch label={t('Zgody z modułów')} checked={on && answers} disabled={off || !on} onChange={(next) => void hooks(true, next)} /></div>}
        {provider === 'codex' && <div className="row" data-field="codex-commands"><span>{t('Zgoda na polecenia z Diala')}<small>{t('Dial pokazuje całe polecenie strona po stronie, a „Zezwól” działa dopiero po ostatniej. To samo ustawienie obowiązuje dla Claude.')}</small></span>
          <Switch label={t('Zgoda na polecenia z Diala')} checked={on && answers && claude.commands} disabled={off || !on || !answers} onChange={(commands) => onSettings({ ...settings, claude: { ...claude, commands } })} /></div>}
        {on && elsewhere && <div className="row"><span>{t('{0} uruchamia program z innego miejsca.', program)}<small className="problem">{t('Tak dzieje się po przeniesieniu programu. Popraw wpis, żeby stan sesji znów działał.')}</small></span>
          <button className="button field-button" disabled={off} onClick={() => void hooks(true, answers)}>{t('Popraw')}</button></div>}
      </div>}
      {on && <AiSessions provider={provider} />}
      {installed && <div className="group">
        <AssistantRow provider={provider} ready={talks(setup)} settings={settings} onSettings={onSettings} />
      </div>}
    </>
  );
}
