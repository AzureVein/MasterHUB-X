import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, Circle, Hourglass, Keyboard, Play, Plus, Square, Trash2, Workflow } from 'lucide-react';
import { ParamField } from './ActionFields';
import { errorText, locale, localize, t } from './i18n';
import { ActionIcon } from './icons';
import { PAGE_TARGETS, ROOT_PAGE } from './keyPages';
import { checkSteps, inDesktopApp, setRecordingArea, startRecording, stopMacro, stopRecording, subscribeRecording, tryAction, type ClickArea } from './lib';
import { DEFAULT_GAP, EVENT_GAP, STEP_ACTIONS, STEP_LIMIT, TIMES_RANGE, WAIT_RANGE, macroUses, moveStep, newMacro, newStep, readEvents, readWait, readWhole, recordingTime, withoutMacro } from './macros';
import { actionName, controlName } from './model';
import { freeName } from './names';
import { presses } from './recording';
import type { ActionType, InputEvent, Macro, MacroStep, Profile } from './types';
import { Segmented, Slider } from './ui';

interface AutomationPageProps {
  profiles: Profile[];
  macros: Macro[];
  /** Ids of the macros that run now. */
  running: string[];
  chosenId: string;
  onChoose: (id: string) => void;
  commit: (change: { macros: Macro[]; profiles?: Profile[] }, options?: { message?: string; group?: string }) => void;
  notify: (message: string) => void;
}

export function AutomationPage({ profiles, macros, running, chosenId, onChoose, commit, notify }: AutomationPageProps) {
  const chosen = macros.find((item) => item.id === chosenId) ?? macros[0];
  const add = () => {
    const added = newMacro(`macro-${Date.now()}`, freeName(t('Nowe makro'), macros.map((item) => item.name)));
    commit({ macros: [...macros, added] }, { message: t('Dodano makro: {0}', added.name) });
    onChoose(added.id);
  };
  const remove = () => {
    const uses = macroUses(profiles, chosen.id).length;
    commit({ macros: macros.filter((item) => item !== chosen), ...(uses ? { profiles: profiles.map((profile) => withoutMacro(profile, chosen.id)) } : {}) },
      { message: uses ? t('Usunięto makro razem z przypisaniami: {0}', chosen.name) : t('Usunięto makro: {0}', chosen.name) });
  };
  if (!chosen) return (
    <section className="page"><div className="planned"><Workflow size={34} strokeWidth={1.5} /><h1>{t('Makra')}</h1>
      <p>{t('Makro uruchamia kilka akcji po kolei jednym naciśnięciem. Na przykład otwiera program, czeka 3 sekundy i ustawia głośność.')}</p>
      <button className="button primary" onClick={add}><Plus size={18} />{t('Nowe makro')}</button></div></section>
  );
  return (
    <section className="page"><div className="page-content macros">
      <div className="macro-list">
        <h1>{t('Makra')}</h1>
        <nav aria-label={t('Makra')}>
          {macros.map((item) => <button key={item.id} aria-current={item === chosen ? 'true' : undefined} onClick={() => onChoose(item.id)}><span>{item.name}</span>{running.includes(item.id) && <i className="dot busy" title={t('Działa')} />}</button>)}
        </nav>
        <button className="button field-button" onClick={add}><Plus size={18} />{t('Nowe makro')}</button>
      </div>
      <MacroEditor key={chosen.id} macro={chosen} taken={macros.filter((item) => item !== chosen).map((item) => item.name)} profiles={profiles} running={running.includes(chosen.id)} onRemove={remove} notify={notify}
        onChange={(change, options) => commit({ macros: macros.map((item) => item === chosen ? { ...item, ...change } : item) }, options)} />
    </div></section>
  );
}

/** What is wrong with each step. */
function useProblems(steps: MacroStep[]): (string | null)[] {
  const [problems, setProblems] = useState<(string | null)[]>([]);
  useEffect(() => {
    if (!inDesktopApp()) return;
    let current = true;
    checkSteps(steps).then((result) => { if (current) setProblems(result); }, () => {});
    return () => { current = false; };
  }, [steps]);
  return problems;
}

const TRY_DELAY = 3;

type Recording = Extract<MacroStep, { recording: InputEvent[] }>;
const stepKind = (step: MacroStep) => 'wait' in step ? 'wait' : 'recording' in step ? 'recording' : step.action.type;

interface MacroEditorProps {
  macro: Macro;
  /** Names of the other macros. */
  taken: string[];
  profiles: Profile[];
  running: boolean;
  onChange: (change: Partial<Macro>, options?: { message?: string; group?: string }) => void;
  onRemove: () => void;
  notify: (message: string) => void;
}

function MacroEditor({ macro, taken, profiles, running, onChange, onRemove, notify }: MacroEditorProps) {
  const [name, setName] = useState(macro.name);
  // Undo changes the name from outside.
  useEffect(() => setName(macro.name), [macro.name]);
  const problems = useProblems(macro.steps);
  const { steps } = macro;
  const uses = macroUses(profiles, macro.id);
  const places = uses.map(({ profile, control }) => profiles.length > 1 ? `${controlName(control)} (${profile})` : controlName(control));
  const setSteps = (next: MacroStep[], options?: { message?: string; group?: string }) => onChange({ steps: next }, options);
  const setStep = (index: number, step: MacroStep) => setSteps(steps.map((item, at) => at === index ? step : item), { group: `step:${macro.id}:${index}` });
  const rename = () => {
    const wanted = name.trim();
    if (!wanted || wanted === macro.name) { setName(macro.name); return; }
    const free = freeName(wanted, taken);
    setName(free);
    onChange({ name: free });
  };
  const isFull = () => {
    if (steps.length >= STEP_LIMIT) notify(t('Makro mieści najwyżej {0} kroków.', STEP_LIMIT));
    return steps.length >= STEP_LIMIT;
  };
  const add = (type: ActionType | 'wait') => { if (!isFull()) setSteps([...steps, newStep(type)]); };
  /** The step that is recorded now. The number of steps means a new one. */
  const [recorded, setRecorded] = useState<number | null>(null);
  const finishRecording = (raw: unknown) => {
    const events = readEvents(raw);
    const index = recorded!;
    setRecorded(null);
    if (!events?.length) { notify(t('Nic nie nagrano.')); return; }
    const previous = steps[index];
    const next: Recording = { recording: events, gap: previous && 'recording' in previous ? previous.gap : null };
    setSteps(previous ? steps.map((item, at) => at === index ? next : item) : [...steps, next], { message: t('Nagrano krok {0}', index + 1) });
  };
  const run = (action: Promise<void>) => { action.catch((error) => notify(errorText(error))); };
  const canTry = inDesktopApp() && steps.length > 0;
  const types = steps.some((step) => 'recording' in step || ('action' in step && step.action.type === 'keys'));
  /** Seconds to the start. Keys go to the active program, so there has to be time to switch to it. */
  const [countdown, setCountdown] = useState(0);
  const start = useRef(() => {});
  start.current = () => run(tryAction({ type: 'macro', param: macro.id }));
  useEffect(() => {
    if (!countdown) return;
    const timer = setTimeout(() => { setCountdown(countdown - 1); if (countdown === 1) start.current(); }, 1000);
    return () => clearTimeout(timer);
  }, [countdown]);
  const tryMacro = (button: HTMLElement) => {
    if (!types) { start.current(); return; }
    // Played keys must not press this button again.
    button.blur();
    setCountdown(countdown ? 0 : TRY_DELAY);
    if (!countdown) notify(t('Przejdź do programu, w którym chcesz wypróbować makro.'));
  };
  return (
    <div className="macro-editor">
      <div className="macro-head">
        <input className="input" aria-label={t('Nazwa makra')} maxLength={24} value={name} onChange={(event) => setName(event.target.value)} onBlur={rename} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
        {inDesktopApp() && <button className="button field-button" onClick={() => { if (!isFull()) setRecorded(steps.length); }}><Circle className="record" size={16} />{t('Nagraj')}</button>}
        {canTry && (running
          ? <button className="button field-button" onClick={() => run(stopMacro(macro.id))}><Square size={18} />{t('Zatrzymaj')}</button>
          : <button className="button field-button" disabled={problems.some(Boolean)} onClick={(event) => tryMacro(event.currentTarget)}><Play size={18} />{countdown ? t('Za {0} s', countdown) : t('Wypróbuj')}</button>)}
        <button className="icon-button" title={t('Usuń makro')} aria-label={t('Usuń makro')} onClick={onRemove}><Trash2 size={18} /></button>
      </div>
      {recorded !== null && <RecordingDialog onEnd={finishRecording} onError={(error) => { setRecorded(null); notify(errorText(error)); }} />}
      <p className="hint">{places.length ? t('Uruchamia je: {0}', places.join(', ')) : t('Żeby uruchamiać makro przyciskiem, wybierz w Studio akcję Makro.')}</p>

      <h2>{t('Kroki')}</h2>
      {steps.length > 0 && <ol className="group steps">
        {steps.map((step, index) => <StepRow key={`${index}:${stepKind(step)}`} step={step} number={index + 1} last={index === steps.length - 1} problem={problems[index]} profiles={profiles} notify={notify}
          onChange={(next) => setStep(index, next)} onRecord={() => setRecorded(index)} onMove={(by) => setSteps(moveStep(steps, index, by))}
          onRemove={() => setSteps(steps.filter((_, at) => at !== index), { message: t('Usunięto krok {0}', index + 1) })} />)}
      </ol>}
      {!steps.length && <p className="hint">{t('Dodaj pierwszy krok albo nagraj klawisze i kliknięcia. Kroki wykonują się od góry do dołu.')}</p>}
      {steps.some((step) => 'action' in step && step.action.type === 'keys') && <p className="hint field-hint">{t('Skrót klawiszowy trafia do programu, który jest wtedy aktywny.')}</p>}
      {steps.some((step) => 'recording' in step) && <p className="hint field-hint">{t('Nagrane klawisze trafiają do programu, który jest wtedy aktywny, a kliknięcia tam, gdzie jest kursor.')}</p>}

      <h2>{t('Dodaj krok')}</h2>
      <div className="tiles step-tiles">
        <button data-step="wait" onClick={() => add('wait')}><Hourglass size={20} /><span>{t('Czekaj')}</span></button>
        {STEP_ACTIONS.map((type) => <button key={type} data-step={type} onClick={() => add(type)}><ActionIcon action={{ type }} /><span>{actionName(type)}</span></button>)}
      </div>

      <h2>{t('Zachowanie')}</h2>
      <div className="group">
        <Option title={t('Gdy krok się nie uda')} text={t('Zobaczysz komunikat z numerem kroku.')}>
          <Segmented label="" value={macro.onError} options={[['stop', t('Przerwij makro')], ['continue', t('Wykonaj następny')]]} onChange={(onError) => onChange({ onError })} /></Option>
        <Option title={t('Powtarzanie')} text={macro.times === 0 ? t('Zatrzyma je ponowne naciśnięcie albo Ctrl + Shift + F9.') : t('Zatrzyma je też Ctrl + Shift + F9.')}>
          {macro.times > 1 && <NumberField label={t('Ile razy')} unit={t('razy')} value={macro.times} range={TIMES_RANGE} onChange={(times) => onChange({ times }, { group: `times:${macro.id}` })} />}
          <Segmented label="" value={Math.min(macro.times, 2)} options={[[1, t('Raz')], [2, t('Kilka razy')], [0, t('Bez końca')]]} onChange={(mode) => { if (mode !== Math.min(macro.times, 2)) onChange({ times: mode }); }} /></Option>
        {macro.times !== 0 && <Option title={t('Ponowne naciśnięcie w trakcie')} text={t('Makro nigdy nie uruchomi się drugi raz naraz.')}>
          <Segmented label="" value={macro.repeat} options={[['ignore', t('Nic nie robi')], ['stop', t('Zatrzymuje makro')]]} onChange={(repeat) => onChange({ repeat })} /></Option>}
      </div>
    </div>
  );
}

const Option = ({ title, text, children }: { title: string; text: string; children: ReactNode }) => <div className="row"><span>{title}<small>{text}</small></span>{children}</div>;

interface StepRowProps {
  step: MacroStep;
  number: number;
  last: boolean;
  problem?: string | null;
  profiles: Profile[];
  onChange: (step: MacroStep) => void;
  onRecord: () => void;
  onMove: (by: 1 | -1) => void;
  onRemove: () => void;
  notify: (message: string) => void;
}

function StepRow({ step, number, last, problem, profiles, onChange, onRecord, onMove, onRemove, notify }: StepRowProps) {
  const title = 'wait' in step ? t('Czekaj') : 'recording' in step ? t('Nagranie') : actionName(step.action.type);
  const button = (label: string, Icon: typeof ChevronUp, disabled: boolean, onClick: () => void) =>
    <button className="icon-button" title={label} aria-label={`${label}: ${number}. ${title}`} disabled={disabled} onClick={onClick}><Icon size={18} /></button>;
  return (
    <li>
      <div className="step-head"><em>{number}</em>{'wait' in step ? <Hourglass size={20} /> : 'recording' in step ? <Keyboard size={20} /> : <ActionIcon action={step.action} />}<b>{title}</b>
        {button(t('Przesuń wyżej'), ChevronUp, number === 1, () => onMove(-1))}
        {button(t('Przesuń niżej'), ChevronDown, last, () => onMove(1))}
        {button(t('Usuń krok'), Trash2, false, onRemove)}</div>
      {'wait' in step ? <WaitField wait={step.wait} onChange={(wait) => onChange({ wait })} />
        : 'recording' in step ? <RecordingFields step={step} onChange={onChange} onRecord={onRecord} />
        : step.action.type === 'page' ? <PageField target={step.action.param ?? ''} onChange={(param) => onChange({ ...step, action: { ...step.action, param } })} />
          : <ParamField inMacro action={step.action} profiles={profiles} onChange={(param) => onChange({ ...step, action: { ...step.action, param } })} notify={notify} />}
      {'level' in step && <div className="field"><Slider label={t('Poziom')} value={step.level!} onChange={(level) => onChange({ ...step, level })} /></div>}
      {problem && <p className="problem" role="status">{localize(problem)}</p>}
    </li>
  );
}

/** Keeps the text while it is being typed, because `1,` is not a number yet. */
function WaitField({ wait, onChange }: { wait: number; onChange: (wait: number) => void }) {
  const shown = (wait / 1000).toLocaleString(locale(), { useGrouping: false });
  const [text, setText] = useState(shown);
  useEffect(() => setText((current) => readWait(current) === wait ? current : shown), [wait, shown]);
  const wrong = readWait(text) === null;
  return (
    <div className="field"><label className="wait"><input className="input" inputMode="decimal" aria-label={t('Liczba sekund')} aria-invalid={wrong} value={text} onBlur={() => setText(shown)}
      onChange={(event) => { setText(event.target.value); const next = readWait(event.target.value); if (next !== null && next !== wait) onChange(next); }} /><span>{t('sekund')}</span></label>
      {wrong && <p className="problem" role="status">{t('Wpisz czas od {0} do {1} sekund.', WAIT_RANGE.min.toLocaleString(locale()), WAIT_RANGE.max)}</p>}</div>
  );
}

const duration = (ms: number) => ms < 1000 ? `${ms} ms` : `${(ms / 1000).toLocaleString(locale(), { maximumFractionDigits: 2 })} s`;

/** Pressed keys, with the times between them. */
function PressList({ events, times }: { events: InputEvent[]; times: boolean }) {
  return <>{presses(events).map(({ name, gap, count }, index) => <span className="press" key={index}>{times && index > 0 && <small>{duration(gap)}</small>}<kbd>{name}{count > 1 && ` ×${count}`}</kbd></span>)}</>;
}

function RecordingFields({ step, onChange, onRecord }: { step: Recording; onChange: (step: Recording) => void; onRecord: () => void }) {
  return (
    <>
      <div className="field presses" tabIndex={0} aria-label={t('Nagrane klawisze')}><PressList events={step.recording} times={step.gap === null} /></div>
      <div className="field gaps"><Segmented label={t('Odstępy')} value={step.gap === null ? 'recorded' : 'fixed'} options={[['recorded', t('Jak w nagraniu')], ['fixed', t('Stałe')]]} onChange={(mode) => onChange({ ...step, gap: mode === 'recorded' ? null : step.gap ?? DEFAULT_GAP })} />
        {step.gap !== null && <NumberField label={t('Odstęp w milisekundach')} unit="ms" value={step.gap} range={EVENT_GAP} onChange={(gap) => onChange({ ...step, gap })} />}</div>
      <div className="field recorded"><span>{t('Czas: {0}', duration(recordingTime(step.recording, step.gap)))}</span><button className="button field-button" onClick={onRecord}><Circle className="record" size={16} />{t('Nagraj od nowa')}</button></div>
    </>
  );
}

/** Covers the window, so that recorded keys and clicks change nothing in it. */
function RecordingDialog({ onEnd, onError }: { onEnd: (events: unknown) => void; onError: (error: unknown) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const handlers = useRef({ onEnd, onError });
  handlers.current = { onEnd, onError };
  const [events, setEvents] = useState<InputEvent[]>([]);
  useEffect(() => {
    let current = true;
    ref.current?.showModal();
    const area = (): ClickArea => {
      const { left, top, right, bottom } = field.current!.getBoundingClientRect();
      return [left, top, right, bottom].map((edge) => Math.round(edge * devicePixelRatio)) as ClickArea;
    };
    const moved = () => { setRecordingArea(area()).catch(() => {}); };
    const block = (event: Event) => { event.preventDefault(); event.stopImmediatePropagation(); };
    window.addEventListener('keydown', block, true);
    window.addEventListener('keyup', block, true);
    window.addEventListener('contextmenu', block, true);
    window.addEventListener('resize', moved);
    const listening = subscribeRecording((raw) => {
      const next = readEvents([raw]);
      if (current && next) setEvents((all) => [...all, ...next]);
    }, (all) => { if (current) handlers.current.onEnd(all); });
    listening.then(() => { if (current) return startRecording(area()); }).catch((error) => { if (current) handlers.current.onError(error); });
    return () => {
      current = false;
      window.removeEventListener('keydown', block, true);
      window.removeEventListener('keyup', block, true);
      window.removeEventListener('contextmenu', block, true);
      window.removeEventListener('resize', moved);
      listening.then((stops) => stops.forEach((stop) => stop()), () => {});
      stopRecording().catch(() => {});
    };
  }, []);
  // The newest key is always visible.
  useEffect(() => { field.current?.scrollTo(0, field.current.scrollHeight); }, [events]);
  return (
    <dialog className="dialog recording" ref={ref} onCancel={(event) => event.preventDefault()} aria-labelledby="recording-title">
      <h2 id="recording-title"><Circle className="record" size={16} />{t('Nagrywanie trwa')}</h2>
      <p>{t('Naciskaj klawisze, nie musisz przechodzić do innego programu.')}</p>
      <div className="presses live" ref={field} onMouseDown={(event) => event.preventDefault()}>{events.length ? <PressList events={events} times /> : <span className="hint">{t('Tu pojawią się klawisze i przerwy między nimi. Kliknięcia myszy zapisują się tylko w tym polu.')}</span>}</div>
      <p className="hint">{t('Zapisują się wszystkie klawisze, więc nie wpisuj teraz haseł.')}</p>
      <div className="dialog-buttons"><span className="hint">{t('Kończy też Ctrl + Shift + F9')}</span><button className="button primary" onClick={() => { stopRecording().catch(onError); }}><Square size={16} />{t('Zakończ nagrywanie')}</button></div>
    </dialog>
  );
}

/** Keeps the text while it is being typed. */
function NumberField({ label, unit, value, range, onChange }: { label: string; unit: string; value: number; range: { min: number; max: number }; onChange: (value: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText((current) => readWhole(current, range) === value ? current : String(value)), [value, range]);
  return (
    <label className="wait"><input className="input" inputMode="numeric" aria-label={label} title={t('Od {0} do {1}', range.min, range.max)} aria-invalid={readWhole(text, range) === null} value={text} onBlur={() => setText(String(value))}
      onChange={(event) => { setText(event.target.value); const next = readWhole(event.target.value, range); if (next !== null && next !== value) onChange(next); }} /><span>{unit}</span></label>
  );
}

/** Pages of one profile do not exist in another one, so only the targets that every profile has. */
function PageField({ target, onChange }: { target: string; onChange: (target: string) => void }) {
  return (
    <label className="field"><span>{t('Dokąd')}</span><div className="select"><select className="input" value={target} onChange={(event) => onChange(event.target.value)}>
      <option value={ROOT_PAGE}>{t('Główna')}</option>
      {PAGE_TARGETS.map(([id, name]) => <option key={id} value={id}>{t(name)}</option>)}
    </select><ChevronDown size={18} /></div></label>
  );
}
