import { useEffect, useMemo, useRef, useState } from 'react';
import { AppWindow, ChevronDown, FolderOpen, RotateCw, Search } from 'lucide-react';
import { errorText, t } from './i18n';
import { inDesktopApp, listInstalledPrograms, listOpenPrograms, pickPath, type InstalledProgram } from './lib';
import { commandFile, programName } from './model';
import { loadIcon, readyIcon } from './programIcons';

/** For the dialogs that choose a program by its window. */
export const OPEN_PROGRAMS = { title: 'Otwarte teraz', load: listOpenPrograms };

/** Loads the icon once the row can be seen, because reading each of them takes a moment. */
export function ProgramIcon({ source, size = 24 }: { source: string; size?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [picture, setPicture] = useState(() => readyIcon(source));
  useEffect(() => {
    setPicture(readyIcon(source));
    if (!source || readyIcon(source) !== undefined || !inDesktopApp()) return;
    let current = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      void loadIcon(source).then((loaded) => { if (current) setPicture(loaded); });
    });
    observer.observe(ref.current!);
    return () => { current = false; observer.disconnect(); };
  }, [source]);
  return <span className="program-icon" ref={ref} style={{ width: size, height: size }}>{picture ? <img src={picture} width={size} height={size} alt="" /> : <AppWindow size={size - 4} />}</span>;
}

interface ProgramDialogProps {
  /** What the caller needs: a command that starts the program, or its file name in lower case. */
  wanted: 'start' | 'program';
  /** Programs that are shown first, by their file names. The title is Polish. */
  first?: { title: string; load: () => Promise<string[]> };
  /** A file chosen from the disk has no name. */
  onPick: (text: string, name?: string) => void;
  onClose: () => void;
  notify: (message: string) => void;
}

export function ProgramDialog({ wanted, first, onPick, onClose, notify }: ProgramDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [installed, setInstalled] = useState<InstalledProgram[] | null>(null);
  const [active, setActive] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const load = (again: boolean) => {
    setInstalled(null);
    if (!inDesktopApp()) { setInstalled([]); return; }
    listInstalledPrograms(again).then(setInstalled, (error) => { setInstalled([]); notify(errorText(error)); });
  };
  useEffect(() => {
    ref.current?.showModal();
    load(false);
    if (first && inDesktopApp()) first.load().then((programs) => setActive(programs.map((program) => program.toLowerCase())), (error) => notify(errorText(error)));
  }, []);

  const sections = useMemo(() => {
    const known = (installed ?? []).filter((item) => wanted === 'start' || item.program);
    const running = active.map((program): InstalledProgram => known.find((item) => item.program === program) ?? { name: programName(program), start: program, program });
    const text = search.trim().toLowerCase();
    const fits = ({ name, program }: InstalledProgram) => `${name} ${program ?? ''}`.toLowerCase().includes(text);
    return [
      { title: first ? t(first.title) : '', items: running.filter(fits) },
      { title: t('Zainstalowane'), items: known.filter((item) => fits(item) && !running.includes(item)) },
    ].filter(({ items }) => items.length);
  }, [installed, active, search, wanted]);

  const pick = (item: InstalledProgram) => { onPick(wanted === 'start' ? item.start : item.program!, item.name); onClose(); };
  const browse = async () => {
    const program = wanted === 'program' ? await pickProgram(notify) : await pickPath('app').catch((error) => { notify(errorText(error)); return null; });
    if (program) { onPick(program); onClose(); }
  };
  return (
    <dialog className="dialog program-dialog" ref={ref} onClose={onClose} aria-labelledby="program-title">
      <div className="program-head"><h2 id="program-title">{t('Wybierz program')}</h2>
        <button className="icon-button" title={t('Odśwież listę')} aria-label={t('Odśwież listę')} onClick={() => load(true)}><RotateCw size={18} /></button></div>
      <label className="search"><Search size={18} /><input className="input" autoFocus value={search} placeholder={t('Szukaj programu')} aria-label={t('Szukaj programu')} onChange={(event) => setSearch(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Enter' && search.trim() && sections.length) pick(sections[0].items[0]); }} /></label>
      <div className="program-list">
        {sections.map(({ title, items }) => <section key={title}>
          {first && <h3>{title}</h3>}
          {items.map((item) => <button key={`${item.start}/${item.name}`} data-program={item.program ?? item.start} onClick={() => pick(item)}><ProgramIcon source={commandFile(item.start)} size={28} /><span>{item.name}{item.program && <small>{item.program}</small>}</span></button>)}
        </section>)}
        {!installed ? <p className="hint">{t('Szukam programów…')}</p> : !sections.length && <p className="hint">{t('Nie ma takiego programu. Możesz wskazać jego plik.')}</p>}
      </div>
      <div className="dialog-buttons"><button className="button field-button" onClick={() => void browse()}><FolderOpen size={18} />{t('Wybierz plik')}</button><button className="button field-button" onClick={onClose}>{t('Anuluj')}</button></div>
    </dialog>
  );
}

/** File name of a program chosen in the system dialog. A shortcut has another name than the program that it starts. */
async function pickProgram(notify: (message: string) => void): Promise<string | null> {
  try {
    const name = (await pickPath('appVolume'))?.split('\\').pop()!.toLowerCase();
    if (!name) return null;
    if (name.endsWith('.exe')) return name;
    notify(t('Wybierz plik programu z końcówką .exe.'));
  } catch (error) { notify(errorText(error)); }
  return null;
}

/** Shows the chosen program and opens the list. The value is a file name. */
export function ProgramSelect({ value, name, first, onChange, notify }: { value: string; name?: string; first: ProgramDialogProps['first']; onChange: ProgramDialogProps['onPick']; notify: (message: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="input program-select" data-field="program" aria-label={t('Program')} onClick={() => setOpen(true)}>
        {value ? <><ProgramIcon source={value} size={22} /><span>{name ?? programName(value)}</span></> : <span className="hint">{t('Wybierz program')}</span>}<ChevronDown size={18} />
      </button>
      {open && <ProgramDialog wanted="program" first={first} onPick={onChange} onClose={() => setOpen(false)} notify={notify} />}
    </>
  );
}
