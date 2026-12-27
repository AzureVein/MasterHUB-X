import { useContext } from 'react';
import { ChevronDown, FolderOpen } from 'lucide-react';
import { ANSWER_PLACES, newSessionParts, newSessionText, placeText, promptParts, SESSION_PLACES, STOP_PLACES, TERMINAL } from './claude';
import { errorText, t } from './i18n';
import { inDesktopApp, pickPath } from './lib';
import type { Action } from './types';
import { ClaudeContext } from './useClaude';

interface FieldsProps { action: Action; onChange: (text: string) => void; notify: (message: string) => void }

const Prompt = ({ label, value, rows = 3, onChange }: { label: string; value: string; rows?: number; onChange: (text: string) => void }) => (
  <label className="field"><span>{label}</span><textarea className="input" rows={rows} maxLength={4000} value={value} placeholder={t('np. Uruchom testy i napraw to, co nie przechodzi')} onChange={(event) => onChange(event.target.value)} /></label>
);

const PLACES = { claudeSession: SESSION_PLACES, claudeStop: STOP_PLACES, claudeAnswer: ANSWER_PLACES };

function PlacePicker({ type, value, onChange }: { type: keyof typeof PLACES; value: string; onChange: (place: string) => void }) {
  const { sessions } = useContext(ClaudeContext).state;
  return (
    <label className="field"><span>{type === 'claudeAnswer' ? t('Która odpowiedź') : t('Która sesja')}</span><div className="select"><select className="input" value={value || PLACES[type][0]} onChange={(event) => onChange(event.target.value)}>
      {PLACES[type].map((name) => <option key={name} value={name}>{placeText(type, name, sessions)}</option>)}
    </select><ChevronDown size={18} /></div></label>
  );
}

/** One place on the list of sessions or of answers. */
export function PlaceFields({ action, onChange }: Pick<FieldsProps, 'action' | 'onChange'>) {
  const type = action.type as keyof typeof PLACES;
  return (
    <>
      <PlacePicker type={type} value={action.param ?? ''} onChange={onChange} />
      {type === 'claudeSession' && <p className="hint field-hint">{t('„Najpilniejsza” sama się zmienia: najpierw sesja, która pyta, potem ta, która skończyła i czeka najdłużej. Numer to stałe miejsce: sesja zajmuje pierwsze wolne i trzyma je, aż ją zamkniesz.')}</p>}
      {type === 'claudeAnswer' && <p className="hint field-hint">{t('Kolejność jest taka jak w pytaniu Claude. Przycisk działa, gdy Claude pokazuje listę odpowiedzi albo prosi o zgodę. Pytania w zwykłym tekście rozmowy tu nie trafiają.')}</p>}
    </>
  );
}

function PromptFields({ action, onChange }: FieldsProps) {
  const { place, text } = promptParts(action.param);
  const list = action.type === 'claudePick';
  return (
    <>
      <Prompt label={list ? t('Polecenia, każde w osobnym wierszu') : t('Polecenie')} rows={list ? 6 : 3} value={text} onChange={(next) => onChange(`${place}\n${next}`)} />
      <PlacePicker type="claudeSession" value={place} onChange={(next) => onChange(`${next}\n${text}`)} />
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
