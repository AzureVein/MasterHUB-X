import { useContext, useEffect, useState } from 'react';
import { Copy, ExternalLink, LogIn } from 'lucide-react';
import { errorText, t } from './i18n';
import { inDesktopApp, setClaudeHooks, setClaudeLimits, setClaudeTools, tryAction } from './lib';
import type { Settings } from './storage';
import { Switch } from './ui';
import { ClaudeContext } from './useClaude';

const PAGE = 'https://claude.com/claude-code';

export function ClaudeSettings({ settings, onSettings, notify }: { settings: Settings; onSettings: (settings: Settings) => void; notify: (message: string) => void }) {
  const { account, state, setup, refresh } = useContext(ClaudeContext);
  const [busy, setBusy] = useState(false);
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
  const copy = () => navigator.clipboard.writeText(setup.command).then(() => notify(t('Skopiowano polecenie')), (error) => notify(errorText(error)));
  return (
    <>
      {!setup.installed && <div className="group"><div className="row" data-field="claude-missing"><span>{t('Nie znaleziono Claude Code na tym komputerze.')}<small>{t('Zainstaluj go i otwórz tę stronę ponownie.')}</small></span>
        <button className="button field-button" onClick={() => { tryAction({ type: 'web', param: PAGE }).catch((error) => notify(errorText(error))); }}><ExternalLink size={18} />{t('Otwórz stronę')}</button></div></div>}
      {setup.installed && <div className="group"><div className="row" data-field="claude-account"><span>{t('Konto Claude')}<small>{account.signedIn === false ? t('Bez logowania asystent i Claude Code nie odpowiedzą. Zalogujesz się w osobnym oknie, a program nie widzi Twojego hasła.') : t('Korzystają z niego asystent i Claude Code na tym komputerze.')}</small></span>
        {account.signedIn && <em data-phase="connected">{t('Zalogowane')}</em>}
        {account.signedIn === false && <button className="button field-button" data-field="claude-sign-in" disabled={off || account.signing} onClick={() => void account.signIn()}><LogIn size={18} />{account.signing ? t('Czekam na logowanie') : t('Zaloguj się')}</button>}</div></div>}
      <div className="group">
        <div className="row" data-field="claude-state"><span>{t('Stan sesji Claude Code')}<small>{t('Na ekranach widać, która sesja pracuje, pyta albo skończyła. Działa z sesjami w terminalu, w edytorze i w aplikacji Claude na tym komputerze.')}</small></span>
          {setup.on && <em data-phase="connected">{count ? t('Sesje: {0}', count) : t('Włączone')}</em>}
          <Switch label={t('Stan sesji Claude Code')} checked={setup.on} disabled={off} onChange={(on) => void run(() => setClaudeHooks(on, false))} /></div>
        <div className="row" data-field="claude-answers"><span>{t('Odpowiadanie z modułów')}<small>{t('Pytania z gotowymi odpowiedziami oraz zgody na czytanie plików i wyszukiwanie. Resztę zatwierdzasz w oknie Claude.')}</small></span>
          <Switch label={t('Odpowiadanie z modułów')} checked={setup.on && setup.answers} disabled={off || !setup.on} onChange={(answers) => void run(() => setClaudeHooks(true, answers))} /></div>
        <div className="row" data-field="claude-commands"><span>{t('Zgoda na polecenia z Diala')}<small>{t('Dial pokazuje całe polecenie strona po stronie, a „Zezwól” działa dopiero po ostatniej. Długie i nietypowe polecenia oraz zmiany w plikach zostają w oknie Claude.')}</small></span>
          <Switch label={t('Zgoda na polecenia z Diala')} checked={setup.on && setup.answers && claude.commands} disabled={off || !setup.on || !setup.answers} onChange={(commands) => change({ commands })} /></div>
        <div className="row" data-field="claude-limits"><span>{t('Limit subskrypcji')}<small>{setup.otherLine ? t('Claude Code ma już Twoją linię stanu, a tylko przez nią podaje limity, więc program jej nie zmienia.') : t('Claude Code podaje limity w swojej linii stanu w terminalu, więc program ją tam włączy. Zobaczysz w niej te same liczby. Nowe wartości przychodzą podczas pracy w terminalu.')}</small></span>
          <Switch label={t('Limit subskrypcji')} checked={setup.limits} disabled={off || (setup.otherLine && !setup.limits)} onChange={(on) => void run(() => setClaudeLimits(on))} /></div>
        {setup.elsewhere && <div className="row" data-field="claude-elsewhere"><span>{t('Claude Code uruchamia program z innego miejsca.')}<small className="problem">{t('Tak dzieje się po przeniesieniu programu. Popraw wpis, żeby stan sesji znów działał.')}</small></span>
          <button className="button field-button" disabled={off} onClick={() => void run(async () => { if (setup.on) await setClaudeHooks(true, setup.answers); if (setup.limits) await setClaudeLimits(true); })}>{t('Popraw')}</button></div>}
      </div>
      <p className="hint">{t('Włączenie dopisuje kilka linii do ustawień Claude Code, a wyłączenie je usuwa. Reszta zostaje bez zmian, a poprzednia wersja pliku jest obok, w settings.json.masterhub-x-backup. Na pytanie masz 30 sekund, a na polecenie minutę, potem wraca do okna Claude. W terminalu pokaże się tam dopiero wtedy.')}</p>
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
