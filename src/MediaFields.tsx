import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { t } from './i18n';
import { LEAST_RANGE, PAGE_KINDS, type MediaChoice } from './mediaChoice';
import { programName } from './model';
import { OPEN_PROGRAMS, ProgramDialog, ProgramIcon } from './ProgramPicker';
import { Slider, Switch } from './ui';

/** What the screens treat as a song. */
export function MediaFields({ media, onChange, notify }: { media: MediaChoice; onChange: (media: MediaChoice) => void; notify: (message: string) => void }) {
  const [choosing, setChoosing] = useState(false);
  const add = (program: string) => { const file = program.toLowerCase(); if (!media.programs.includes(file)) onChange({ ...media, programs: [...media.programs, file] }); };
  return (
    <div data-field="media">
      {PAGE_KINDS.map(([id, name, detail]) => <div className="row" key={id}><span>{t(name)}{detail && <small>{t(detail)}</small>}</span>
        <Switch label={t(name)} checked={media.pages[id]} onChange={(on) => onChange({ ...media, pages: { ...media.pages, [id]: on } })} /></div>)}
      <div className="row"><span>{t('Inne programy')}<small>{t('Odtwarzacze filmów, gry i pozostałe')}</small></span><Switch label={t('Inne programy')} checked={media.others} onChange={(others) => onChange({ ...media, others })} /></div>
      <div className="field"><span>{t('Zawsze pokazuj te programy')}</span>
        {media.programs.length > 0 && <div className="group-chips">{media.programs.map((program) => <button key={program} className="chip" aria-pressed title={t('Usuń z listy')} aria-label={`${t('Usuń z listy')}: ${programName(program)}`} onClick={() => onChange({ ...media, programs: media.programs.filter((other) => other !== program) })}><ProgramIcon source={program} size={18} />{programName(program)}<X size={14} /></button>)}</div>}
        <button className="button field-button" data-field="add-media-program" onClick={() => setChoosing(true)}><Plus size={18} />{t('Dodaj program')}</button></div>
      <div className="field" data-field="media-least"><span>{t('Najkrótsze nagranie')}</span>
        <Slider label="" name={t('Najkrótsze nagranie')} {...LEAST_RANGE} step={5} unit=" s" value={media.least} onChange={(least) => onChange({ ...media, least })} />
        <p className="hint field-hint">{t('Krótsze rolki i reklamy są pomijane. Nie dotyczy programów muzycznych.')}</p></div>
      {choosing && <ProgramDialog wanted="program" first={OPEN_PROGRAMS} onPick={add} onClose={() => setChoosing(false)} notify={notify} />}
    </div>
  );
}
