import { useContext, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { t } from './i18n';
import { ACTIONS } from './model';
import { MUTE_SWITCH, SOURCE_SWITCH, obsParts } from './obs';
import type { Action } from './types';
import { ObsContext } from './useObs';

interface ChoiceProps { label: string; empty: string; value: string; names: string[]; onChange: (name: string) => void }

/** A list from OBS. The chosen name stays on it also when OBS does not have it. Without OBS the name can be typed. */
export function ObsChoice({ label, empty, value, names, onChange }: ChoiceProps) {
  const connected = useContext(ObsContext).phase === 'connected';
  return (
    <label className="field"><span>{label}</span>
      {connected ? <div className="select"><select className="input" value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{empty}</option>
        {[...new Set([...names, ...(value ? [value] : [])])].map((name) => <option key={name} value={name}>{names.includes(name) ? name : t('{0} (nie ma w OBS)', name)}</option>)}
      </select><ChevronDown size={18} /></div>
        : <input className="input" value={value} onChange={(event) => onChange(event.target.value)} />}
    </label>
  );
}

const Switching = ({ value, options, onChange }: { value: string; options: string[]; onChange: (option: string) => void }): ReactNode => (
  <label className="field"><span>{t('Co zrobić')}</span>
    <div className="select"><select className="input" value={value || options[0]} onChange={(event) => onChange(event.target.value)}>
      {options.map((option) => <option key={option} value={option}>{t(option)}</option>)}
    </select><ChevronDown size={18} /></div></label>
);

/** The scene or the source of an OBS action, and what to do with it. */
export function ObsFields({ action, onChange }: { action: Action; onChange: (text: string) => void }) {
  const obs = useContext(ObsContext);
  const [first = '', second = '', third = ''] = obsParts(action.param);
  const { type } = action;
  const label = t(ACTIONS[type].param!.label);
  const hint = obs.phase !== 'connected' && <p className="hint">{t('Po połączeniu z OBS wybierzesz nazwę z listy.')}</p>;
  if (type === 'scene') return <><ObsChoice label={label} empty={t('Wybierz scenę')} value={first} names={obs.scenes.filter(({ group }) => !group).map(({ name }) => name)} onChange={onChange} />{hint}</>;
  if (type === 'sourceVisibility') return (
    <>
      <ObsChoice label={label} empty={t('Wybierz scenę')} value={first} names={obs.scenes.map(({ name }) => name)} onChange={(scene) => onChange([scene, '', third].join('\n'))} />
      <ObsChoice label={t('Źródło')} empty={t('Wybierz źródło')} value={second} names={obs.scenes.find(({ name }) => name === first)?.sources.map(({ name }) => name) ?? []} onChange={(source) => onChange([first, source, third].join('\n'))} />
      {hint}
      <Switching value={third} options={SOURCE_SWITCH} onChange={(option) => onChange([first, second, option].join('\n'))} />
    </>
  );
  return (
    <>
      <ObsChoice label={label} empty={t('Wybierz źródło')} value={first} names={obs.inputs.map(({ name }) => name)} onChange={(input) => onChange(type === 'obsMute' ? [input, second].join('\n') : input)} />
      {hint}
      {type === 'obsMute' && <Switching value={second} options={MUTE_SWITCH} onChange={(option) => onChange([first, option].join('\n'))} />}
    </>
  );
}
