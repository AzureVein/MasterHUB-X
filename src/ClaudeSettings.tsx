import { useContext, useEffect, useState } from 'react';
import { Copy, ExternalLink, LogIn, LogOut, Play } from 'lucide-react';
import { errorText, t } from './i18n';
import { inDesktopApp, setClaudeHooks, setClaudeLimits, setClaudeTools, tryAction, tryClaudeQuestion } from './lib';
import { stateText } from './claude';
import type { Settings } from './storage';
import { Switch } from './ui';
import { ClaudeContext } from './useClaude';

const PAGE = 'https://claude.com/claude-code';

export function ClaudeSettings({ settings, onSettings, notify }: { settings: Settings; onSettings: (settings: Settings) => void; notify: (message: string) => void }) {
  const { account, state, setup, refresh } = useContext(ClaudeContext);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [trying, setTrying] = useState(false);
  const { claude } = settings;
  const change = (next: Partial<Settings['claude']>) => onSettings({ ...settings, claude: { ...claude, ...next } });
  // The user or another program may have changed the settings of Claude Code.
  useEffect(() => { void refresh(); void account.check(); }, [refresh, account.check]);
  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    try { await task(); } catch (error) { notify(errorText(error)); }
    await refresh();
    setBusy(false);
  };
  const off = busy || !inDesktopApp();
  const profiles = claude.profiles && setup.tools;
  const count = state.sessions.length;
  const signOut = async () => { setLeaving(false); setBusy(true); await account.signOut(); setBusy(false); };
  /** Shows on the modules what a question of Claude looks like, without Claude. */
  const attempt = async () => {
    const options = [t('Pierwsza odpowiedź'), t('Druga odpowiedź'), t('Trzecia odpowiedź')];
    setTrying(true);
    try {
      const chosen = await tryClaudeQuestion(t('Próba: wybierz dowolną odpowiedź.'), options);
      notify(chosen === null ? t('Nikt nie wybrał odpowiedzi na modułach.') : t('Działa. Wybrano: {0}.', options[chosen]));
    } catch (error) { notify(errorText(error)); }
    setTrying(false);
  };
  const copy = () => navigator.clipboard.writeText(setup.command).then(() => notify(t('Skopiowano polecenie')), (error) => notify(errorText(error)));
  return (
    <>
      {!setup.installed && <div className="group"><div className="row" data-field="claude-missing"><span>{t('Nie znaleziono Claude Code na tym komputerze.')}<small>{t('Zainstaluj go i otwórz tę stronę ponownie.')}</small></span>
        <button className="button field-button" onClick={() => { tryAction({ type: 'web', param: PAGE }).catch((error) => notify(errorText(error))); }}><ExternalLink size={18} />{t('Otwórz stronę')}</button></div></div>}
      {setup.installed && <div className="group"><div className="row" data-field="claude-account"><span>{t('Konto Claude')}<small>{leaving ? t('Wylogujesz asystenta i Claude Code w terminalu na tym komputerze. Aplikacja Claude ma osobne konto i zostanie zalogowana.') : account.signedIn === false ? t('Bez logowania asystent i Claude Code nie odpowiedzą. Zalogujesz się w osobnym oknie, a program nie widzi Twojego hasła.') : t('Korzystają z niego asystent i Claude Code na tym komputerze.')}</small></span>
        {account.signedIn && !leaving && <><em data-phase="connected">{t('Zalogowane')}</em>
          <button className="button field-button" data-field="claude-sign-out" disabled={off} onClick={() => setLeaving(true)}><LogOut size={18} />{t('Wyloguj się')}</button></>}
        {account.signedIn && leaving && <><button className="button field-button" data-field="claude-stay" onClick={() => setLeaving(false)}>{t('Anuluj')}</button>
          <button className="button field-button danger" data-field="claude-leave" disabled={off} onClick={() => void signOut()}><LogOut size={18} />{t('Wyloguj')}</button></>}
        {account.signedIn === false && <button className="button field-button" data-field="claude-sign-in" disabled={off || account.signing} onClick={() => void account.signIn()}><LogIn size={18} />{account.signing ? t('Czekam na logowanie') : t('Zaloguj się')}</button>}</div></div>}
      <div className="group">
        <div className="row" data-field="claude-state"><span>{t('Stan sesji Claude Code')}<small>{t('Na ekranach widać, która sesja pracuje, pyta albo skończyła. Działa z sesjami w terminalu, w edytorze i w aplikacji Claude na tym komputerze.')}</small></span>
          {setup.on && <em data-phase="connected">{count ? t('Sesje: {0}', count) : t('Włączone')}</em>}
          <Switch label={t('Stan sesji Claude Code')} checked={setup.on} disabled={off} onChange={(on) => void run(() => setClaudeHooks(on, false))} /></div>
        <div className="row" data-field="claude-answers"><span>{t('Odpowiadanie z modułów')}<small>{t('Pytania z gotowymi odpowiedziami oraz zgody na czytanie plików i wyszukiwanie. Resztę zatwierdzasz w oknie Claude. W trybie automatycznym Claude nie prosi o zgody, więc zostają same pytania.')}</small></span>
          <Switch label={t('Odpowiadanie z modułów')} checked={setup.on && setup.answers} disabled={off || !setup.on} onChange={(answers) => void run(() => setClaudeHooks(true, answers))} /></div>
        {setup.on && setup.answers && <div className="row" data-field="claude-try"><span>{t('Sprawdź odpowiadanie')}<small>{t('Na Dialu i na przyciskach „Odpowiedz Claude” pokaże się próbne pytanie z trzema odpowiedziami. Do Claude nic nie trafia.')}</small></span>
          <button className="button field-button" disabled={off || trying} onClick={() => void attempt()}><Play size={18} />{trying ? t('Czekam na wybór') : t('Pokaż pytanie')}</button></div>}
        <div className="row" data-field="claude-commands"><span>{t('Zgoda na polecenia z Diala')}<small>{t('Dial pokazuje całe polecenie strona po stronie, a „Zezwól” działa dopiero po ostatniej. Długie i nietypowe polecenia oraz zmiany w plikach zostają w oknie Claude.')}</small></span>
          <Switch label={t('Zgoda na polecenia z Diala')} checked={setup.on && setup.answers && claude.commands} disabled={off || !setup.on || !setup.answers} onChange={(commands) => change({ commands })} /></div>
        <div className="row" data-field="claude-limits"><span>{t('Limit subskrypcji')}<small>{setup.otherLine ? t('Claude Code ma już Twoją linię stanu, a tylko przez nią podaje limity, więc program jej nie zmienia.') : t('Claude Code podaje limity w swojej linii stanu w terminalu, więc program ją tam włączy. Zobaczysz w niej te same liczby. Nowe wartości przychodzą podczas pracy w terminalu.')}</small></span>
          <Switch label={t('Limit subskrypcji')} checked={setup.limits} disabled={off || (setup.otherLine && !setup.limits)} onChange={(on) => void run(() => setClaudeLimits(on))} /></div>
        {setup.elsewhere && <div className="row" data-field="claude-elsewhere"><span>{t('Claude Code uruchamia program z innego miejsca.')}<small className="problem">{t('Tak dzieje się po przeniesieniu programu. Popraw wpis, żeby stan sesji znów działał.')}</small></span>
          <button className="button field-button" disabled={off} onClick={() => void run(async () => { if (setup.on) await setClaudeHooks(true, setup.answers); if (setup.limits) await setClaudeLimits(true); })}>{t('Popraw')}</button></div>}
      </div>
      <p className="hint">{t('Włączenie dopisuje kilka linii do ustawień Claude Code, a wyłączenie je usuwa. Reszta zostaje bez zmian, a poprzednia wersja pliku jest obok, w settings.json.masterhub-x-backup. Na odpowiedź masz minutę, a przy kilku pytaniach naraz pół, potem pytanie wraca do okna Claude i dopiero tam się pokazuje.')}</p>
      {setup.on && <>
        <div className="functions-head"><h2>{t('Sesje teraz')}</h2><small>{t('Numer to miejsce, które wybierasz dla przycisku.')}</small></div>
        <div className="group" data-field="claude-sessions">
          {state.sessions.map(({ id, slot, project, state: now }) => <div key={id} className="row"><span>{slot + 1}. {project}</span><em data-session={now}>{stateText(now)}</em></div>)}
          {!count && <div className="row"><span>{t('Nie ma teraz żadnej otwartej sesji.')}<small>{t('Widać sesje uruchomione na tym komputerze. Starsza rozmowa w aplikacji Claude pojawi się, gdy coś w niej napiszesz. Sesji w chmurze i w WSL nie widać.')}</small></span></div>}
        </div>
      </>}
      <div className="group">
        <div className="row" data-field="claude-profiles"><span>{t('Układanie profili')}<small>{t('Napisz w Claude Code, czego potrzebujesz, a doda albo zmieni profil. Widzi nazwy profili, makr i programów, ale nie treść wpisywanych tekstów. Każdą zmianę możesz cofnąć.')}</small></span>
          <Switch label={t('Układanie profili')} checked={profiles} disabled={off || (!setup.installed && !profiles)} onChange={(on) => void run(async () => { await setClaudeTools(on); change({ profiles: on }); })} /></div>
        {profiles && <div className="row" data-field="claude-command"><span>{t('Dodano narzędzia do Claude Code')}<small>{t('Zobaczy je każda nowa rozmowa. Tym poleceniem dodasz je też ręcznie.')}</small></span>
          <button className="button field-button" onClick={() => void copy()}><Copy size={18} />{t('Kopiuj polecenie')}</button></div>}
        <div className="row" data-field="claude-assistant"><span>{t('Asystent w oknie')}<small>{t('Rozmowa obok podglądu modułów, pod przyciskiem u góry. Korzysta z Twojego konta Claude i jego limitów. Do Claude trafia to, co napiszesz, oraz opis modułów i profili.')}</small></span>
          <Switch label={t('Asystent w oknie')} checked={claude.assistant} disabled={off || (!setup.installed && !claude.assistant)} onChange={(assistant) => change({ assistant })} /></div>
      </div>
    </>
  );
}
