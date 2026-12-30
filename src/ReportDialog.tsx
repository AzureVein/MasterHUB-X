import { useEffect, useRef, useState } from 'react';
import { Copy, ExternalLink } from 'lucide-react';
import { version } from '../package.json';
import { readProblems, tryAction, windowsVersion } from './lib';
import { errorText, t } from './i18n';
import { REPOSITORY } from './pages';
import { ideaUrl, reportText, reportUrl } from './report';
import type { Hardware } from './useHardware';
import { Segmented } from './ui';

/** Everything that a report says is shown before it leaves the computer, and the user may change it. */
export function ReportDialog({ devices, notify, onClose }: { devices: Hardware['devices']; notify: (message: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<'problem' | 'idea'>('problem');
  const [words, setWords] = useState('');
  const [details, setDetails] = useState<{ windows: string; state: string; logs: string }>();
  useEffect(() => ref.current?.showModal(), []);
  useEffect(() => {
    const state = devices.map(({ label, connected, state }) => `${label}: ${state ?? (connected ? 'connected' : 'missing')}`).join('\n');
    void Promise.all([windowsVersion().catch(() => ''), readProblems().catch(() => ({ lines: [] as string[] }))]).then(([windows, { lines }]) => setDetails({ windows, state, logs: lines.join('\n') }));
    // Only what was true when the window was opened.
  }, []);
  const problem = kind === 'problem';
  const report = { version, words, ...(details ?? { windows: '', state: '', logs: '' }) };
  const send = () => {
    tryAction({ type: 'web', param: problem ? reportUrl(REPOSITORY, report) : ideaUrl(REPOSITORY, words) }).then(onClose, (error) => notify(errorText(error)));
  };
  const copy = () => navigator.clipboard.writeText(reportText(report, problem)).then(() => notify(t('Skopiowano zgłoszenie')), (error) => notify(errorText(error)));
  return (
    <dialog className="dialog report-dialog" ref={ref} onClose={onClose} aria-labelledby="report-title" data-field="report-dialog">
      <h2 id="report-title">{t('Zgłoś problem lub pomysł')}</h2>
      <Segmented label="" value={kind} options={[['problem', t('Coś nie działa')], ['idea', t('Mam pomysł')]]} onChange={setKind} />
      <label className="field"><span>{t(problem ? 'Co się stało?' : 'Czego brakuje?')}</span>
        <textarea className="input" data-field="report-words" rows={4} maxLength={1500} autoFocus value={words} onChange={(event) => setWords(event.target.value)} /></label>
      {problem && details && <label className="field"><span>{t('Ostatnie błędy programu')}</span>
        <textarea className="input mono" data-field="report-logs" rows={6} maxLength={3000} spellCheck={false} placeholder={t('Dziennik nie ma żadnych błędów.')} value={details.logs} onChange={(event) => setDetails({ ...details, logs: event.target.value })} />
        <small className="hint">{t('Bez nazw kont, adresów i numerów seryjnych. Możesz usunąć, co chcesz. Dołączone zostaną też wersja programu i Windows oraz stan modułów.')}</small></label>}
      <p className="hint">{t('Formularz otworzy się na GitHubie i wyślesz go samodzielnie. Bez konta skopiuj treść i prześlij ją w dowolny sposób.')}</p>
      <div className="dialog-buttons"><button className="button field-button" onClick={onClose}>{t('Anuluj')}</button>
        <button className="button field-button" data-field="report-copy" onClick={() => void copy()}><Copy size={18} />{t('Kopiuj')}</button>
        <button className="button primary" data-field="report-send" disabled={problem && !details} onClick={send}><ExternalLink size={18} />{t('Otwórz formularz')}</button></div>
    </dialog>
  );
}
