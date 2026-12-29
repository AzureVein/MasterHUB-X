import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { ChevronDown, LayoutDashboard, RefreshCw, X } from 'lucide-react';
import { errorText, t } from './i18n';
import { countScreens, getStill, inDesktopApp, listOpenPrograms, rememberWindows } from './lib';
import { programName } from './model';
import { ProgramSelect } from './ProgramPicker';
import type { Action } from './types';
import { FULL, OTHERS, STILL_TIMES, WHOLE, between, isScreen, keptWindow, partText, programOfWindow, readPart, readSet, setText, type Area } from './windows';

interface Props { action: Action; onChange: (text: string, name?: string) => void; notify: (message: string) => void }

const OPEN_PROGRAMS = { title: 'Mają teraz okno', load: listOpenPrograms };

export const WindowField = ({ action, onChange, notify }: Props) => (
  <div className="field"><span>Program</span><ProgramSelect value={programOfWindow(action.param) ?? ''} name={action.name} first={OPEN_PROGRAMS} onChange={onChange} notify={notify} /></div>
);

/** The windows as they are now, kept by their programs and places. */
export function WindowSetFields({ action, onChange, notify }: Props) {
  const set = readSet(action.param);
  const remember = () => rememberWindows().then((lines) => {
    if (lines.length) onChange(setText({ ...set, lines })); else notify(t('Na ekranie nie ma teraz żadnego okna innego programu.'));
  }, (error) => notify(errorText(error)));
  return (
    <>
      <div className="field"><span>{t('Okna w zestawie')}</span>
        {set.lines.length > 0 && <ul className="kept-windows">{set.lines.map((line, index) => {
          const { program, screen } = keptWindow(line);
          return <li key={index}><span>{programName(program)}<small>{t('Ekran {0}', screen)}</small></span>
            <button className="icon-button" title={t('Usuń z zestawu')} aria-label={t('Usuń z zestawu')} onClick={() => onChange(setText({ ...set, lines: set.lines.filter((_, other) => other !== index) }))}><X size={16} /></button></li>;
        })}</ul>}
        {inDesktopApp() && <button className="button field-button" data-field="remember" onClick={() => void remember()}><LayoutDashboard size={18} />{set.lines.length ? t('Zapamiętaj od nowa') : t('Zapamiętaj obecne okna')}</button>}
        <p className="hint field-hint">{t('Zapisuje programy i miejsca okien, bez ich tytułów i zawartości. Zamknięte programy uruchomią się same.')}</p></div>
      <label className="field"><span>{t('Pozostałe okna')}</span><div className="select"><select className="input" value={set.others} onChange={(event) => onChange(setText({ ...set, others: event.target.value }))}>
        {OTHERS.map((name) => <option key={name} value={name}>{t(name)}</option>)}
      </select><ChevronDown size={18} /></div></label>
    </>
  );
}

const PROGRAM = 'program';

/** A part drawn on a picture of the screen or of a window. */
export function ScreenPartFields({ action, onChange, notify }: Props) {
  const part = readPart(action.param);
  const [screens, setScreens] = useState(1);
  const [byProgram, setByProgram] = useState(part.source !== '' && !isScreen(part.source));
  const [still, setStill] = useState<string>();
  const [problem, setProblem] = useState('');
  const [drawn, setDrawn] = useState<Area | null>(null);
  const start = useRef<[number, number] | null>(null);
  const { source } = part;
  useEffect(() => { if (inDesktopApp()) countScreens().then(setScreens, () => {}); }, []);
  const last = useRef(0);
  const load = useCallback(() => {
    last.current += 1;
    const mine = last.current;
    setProblem('');
    if (!source || !inDesktopApp()) { setStill(undefined); return; }
    getStill(source).then((file) => { if (mine === last.current) setStill(URL.createObjectURL(new Blob([file], { type: 'image/bmp' }))); },
      (error) => { if (mine === last.current) { setStill(undefined); setProblem(errorText(error)); } });
  }, [source]);
  useEffect(() => { load(); return () => { last.current += 1; }; }, [load]);
  useEffect(() => () => { if (still) URL.revokeObjectURL(still); }, [still]);
  const point = (event: PointerEvent<HTMLDivElement>): [number, number] => {
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    return [(event.clientX - left) / width, (event.clientY - top) / height];
  };
  const [x, y, width, height] = drawn ?? part.area;
  const percent = (value: number) => `${value / WHOLE * 100}%`;
  return (
    <>
      <label className="field"><span>{t('Skąd')}</span><div className="select"><select className="input" data-field="part-source" value={byProgram ? PROGRAM : source} onChange={(event) => {
        const next = event.target.value;
        setByProgram(next === PROGRAM);
        onChange(next === PROGRAM || !next ? '' : partText({ ...part, source: next, area: FULL }));
      }}>
        <option value="">{t('Wybierz')}</option>
        {Array.from({ length: Math.max(screens, isScreen(source) ? Number(source) : 0) }, (_, index) => <option key={index} value={String(index + 1)}>{t('Ekran {0}', index + 1)}</option>)}
        <option value={PROGRAM}>{t('Okno programu')}</option>
      </select><ChevronDown size={18} /></div></label>
      {byProgram && <div className="field"><span>Program</span><ProgramSelect value={source} name={action.name} first={OPEN_PROGRAMS} onChange={(program, name) => onChange(partText({ ...part, source: program, area: FULL }), name)} notify={notify} /></div>}
      {source && <div className="field"><span>{t('Fragment')}</span>
        {still && <div className="part-picker" data-field="part" onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); start.current = point(event); }}
          onPointerMove={(event) => { if (start.current) setDrawn(between(start.current, point(event))); }}
          onPointerUp={(event) => {
            const area = start.current && between(start.current, point(event));
            start.current = null;
            setDrawn(null);
            if (area) onChange(partText({ ...part, area }), action.name);
          }} onPointerCancel={() => { start.current = null; setDrawn(null); }}>
          <img src={still} alt="" draggable={false} /><i style={{ left: percent(x), top: percent(y), width: percent(width), height: percent(height) }} />
        </div>}
        {problem && <p className="problem" role="status">{problem}</p>}
        <label className="field"><span>{t('Mrugaj, gdy obraz stoi')}</span><div className="select"><select className="input" data-field="part-still" value={part.still} onChange={(event) => onChange(partText({ ...part, still: Number(event.target.value) }), action.name)}>
          {STILL_TIMES.map((time) => <option key={time} value={time}>{time === 0 ? t('Nigdy') : time < 60 ? t('Po {0} s', time) : t('Po {0} min', time / 60)}</option>)}
        </select><ChevronDown size={18} /></div></label>
        <button className="button field-button" onClick={load}><RefreshCw size={18} />{t('Odśwież obraz')}</button>
        <p className="hint field-hint">{t('Zaznacz myszą fragment na obrazie. Na przycisku najczytelniejszy jest mały, prawie kwadratowy. Obraz nigdzie się nie zapisuje.')}</p></div>}
    </>
  );
}
