import type { ReactNode } from 'react';
import { t } from './i18n';
import { OPEN_PROGRAMS, ProgramSelect } from './ProgramPicker';
import { Choice, LimitField } from './RulesTab';
import { LIMITS, readTime, timeText } from './rules';
import type { LookCondition } from './types';
import { LOOK_CONDITIONS, newCondition } from './whenLook';
import { METRICS, type Metric } from './widgets';

interface Props { condition: LookCondition; isMissing: (metric: string) => boolean; onChange: (condition: LookCondition) => void; notify: (message: string) => void }

/** What has to be true for a look of its own. */
export function ConditionFields({ condition, isMissing, onChange, notify }: Props): ReactNode {
  const { type } = condition;
  return (
    <>
      <Choice label={t('Kiedy')} value={type} options={(Object.entries(LOOK_CONDITIONS) as [LookCondition['type'], string][]).map(([id, name]) => [id, t(name)])} onChange={(next) => onChange(newCondition(next))} />
      {(type === 'running' || type === 'front') && <div className="field"><span>{t('Program')}</span><ProgramSelect value={condition.program} first={OPEN_PROGRAMS} onChange={(program) => onChange({ type, program: program.toLowerCase() })} notify={notify} /></div>}
      {type === 'reading' && <>
        <Choice label={t('Co sprawdzać')} value={condition.metric} options={(Object.keys(METRICS) as Metric[]).map((metric) => [metric, t(METRICS[metric][0])])} onChange={(metric) => onChange({ type, metric, above: LIMITS[metric].above, limit: LIMITS[metric].limit })} />
        <Choice label={t('Warunek')} value={condition.above ? 'above' : 'below'} options={[['above', t('więcej niż')], ['below', t('mniej niż')]]} onChange={(side) => onChange({ ...condition, above: side === 'above' })} />
        <LimitField key={condition.metric} limit={condition.limit} unit={LIMITS[condition.metric].unit} onChange={(limit) => onChange({ ...condition, limit })} />
        {isMissing(condition.metric) && <p className="problem" role="status">{t('Ten komputer nie podaje tej wartości.')}</p>}
      </>}
      {type === 'time' && (['from', 'to'] as const).map((side) => (
        <label key={side} className="field"><span>{side === 'from' ? t('Od godziny') : t('Do godziny')}</span><input className="input" type="time" value={timeText(condition[side])} onChange={(event) => { const minute = readTime(event.target.value); if (minute !== null) onChange({ ...condition, [side]: minute }); }} /></label>
      ))}
    </>
  );
}
