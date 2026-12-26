import { ChevronDown, FolderOpen } from 'lucide-react';
import { newSessionParts, newSessionText, promptParts, SESSION_PLACES, TERMINAL } from './claude';
import { errorText, t } from './i18n';
import { inDesktopApp, pickPath } from './lib';
import type { Action } from './types';

interface FieldsProps { action: Action; onChange: (text: string) => void; notify: (message: string) => void }

const Prompt = ({ label, value, rows = 3, onChange }: { label: string; value: string; rows?: number; onChange: (text: string) => void }) => (
  <label className="field"><span>{label}</span><textarea className="input" rows={rows} maxLength={4000} value={value} placeholder={t('np. Uruchom testy i napraw to, co nie przechodzi')} onChange={(event) => onChange(event.target.value)} /></label>
);

function PromptFields({ action, onChange }: FieldsProps) {
  const { place, text } = promptParts(action.param);
  const list = action.type === 'claudePick';
  return (
    <>
      <Prompt label={list ? t('Polecenia, każde w osobnym wierszu') : t('Polecenie')} rows={list ? 6 : 3} value={text} onChange={(next) => onChange(`${place}\n${next}`)} />
      <label className="field"><span>{t('Która sesja')}</span><div className="select"><select className="input" value={place || SESSION_PLACES[0]} onChange={(event) => onChange(`${event.target.value}\n${text}`)}>
        {SESSION_PLACES.map((name) => <option key={name} value={name}>{t(name)}</option>)}
      </select><ChevronDown size={18} /></div></label>
      <p className="hint field-hint">{t('Trafi do sesji, która skończyła albo jeszcze nic nie robi. W aplikacji Claude polecenie wpisuje się do otwartej rozmowy, a wysyłasz je klawiszem Enter.')}</p>
    </>
  );
}

function NewSessionFields({ action, onChange, notify }: FieldsProps) {
  const parts = newSessionParts(action.param);
  const change = (next: Partial<typeof parts>) => onChange(newSessionText({ ...parts, ...next }));
  const browse = () => pickPath('claudeNew').then((folder) => { if (folder) change({ folder }); }, (error) => notify(errorText(error)));
  return (
    <>
      <div className="field"><span>{t('Folder projektu')}</span><div className="field-row">
        <input className="input" aria-label={t('Folder projektu')} value={parts.folder} placeholder={t('np. D:\\Projekty\\sklep')} onChange={(event) => change({ folder: event.target.value })} />
        {inDesktopApp() && <button className="button field-button" onClick={() => void browse()}><FolderOpen size={18} />{t('Wybierz')}</button>}</div></div>
      <label className="field"><span>{t('Gdzie otworzyć')}</span><div className="select"><select className="input" value={parts.terminal ? TERMINAL : ''} onChange={(event) => change({ terminal: event.target.value === TERMINAL })}>
        <option value="">{t('Aplikacja Claude')}</option><option value={TERMINAL}>{t('Terminal')}</option>
      </select><ChevronDown size={18} /></div></label>
      <Prompt label={t('Polecenie (niewymagane)')} value={parts.text} onChange={(text) => change({ text })} />
      <p className="hint field-hint">{parts.terminal ? t('Terminal wysyła polecenie od razu i wymaga zalogowania w Claude Code.') : t('Aplikacja Claude zapyta o folder i wpisze polecenie. Wysyłasz je klawiszem Enter.')}</p>
    </>
  );
}

export const ClaudeFields = (props: FieldsProps) => props.action.type !== 'claudeNew' ? <PromptFields {...props} /> : <NewSessionFields {...props} />;
