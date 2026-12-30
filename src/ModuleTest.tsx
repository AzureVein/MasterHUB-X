import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, RotateCcw, SkipForward } from 'lucide-react';
import { errorText, t } from './i18n';
import { setModuleTest, subscribeControls } from './lib';
import { moduleTitle } from './model';
import { moduleWith } from './units';
import { answered, instruction, silentNames, testFaces, trialId, trialsOf } from './trials';
import { Stage, type StageProps } from './Stage';

interface ModuleTestProps {
  stage: StageProps;
  onClose: () => void;
  notify: (message: string) => void;
}

/** Asks for every element one after another and tells which ones do not answer. The actions do not run meanwhile. */
export function ModuleTest({ stage, onClose, notify }: ModuleTestProps) {
  const { hardware, screens } = stage;
  const modules = hardware.phase === 'on' ? hardware.devices.filter(({ id, connected }) => connected && id !== 'base').map(({ id }) => id) : [];
  const trials = trialsOf(modules);
  const [works, setWorks] = useState<ReadonlySet<string>>(new Set());
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const listening = useRef(false);
  const where = useRef(stage.locate);
  where.current = stage.locate;
  const shownHub = useRef(stage.focus);
  shownHub.current = stage.focus;
  useEffect(() => {
    setModuleTest(true).catch((error) => notify(errorText(error)));
    const stop = subscribeControls((event) => {
      const trial = listening.current ? answered(event) : undefined;
      const place = trial && where.current(trial.control);
      if (!trial || !place || place.hub !== shownHub.current) return;
      const id = trialId({ ...trial, control: place.control });
      setWorks((old) => old.has(id) ? old : new Set(old).add(id));
      setSkipped((old) => old.has(id) ? new Set([...old].filter((item) => item !== id)) : old);
    });
    return () => { void setModuleTest(false).catch(() => {}); void stop.then((unlisten) => unlisten(), () => {}); };
  }, [notify]);
  useEffect(() => { listening.current = true; return () => { listening.current = false; }; }, []);

  const left = trials.filter((trial) => !works.has(trialId(trial)) && !skipped.has(trialId(trial)));
  const current = left[0];
  const silent = trials.filter((trial) => skipped.has(trialId(trial)));
  const answering = trials.filter((trial) => works.has(trialId(trial))).length;
  const finished = (control: string) => trials.filter((trial) => trial.control === control).every((trial) => works.has(trialId(trial)));
  const skip = (module?: string) => setSkipped((old) => new Set([...old, ...(module ? left.filter(({ control }) => moduleWith(control) === module) : [current]).map(trialId)]));
  const again = () => { setWorks(new Set()); setSkipped(new Set()); };
  const done = new Set(trials.map(({ control }) => control).filter(finished));
  // The modules and the preview show the same.
  const faces = testFaces(screens, current?.control, done, modules.length ? modules : undefined);
  const signature = JSON.stringify([current?.control, [...done]]);
  const { onFaces } = stage;
  useEffect(() => { onFaces?.(faces); }, [signature, onFaces]);
  useEffect(() => () => onFaces?.(undefined), [onFaces]);

  return (
    <div className="split">
      <Stage {...stage} selected={current?.control ?? null} onSelect={() => {}} />
      <aside className="side module-test" aria-label={t('Test modułów')}>
        <header className="side-head edit"><button className="icon-button" data-field="close-test" title={t('Wróć do ustawień')} aria-label={t('Wróć do ustawień')} onClick={onClose}><ArrowLeft size={18} /></button><h2>{t('Test modułów')}</h2></header>
        <div className="side-scroll">
          {!trials.length ? <p className="hint">{t('Żaden moduł nie jest połączony. Połącz sprzęt i wróć tutaj.')}</p> : <>
            <section className="part" aria-live="polite">
              {current ? <><small className="hint">{moduleTitle(moduleWith(current.control))}</small><h1 data-field="instruction">{instruction(current)}</h1>
                <p className="hint">{t('Program przejdzie dalej, gdy element odpowie. Kolejność nie ma znaczenia, a akcje przycisków teraz nie działają.')}</p>
                <div className="field-row"><button className="button" data-field="skip" onClick={() => skip()}><SkipForward size={18} />{t('Nie działa')}</button>
                  <button className="button quiet" data-field="skip-module" onClick={() => skip(moduleWith(current.control))}>{t('Pomiń ten moduł')}</button></div></>
                : <><h1 data-field="result">{silent.length ? t('Bez odpowiedzi: {0}', silent.length) : t('Wszystko działa')}</h1>
                  <p className="hint">{silent.length ? t('Podłącz moduł ponownie i powtórz test. Gdy ten sam element dalej nie odpowiada, najpewniej jest uszkodzony.') : t('Każdy element odpowiedział. Sprawdź jeszcze, czy na każdym przycisku widać numer.')}</p></>}
              <progress value={trials.length - left.length} max={trials.length} aria-label={t('Postęp testu')} />
              <small className="hint">{t('Odpowiedziało {0} z {1}', answering, trials.length)}</small>
            </section>
            {modules.map((id) => { const own = trialsOf([id]); const count = own.filter((trial) => works.has(trialId(trial))).length; return <div className="line" key={id} data-module-result={id}><span>{moduleTitle(id)}</span><small className="hint">{count === own.length ? <Check size={18} aria-label={t('Działa')} /> : `${count} / ${own.length}`}</small></div>; })}
            {silent.length > 0 && <section className="part"><h2>{t('Nie odpowiedziały')}</h2><ul className="plain-list">{silentNames(silent, trials).map((name) => <li key={name}>{name}</li>)}</ul></section>}
          </>}
        </div>
        <footer className="side-foot"><span className="spacer" /><button className="button" data-field="test-again" disabled={!works.size && !skipped.size} onClick={again}><RotateCcw size={18} />{t('Od nowa')}</button>
          <button className="button primary" onClick={onClose}>{t('Gotowe')}</button></footer>
      </aside>
    </div>
  );
}
