import { ChevronDown, ScanSearch } from 'lucide-react';
import { errorText, t } from './i18n';
import { inDesktopApp, readMonitorInput } from './lib';
import { MONITORS, turnInputs, turnInputText, MONITOR_INPUTS, inputName, monitorParam, monitorParts } from './monitorInput';

interface ChoiceProps { label: string; empty?: string; value: string; onChange: (value: string) => void }
function InputChoice({ label, empty, value, onChange }: ChoiceProps) {
  const known = !value || MONITOR_INPUTS.some(([id]) => String(id) === value);
  return (
    <label className="field"><span>{label}</span><div className="select"><select className="input" value={value} onChange={(event) => onChange(event.target.value)}>
      {empty && <option value="">{empty}</option>}
      {MONITOR_INPUTS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      {!known && <option value={value}>{inputName(value)}</option>}
    </select><ChevronDown size={18} /></div></label>
  );
}

/** The inputs that turning goes through, in the order in which they were chosen. */
export function TurnInputFields({ param, onChange, notify }: { param?: string; onChange: (text: string) => void; notify: (message: string) => void }) {
  const parts = turnInputs(param);
  const change = (next: Partial<typeof parts>) => onChange(turnInputText({ ...parts, ...next }));
  const codes = [...new Set([...MONITOR_INPUTS.map(([code]) => String(code)), ...parts.inputs])];
  const toggle = (code: string) => change({ inputs: parts.inputs.includes(code) ? parts.inputs.filter((item) => item !== code) : [...parts.inputs, code] });
  const readNow = () => { readMonitorInput(parts.monitor).then((code) => { if (!parts.inputs.includes(String(code))) toggle(String(code)); notify(t('Monitor pokazuje teraz: {0}', inputName(String(code)))); }, (error) => notify(errorText(error))); };
  return (
    <>
      <label className="field"><span>{t('Który monitor')}</span><div className="select"><select className="input" value={parts.monitor} onChange={(event) => change({ monitor: Number(event.target.value) })}>
        {MONITORS.map((id) => <option key={id} value={id}>{t('Monitor {0}', id)}</option>)}
      </select><ChevronDown size={18} /></div></label>
      <div className="field"><span>{t('Wejścia')}</span><div className="group-chips" data-field="turn-inputs" role="group" aria-label={t('Wejścia')}>{codes.map((code) => <button key={code} className="chip" aria-pressed={parts.inputs.includes(code)} onClick={() => toggle(code)}>{inputName(code)}</button>)}</div></div>
      {inDesktopApp() && <button className="button field-button" onClick={readNow}><ScanSearch size={18} />{t('Dodaj obecne wejście')}</button>}
      <p className="hint">{t('Zaznacz tylko te wejścia, do których coś jest podłączone. Obrót przechodzi po nich w kolejności zaznaczania.')}</p>
    </>
  );
}

export function MonitorInputFields({ param, onChange, notify }: { param?: string; onChange: (text: string) => void; notify: (message: string) => void }) {
  const parts = monitorParts(param);
  const change = (next: Partial<typeof parts>) => onChange(monitorParam({ ...parts, ...next }));
  const readNow = () => { readMonitorInput(parts.monitor).then((code) => { change({ first: String(code) }); notify(t('Monitor pokazuje teraz: {0}', inputName(String(code)))); }, (error) => notify(errorText(error))); };
  return (
    <>
      <label className="field"><span>{t('Który monitor')}</span><div className="select"><select className="input" value={parts.monitor} onChange={(event) => change({ monitor: Number(event.target.value) })}>
        {MONITORS.map((id) => <option key={id} value={id}>{t('Monitor {0}', id)}</option>)}
      </select><ChevronDown size={18} /></div></label>
      <InputChoice label={t('Wejście')} value={parts.first} onChange={(first) => change({ first })} />
      <InputChoice label={t('Na zmianę z')} empty={t('Bez drugiego wejścia')} value={parts.second} onChange={(second) => change({ second })} />
      {inDesktopApp() && <button className="button field-button" data-field="read-input" onClick={readNow}><ScanSearch size={18} />{t('Wczytaj obecne wejście')}</button>}
      <p className="hint">{t('Ekran laptopa się nie liczy. Gdy monitor pokaże drugi komputer, wrócisz przyciskiem tylko wtedy, gdy ten komputer nadal jest z nim połączony.')}</p>
    </>
  );
}
