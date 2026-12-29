import { useContext, useEffect, useState, type ReactNode } from 'react';
import { homeWidget, isEntity, isMeasured, stateText } from './home';
import { EntityField } from './HomeFields';
import { t } from './i18n';
import { OPEN_PROGRAMS, ProgramSelect } from './ProgramPicker';
import { Choice, LimitField } from './RulesTab';
import { LARGEST_LIMIT, LIMITS, numberText, readTime, timeText } from './rules';
import type { LookCondition } from './types';
import { HomeContext } from './useHome';
import { LOOK_CONDITIONS, newCondition } from './whenLook';
import { METRICS, type Metric } from './widgets';

interface Props { condition: LookCondition; isMissing: (metric: string) => boolean; onChange: (condition: LookCondition) => void; notify: (message: string) => void }

type HomeCondition = Extract<LookCondition, { type: 'home' }>;
const readSigned = (text: string) => { const number = Number(text.trim().replace(',', '.')); return text.trim() && Number.isFinite(number) && Math.abs(number) <= LARGEST_LIMIT ? number : null; };

/** A state of a device. Its value now stands under it, so that the limit is easy to choose. */
function HomeFields({ condition, onChange }: { condition: HomeCondition; onChange: (condition: HomeCondition) => void }) {
  const home = useContext(HomeContext);
  const { entity, name, is, limit } = condition;
  const [text, setText] = useState(numberText(limit));
  useEffect(() => setText((current) => readSigned(current) === limit ? current : numberText(limit)), [limit]);
  const measured = isMeasured(entity);
  const device = home.devices[entity];
  const value = homeWidget({ type: 'haShow', param: entity }, home);
  return (
    <>
      <EntityField key={entity} entity={entity} name={name} onChange={(next, called) => { if ((next === '' || isEntity(next)) && next !== entity) onChange({ type: 'home', entity: next, ...(called ? { name: called } : {}), is: isMeasured(next) ? 'above' : 'on', limit }); }} />
      <Choice label={t('Warunek')} value={is} options={measured ? [['above', t('więcej niż')], ['below', t('mniej niż')]] : [['on', t('włączone lub otwarte')], ['off', t('wyłączone lub zamknięte')]]} onChange={(next) => onChange({ ...condition, is: next as HomeCondition['is'] })} />
      {measured && <label className="field"><span>{t('Próg')}</span><span className="wait"><input className="input" data-field="when-limit" inputMode="decimal" aria-label={t('Próg')} aria-invalid={readSigned(text) === null} value={text} onBlur={() => setText(numberText(limit))}
        onChange={(event) => { setText(event.target.value); const next = readSigned(event.target.value); if (next !== null && next !== limit) onChange({ ...condition, limit: next }); }} /><span>{device?.unit}</span></span></label>}
      {device && (measured && !value ? <p className="problem" role="status">{t('Ten czujnik nie podaje teraz liczby.')}</p> : <p className="hint">{t('Teraz: {0}', value ? `${value.value}${value.unit ? ` ${value.unit}` : ''}` : stateText(device))}</p>)}
      {home.phase === 'off' && <p className="problem" role="status">{t('Włącz połączenie z Home Assistant w zakładce Integracje.')}</p>}
    </>
  );
}

/** What has to be true for a look of its own. */
export function ConditionFields({ condition, isMissing, onChange, notify }: Props): ReactNode {
  const { type } = condition;
  return (
    <>
      <Choice label={t('Kiedy')} value={type} options={(Object.entries(LOOK_CONDITIONS) as [LookCondition['type'], string][]).map(([id, name]) => [id, t(name)])} onChange={(next) => onChange(newCondition(next))} />
      {(type === 'running' || type === 'front') && <div className="field"><span>{t('Program')}</span><ProgramSelect value={condition.program} first={OPEN_PROGRAMS} onChange={(program) => onChange({ type, program: program.toLowerCase() })} notify={notify} /></div>}
      {type === 'home' && <HomeFields condition={condition} onChange={onChange} />}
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
