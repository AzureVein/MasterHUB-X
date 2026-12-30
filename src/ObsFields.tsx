import { useContext, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { t } from './i18n';
import { ACTIONS } from './model';
import { MEDIA_STEPS, MODE_SWITCH, MUTE_SWITCH, PROJECTORS, SOURCE_SWITCH, SPECIAL, TRANSITION_WAYS, obsParts, type ObsState } from './obs';
import type { Action } from './types';
import { ObsContext } from './useObs';

interface ChoiceProps { /** The program has given its list. */ connected: boolean; /** For a name that the program does not have. */ gone: string; label: string; empty: string; value: string; names: string[]; onChange: (name: string) => void }

/** A list from OBS. */
export const ObsChoice = (props: Omit<ChoiceProps, 'connected' | 'gone'>) => <NameChoice connected={useContext(ObsContext).phase === 'connected'} gone={'{0} (nie ma w OBS)'} {...props} />;

/** A list from a program. The chosen name stays on it also when the program does not have it. Without a connection the name can be typed. */
export function NameChoice({ connected, gone, label, empty, value, names, onChange }: ChoiceProps) {
  return (
    <label className="field"><span>{label}</span>
      {connected ? <div className="select"><select className="input" value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{empty}</option>
        {[...new Set([...names, ...(value ? [value] : [])])].map((name) => <option key={name} value={name}>{names.includes(name) ? name : t(gone, name)}</option>)}
      </select><ChevronDown size={18} /></div>
        : <input className="input" value={value} onChange={(event) => onChange(event.target.value)} />}
    </label>
  );
}

export const Switching = ({ label = t('Co zrobić'), value, options, onChange }: { label?: string; value: string; options: string[]; onChange: (option: string) => void }): ReactNode => (
  <label className="field"><span>{label}</span>
    <div className="select"><select className="input" value={value || options[0]} onChange={(event) => onChange(event.target.value)}>
      {options.map((option) => <option key={option} value={option}>{t(option)}</option>)}
    </select><ChevronDown size={18} /></div></label>
);

const scenesOf = (obs: ObsState) => obs.scenes.filter(({ group }) => !group).map(({ name }) => name);

/** Actions whose first line is one name from a list. */
const NAMES: Partial<Record<Action['type'], [empty: string, names: (obs: ObsState) => string[]]>> = {
  scene: ['Wybierz scenę', scenesOf],
  obsPreview: ['Wybierz scenę', scenesOf],
  obsTransition: ['Wybrane teraz w OBS', ({ transitions }) => transitions],
  obsCollection: ['Wybierz kolekcję scen', ({ collections }) => collections],
  obsProfile: ['Wybierz profil', ({ profiles }) => profiles],
  obsHotkey: ['Wybierz skrót', ({ hotkeys }) => hotkeys],
  obsScreenshot: ['Scena na wizji', (obs) => [...scenesOf(obs), ...obs.scenes.flatMap(({ sources }) => sources.map(({ name }) => name))]],
  ...Object.fromEntries(Object.entries(SPECIAL).map(([type, wanted]) => [type, ['Wybierz źródło', ({ special }: ObsState) => special.filter(({ kind }) => kind === wanted).map(({ name }) => name)]])),
};
/** What the second line of these actions chooses. */
const SECOND: Partial<Record<Action['type'], string[]>> = { obsTransition: TRANSITION_WAYS, obsMedia: MEDIA_STEPS };

/** The scene or the source of an OBS action, and what to do with it. */
export function ObsFields({ action, onChange }: { action: Action; onChange: (text: string) => void }) {
  const obs = useContext(ObsContext);
  const [first = '', second = '', third = ''] = obsParts(action.param);
  const { type } = action;
  const label = t(ACTIONS[type].param!.label);
  const hint = obs.phase !== 'connected' && <p className="hint">{t('Po połączeniu z OBS wybierzesz nazwę z listy.')}</p>;
  const list = NAMES[type];
  if (list) return (
    <>
      <ObsChoice label={label} empty={t(list[0])} value={first} names={list[1](obs)} onChange={(name) => onChange([name, ...obsParts(action.param).slice(1)].join('\n'))} />
      {hint}
      {SECOND[type] && <Switching value={second} options={SECOND[type]} onChange={(option) => onChange([first, option].join('\n'))} />}
      {type === 'obsText' && <label className="field"><span>{t('Nowy tekst napisu')}</span><textarea className="input" rows={3} value={obsParts(action.param).slice(1).join('\n')} onChange={(event) => onChange([first, event.target.value].join('\n'))} /></label>}
      {type === 'obsMedia' && [MEDIA_STEPS[3], MEDIA_STEPS[4]].includes(second) && <p className="hint">{t('Następny i poprzedni działają w źródle „Źródło wideo VLC”, które ma listę plików.')}</p>}
      {type === 'obsHotkey' && <p className="hint">{t('OBS podaje swoje skróty po angielsku.')}</p>}
    </>
  );
  if (type === 'obsFilter') return (
    <>
      <ObsChoice label={label} empty={t('Wybierz źródło')} value={first} names={obs.filters.map(({ source }) => source)} onChange={(source) => onChange([source, '', third].join('\n'))} />
      <ObsChoice label={t('Filtr')} empty={t('Wybierz filtr')} value={second} names={obs.filters.find(({ source }) => source === first)?.filters.map(({ name }) => name) ?? []} onChange={(filter) => onChange([first, filter, third].join('\n'))} />
      {hint || (obs.filters.length === 0 && <p className="hint">{t('Żadne źródło w OBS nie ma teraz filtrów.')}</p>)}
      <Switching value={third} options={MODE_SWITCH} onChange={(option) => onChange([first, second, option].join('\n'))} />
    </>
  );
  if (type === 'obsProjector') return (
    <>
      <Switching label={label} value={first} options={PROJECTORS} onChange={(view) => onChange([view, second].join('\n'))} />
      <ObsChoice label={t('Gdzie otworzyć')} empty={t('W oknie')} value={second} names={obs.monitors} onChange={(monitor) => onChange([first, monitor].join('\n'))} />
      {hint}
    </>
  );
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
