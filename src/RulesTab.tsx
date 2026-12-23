import { useContext, useEffect, useMemo, useState } from 'react';
import { ChevronDown, FolderOpen, Pencil, Play, Plus, Trash2, Zap } from 'lucide-react';
import { PageField, ParamField, pickProgram, useProblems } from './ActionFields';
import { ActionLibrary } from './ActionLibrary';
import { errorText, locale, localize, t } from './i18n';
import { ActionIcon } from './icons';
import { inDesktopApp, listOpenPrograms, tryRule } from './lib';
import { hasLevel, newStep } from './macros';
import { ACTIONS, actionName, programName, type NameLookup } from './model';
import { ObsChoice } from './ObsFields';
import { HOLDS, LIMITS, OBS_EVENTS, PROGRAM_STATES, RULE_ACTIONS, RULE_LIMIT, WEEK, dayName, holdText, newReading, newWhen, numberText, readLimit, readTime, readingText, thenProblem, thenText, timeText, typesKeys, whenProblem, whenText } from './rules';
import type { ActionType, Macro, Profile, Rule, RuleWhen } from './types';
import { Segmented, Slider, Switch, useCountdown } from './ui';
import { ObsContext } from './useObs';
import type { RuleLive, RuleRun } from './useRules';
import { METRICS, type Metric } from './widgets';

type When<T extends RuleWhen['type']> = Extract<RuleWhen, { type: T }>;

export interface RulesTabProps {
  rules: Rule[];
  live: RuleLive;
  names: NameLookup;
  profiles: Profile[];
  macros: Macro[];
  onChange: (rules: Rule[], options?: { message?: string; group?: string }) => void;
  notify: (message: string) => void;
}

/** Actions started by a program, an hour, a reading of the computer or OBS. */
export function RulesTab({ rules, live, names, profiles, macros, onChange, notify }: RulesTabProps) {
  const [chosenId, setChosenId] = useState('');
  const chosen = rules.find(({ id }) => id === chosenId) ?? rules[0];
  const add = () => {
    if (rules.length >= RULE_LIMIT) { notify(t('Możesz mieć najwyżej {0} reguł.', RULE_LIMIT)); return; }
    const added: Rule = { id: `rule-${Date.now()}`, enabled: true, when: newWhen('program') };
    onChange([...rules, added], { message: t('Dodano regułę') });
    setChosenId(added.id);
  };
  if (!chosen) return (
    <div className="planned"><Zap size={34} strokeWidth={1.5} />
      <p>{t('Reguła sama uruchamia akcję, gdy coś się wydarzy: przejdziesz do programu, wybije godzina, komputer się nagrzeje albo OBS zacznie nagrywać.')}</p>
      <button className="button primary" onClick={add}><Plus size={18} />{t('Nowa reguła')}</button></div>
  );
  return (
    <div className="macros rules">
      <div className="macro-list">
        <nav aria-label={t('Reguły')}>
          {rules.map((rule) => {
            const wrong = whenProblem(rule.when) ?? thenProblem(rule, names) ?? live.runs[rule.id]?.problem;
            return <button key={rule.id} data-rule={rule.id} data-off={!rule.enabled || undefined} aria-current={rule === chosen ? 'true' : undefined} onClick={() => setChosenId(rule.id)}>
              <span>{whenText(rule.when)}<small>{thenText(rule, names)}</small></span>{wrong && <i className="dot warn" title={wrong} />}</button>;
          })}
        </nav>
        <button className="button field-button" onClick={add}><Plus size={18} />{t('Nowa reguła')}</button>
      </div>
      <RuleEditor key={chosen.id} rule={chosen} live={live} names={names} profiles={profiles} macros={macros} notify={notify}
        onChange={(change, options) => onChange(rules.map((rule) => rule === chosen ? { ...rule, ...change } : rule), options ?? { group: `rule:${chosen.id}` })}
        onRemove={() => onChange(rules.filter((rule) => rule !== chosen), { message: t('Usunięto regułę: {0}', whenText(chosen.when)) })} />
    </div>
  );
}

interface RuleEditorProps extends Omit<RulesTabProps, 'rules' | 'onChange'> {
  rule: Rule;
  onChange: (change: Partial<Rule>, options?: { message?: string; group?: string }) => void;
  onRemove: () => void;
}

function RuleEditor({ rule, live, names, profiles, macros, onChange, onRemove, notify }: RuleEditorProps) {
  const { when, action, level } = rule;
  const [choosing, setChoosing] = useState(false);
  // The engine checks steps of macros, and a macro is checked here.
  const steps = useMemo(() => action && action.type !== 'macro' ? [{ action, level }] : [], [action, level]);
  const [wrong] = useProblems(steps);
  const problem = action && (thenProblem(rule, names) ?? wrong ?? null);
  const start = () => { if (action) tryRule(rule.id, action, level).catch((error) => notify(errorText(error))); };
  const countdown = useCountdown(start);
  const pick = (type: ActionType) => {
    const step = newStep(type);
    if ('action' in step) onChange({ action: type === 'macro' ? { type, param: macros[0]?.id ?? '' } : step.action, level: step.level }, { group: undefined });
    setChoosing(false);
  };
  const setParam = (param: string) => onChange({ action: { ...action!, param } });
  return (
    <div className="macro-editor rule-editor">
      <div className="macro-head">
        <Switch label={t('Reguła włączona')} checked={rule.enabled} onChange={(enabled) => onChange({ enabled }, {})} />
        <RunText run={live.runs[rule.id]} enabled={rule.enabled} complete={!whenProblem(when) && !thenProblem(rule, names)} />
        {action && inDesktopApp() && <button className="button field-button" disabled={Boolean(problem)} onClick={(event) => {
          if (!typesKeys(action.type)) { start(); return; }
          // The keys must not press this button again.
          event.currentTarget.blur();
          if (countdown.toggle()) notify(t('Przejdź do programu, w którym chcesz wypróbować akcję.'));
        }}><Play size={18} />{countdown.left ? t('Za {0} s', countdown.left) : t('Wypróbuj')}</button>}
        <button className="icon-button" title={t('Usuń regułę')} aria-label={t('Usuń regułę')} onClick={onRemove}><Trash2 size={18} /></button>
      </div>

      <h2>{t('Gdy')}</h2>
      <div className="group rule-part">
        <Segmented label="" value={when.type} options={[['program', t('Program')], ['time', t('Godzina')], ['reading', t('Odczyt komputera')], ['obs', 'OBS Studio']]} onChange={(type) => { if (type !== when.type) onChange({ when: newWhen(type) }, {}); }} />
        <WhenFields when={when} live={live} enabled={rule.enabled} onChange={(next) => onChange({ when: next })} notify={notify} />
      </div>

      {action && <h2>{t('To')}</h2>}
      {action && <div className="group rule-part">
        <div className="rule-action"><ActionIcon action={action} /><b>{actionName(action.type)}</b><button className="button field-button" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}><Pencil size={18} />{t('Zmień akcję')}</button></div>
        {action.type === 'macro' ? <label className="field"><span>{t(ACTIONS.macro.param!.label)}</span><div className="select"><select className="input" value={action.param ?? ''} onChange={(event) => setParam(event.target.value)}>
          <option value="">{macros.length ? t('Wybierz makro') : t('Najpierw dodaj makro w zakładce Makra')}</option>
          {macros.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select><ChevronDown size={18} /></div></label>
          : action.type === 'page' ? <PageField target={action.param ?? ''} onChange={setParam} />
            : <ParamField inMacro action={action} profiles={profiles} onChange={setParam} notify={notify} />}
        {hasLevel(action.type) && <div className="field"><Slider label={t('Poziom')} value={level ?? 50} onChange={(next) => onChange({ level: next })} /></div>}
        {typesKeys(action.type) && <p className="hint field-hint">{t('Skrót klawiszowy trafia do programu, który jest wtedy aktywny.')}</p>}
        {problem && <p className="problem" role="status">{localize(problem)}</p>}
      </div>}
      {(!action || choosing) && <div className="step-library"><ActionLibrary title={action ? t('Wybierz akcję') : t('To')} types={RULE_ACTIONS} current={action?.type} onPick={pick} /></div>}
    </div>
  );
}

function RunText({ run, enabled, complete }: { run?: RuleRun; enabled: boolean; complete: boolean }) {
  const time = run && new Date(run.at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return <span className="rule-run">{enabled ? t('Włączona') : t('Wyłączona')}<small>{!complete ? t('Uzupełnij regułę, żeby zaczęła działać') : !time ? t('Od otwarcia aplikacji jeszcze się nie uruchomiła') : t('Ostatnio uruchomiona: {0}', time)}</small>{run?.problem && <small className="problem">{run.problem}</small>}</span>;
}

interface WhenFieldsProps { when: RuleWhen; live: RuleLive; enabled: boolean; onChange: (when: RuleWhen) => void; notify: (message: string) => void }

function WhenFields({ when, live, enabled, onChange, notify }: WhenFieldsProps) {
  const problem = whenProblem(when);
  return (
    <>
      {when.type === 'program' ? <ProgramFields when={when} onChange={onChange} notify={notify} />
        : when.type === 'time' ? <TimeFields when={when} onChange={onChange} />
          : when.type === 'reading' ? <ReadingFields when={when} live={live} enabled={enabled} onChange={onChange} />
            : <ObsEventFields when={when} onChange={onChange} />}
      {problem && <p className="problem" role="status">{problem}</p>}
    </>
  );
}

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (value: T) => void }) {
  return (
    <label className="field"><span>{label}</span><div className="select"><select className="input" value={value} onChange={(event) => onChange(event.target.value as T)}>
      {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select><ChevronDown size={18} /></div></label>
  );
}

const translated = <T extends string>(names: Record<T, string>) => (Object.entries(names) as [T, string][]).map(([id, name]): [T, string] => [id, t(name)]);

function ProgramFields({ when, onChange, notify }: { when: When<'program'>; onChange: (when: RuleWhen) => void; notify: (message: string) => void }) {
  const [open, setOpen] = useState<string[]>([]);
  const refresh = () => { if (inDesktopApp()) listOpenPrograms().then(setOpen, (error) => notify(errorText(error))); };
  useEffect(refresh, []);
  const set = (program: string | null) => { if (program !== null) onChange({ ...when, program }); };
  return (
    <div className="rule-fields">
      <Choice label={t('Co się dzieje')} value={when.state} options={translated(PROGRAM_STATES)} onChange={(state) => onChange({ ...when, state })} />
      <div className="field"><span>{t('Program')}</span><div className="field-row">
        <div className="select"><select className="input" aria-label={t('Program')} value={when.program} onFocus={refresh} onChange={(event) => set(event.target.value)}>
          <option value="">{t('Wybierz z otwartych programów')}</option>
          {[...new Set([...open, ...(when.program ? [when.program] : [])])].map((program) => <option key={program} value={program}>{programName(program)}</option>)}
        </select><ChevronDown size={18} /></div>
        {inDesktopApp() && <button className="button field-button" title={t('Wybierz plik programu')} aria-label={t('Wybierz plik programu')} onClick={() => void pickProgram(notify).then(set)}><FolderOpen size={18} /></button>}
      </div></div>
    </div>
  );
}

function TimeFields({ when, onChange }: { when: When<'time'>; onChange: (when: RuleWhen) => void }) {
  const toggle = (day: number) => onChange({ ...when, days: WEEK.filter((item) => item === day ? !when.days.includes(item) : when.days.includes(item)) });
  return (
    <>
      <div className="rule-fields time">
        <label className="field"><span>{t('O której')}</span><input className="input" type="time" value={timeText(when.minute)} onChange={(event) => { const minute = readTime(event.target.value); if (minute !== null) onChange({ ...when, minute }); }} /></label>
        <div className="field"><span>{t('W które dni')}</span><div className="days" role="group" aria-label={t('W które dni')}>
          {WEEK.map((day) => <button key={day} className="chip" title={dayName(day, 'long')} aria-label={dayName(day, 'long')} aria-pressed={when.days.includes(day)} onClick={() => toggle(day)}>{dayName(day)}</button>)}
        </div></div>
      </div>
      <p className="hint field-hint">{t('Godzina, która minęła przy uśpionym komputerze albo wyłączonej aplikacji, przepada.')}</p>
    </>
  );
}

function ReadingFields({ when, live, enabled, onChange }: { when: When<'reading'>; live: RuleLive; enabled: boolean; onChange: (when: RuleWhen) => void }) {
  const reading = live.readings[when.metric];
  return (
    <>
      <div className="rule-fields reading">
        <Choice label={t('Co sprawdzać')} value={when.metric} options={(Object.keys(METRICS) as Metric[]).map((metric) => [metric, t(METRICS[metric][0])])} onChange={(metric) => onChange(newReading(metric, when.seconds))} />
        <Choice label={t('Warunek')} value={when.above ? 'above' : 'below'} options={[['above', t('więcej niż')], ['below', t('mniej niż')]]} onChange={(side) => onChange({ ...when, above: side === 'above' })} />
        <LimitField key={when.metric} limit={when.limit} unit={LIMITS[when.metric].unit} onChange={(limit) => onChange({ ...when, limit })} />
        <Choice label={t('Przez co najmniej')} value={String(when.seconds)} options={HOLDS.map((seconds) => [String(seconds), seconds ? holdText(seconds) : t('od razu')])} onChange={(seconds) => onChange({ ...when, seconds: Number(seconds) })} />
      </div>
      {live.isMissing(when.metric) ? <p className="problem" role="status">{t('Ten komputer nie podaje tej wartości, więc reguła się nie uruchomi.')}</p>
        : enabled && reading && <p className="hint field-hint" data-now={when.metric}>{t('Teraz: {0}', readingText(when.metric, reading))}</p>}
      <p className="hint field-hint">{t('Reguła uruchomi się raz po przekroczeniu progu, a potem dopiero wtedy, gdy wartość wróci na co najmniej 10 sekund i znów go przekroczy.')}</p>
    </>
  );
}

/** Keeps the text while it is being typed, because `1,` is not a number yet. */
function LimitField({ limit, unit, onChange }: { limit: number; unit: string; onChange: (limit: number) => void }) {
  const [text, setText] = useState(numberText(limit));
  useEffect(() => setText((current) => readLimit(current) === limit ? current : numberText(limit)), [limit]);
  return (
    <label className="field"><span>{t('Próg')}</span><span className="wait"><input className="input" inputMode="decimal" aria-label={t('Próg')} aria-invalid={readLimit(text) === null} value={text} onBlur={() => setText(numberText(limit))}
      onChange={(event) => { setText(event.target.value); const next = readLimit(event.target.value); if (next !== null && next !== limit) onChange(next); }} /><span>{unit}</span></span></label>
  );
}

function ObsEventFields({ when, onChange }: { when: When<'obs'>; onChange: (when: RuleWhen) => void }) {
  const obs = useContext(ObsContext);
  return (
    <>
      <div className="rule-fields">
        <Choice label={t('Co się dzieje')} value={when.event} options={translated(OBS_EVENTS)} onChange={(event) => onChange({ ...when, event })} />
        {when.event === 'scene' && <ObsChoice label={t('Scena')} empty={t('Wybierz scenę')} value={when.scene ?? ''} names={obs.scenes.filter(({ group }) => !group).map(({ name }) => name)} onChange={(scene) => onChange({ ...when, scene })} />}
      </div>
      {inDesktopApp() && obs.phase === 'off' && <p className="problem" role="status">{t('Włącz połączenie z OBS w zakładce Integracje.')}</p>}
    </>
  );
}
