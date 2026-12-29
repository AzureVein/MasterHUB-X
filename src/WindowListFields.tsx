import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { t } from './i18n';
import { programName } from './model';
import { OPEN_PROGRAMS, ProgramDialog, ProgramIcon } from './ProgramPicker';
import { changeLocal } from './storage';
import { Segmented } from './ui';
import { useLocal } from './useLocal';

/** Which windows are on the keys, the same for every key with this function. */
export function WindowListFields({ notify }: { notify: (message: string) => void }) {
  const { windows: { only, programs } } = useLocal();
  const [choosing, setChoosing] = useState(false);
  const save = (part: Partial<{ only: boolean; programs: string[] }>) => changeLocal({ windows: { only, programs, ...part } });
  const add = (program: string) => { const file = program.toLowerCase(); if (!programs.includes(file)) save({ programs: [...programs, file] }); };
  return (
    <div className="field" data-field="window-list"><span>{t('Które okna')}</span>
      <Segmented label="" value={only ? 1 : 0} options={[[0, t('Wszystkie oprócz')], [1, t('Tylko te')]]} onChange={(value) => save({ only: value === 1 })} />
      {programs.length > 0 && <div className="group-chips">{programs.map((program) => <button key={program} className="chip" aria-pressed title={t('Usuń z listy')} aria-label={`${t('Usuń z listy')}: ${programName(program)}`} onClick={() => save({ programs: programs.filter((item) => item !== program) })}><ProgramIcon source={program} size={18} />{programName(program)}<X size={14} /></button>)}</div>}
      <button className="button field-button" data-field="add-window-program" onClick={() => setChoosing(true)}><Plus size={18} />{t('Dodaj program')}</button>
      {choosing && <ProgramDialog wanted="program" first={OPEN_PROGRAMS} onPick={add} onClose={() => setChoosing(false)} notify={notify} />}
      <p className="hint field-hint">{t(only && !programs.length ? 'Lista jest pusta, więc widać wszystkie okna.' : 'Ta lista działa na każdym przycisku z otwartymi oknami.')}</p></div>
  );
}
