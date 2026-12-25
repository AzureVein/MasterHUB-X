import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { version } from '../package.json';
import { errorText, t } from './i18n';
import { previousVersion, type AppVersion } from './lib';
import { Switch } from './ui';
import { noteLines } from './updates';
import type { Updates } from './useUpdates';

interface UpdatesGroupProps {
  updates: Updates;
  automatic: boolean;
  onAutomatic: (on: boolean) => void;
  notify: (message: string) => void;
}

export function UpdatesGroup({ updates: { found, state, check, install }, automatic, onAutomatic, notify }: UpdatesGroupProps) {
  /** The version that the user is reading about. */
  const [chosen, setChosen] = useState<{ version: AppVersion; older: boolean } | null>(null);
  const [searching, setSearching] = useState(false);
  const busy = state !== 'idle' || searching;
  const goBack = () => {
    setSearching(true);
    previousVersion().then((older) => older ? setChosen({ version: older, older: true }) : notify(t('Nie ma jeszcze starszej wersji, do której można wrócić.')), (error) => notify(errorText(error))).finally(() => setSearching(false));
  };
  return (
    <>
      <h2>{t('Aktualizacje')}</h2>
      <div className="group" data-field="updates">
        {found
          ? <div className="row"><span>{t('Wersja {0} jest gotowa', found.version)}<small>{t('Masz wersję {0}.', version)}</small></span>
            <button className="button primary" disabled={busy} onClick={() => setChosen({ version: found, older: false })}><Download size={18} />{state === 'installing' ? t('Pobieram…') : t('Zobacz i zainstaluj')}</button></div>
          : <div className="row"><span>{t('Wersja {0}', version)}<small>{t('Nic nie instaluje się bez Twojej zgody.')}</small></span>
            <button className="button field-button" disabled={busy} onClick={check}>{state === 'checking' ? t('Sprawdzam…') : t('Sprawdź teraz')}</button></div>}
        <div className="row"><span>{t('Sprawdzaj nowe wersje')}<small>{t('Po uruchomieniu i co kilka godzin program pyta GitHub o najnowszą wersję.')}</small></span>
          <Switch label={t('Sprawdzaj nowe wersje')} checked={automatic} onChange={onAutomatic} /></div>
        <div className="row"><span>{t('Wróć do poprzedniej wersji')}<small>{t('Gdy po aktualizacji coś przestało działać. Profile zostają.')}</small></span>
          <button className="button field-button" disabled={busy} data-field="older" onClick={goBack}>{t('Wybierz')}</button></div>
      </div>
      {chosen && <VersionDialog {...chosen} onClose={() => setChosen(null)} onInstall={() => { setChosen(null); install(chosen.version, chosen.older); }} />}
    </>
  );
}

function VersionDialog({ version: { version, notes }, older, onClose, onInstall }: { version: AppVersion; older: boolean; onClose: () => void; onInstall: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog className="dialog version-dialog" ref={ref} onClose={onClose} aria-labelledby="version-title">
      <h2 id="version-title">{older ? t('Powrót do wersji {0}', version) : t('Nowa wersja {0}', version)}</h2>
      <div className="notes">{noteLines(notes).map(({ kind, text }, index) => kind === 'heading' ? <h3 key={index}>{text}</h3> : <p key={index} className={kind === 'item' ? 'item' : undefined}>{text}</p>)}</div>
      <p className="hint">{t('Najpierw powstanie kopia zapasowa. Potem program zamknie się, Windows zapyta o zgodę i po instalacji program otworzy się sam.')}</p>
      <div className="dialog-buttons"><button className="button" onClick={onClose}>{t('Anuluj')}</button><button className="button primary" onClick={onInstall}>{t('Zainstaluj')}</button></div>
    </dialog>
  );
}
