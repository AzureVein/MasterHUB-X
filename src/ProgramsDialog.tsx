import { useEffect, useRef, useState } from 'react';
import { ChevronDown, FolderOpen, Trash2 } from 'lucide-react';
import { pickProgram } from './ActionFields';
import { errorText, t } from './i18n';
import { inDesktopApp, listOpenPrograms } from './lib';
import { programName } from './model';
import type { Profile } from './types';

interface ProgramsDialogProps {
  profile: Profile;
  profiles: Profile[];
  onChange: (programs: string[]) => void;
  onClose: () => void;
  notify: (message: string) => void;
}

/** Programs that activate the profile. */
export function ProgramsDialog({ profile, profiles, onChange, onClose, notify }: ProgramsDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  const [open, setOpen] = useState<string[]>([]);
  const refresh = () => { if (inDesktopApp()) listOpenPrograms().then(setOpen, (error) => notify(errorText(error))); };
  useEffect(refresh, []);
  const { programs } = profile;
  const add = (program: string | null) => { if (program && !programs.includes(program)) onChange([...programs, program]); };
  const ownerOf = (program: string) => profiles.find((item) => item.id !== profile.id && item.programs.includes(program))?.name;
  return (
    <dialog className="dialog" ref={ref} onClose={onClose} aria-labelledby="programs-title">
      <h2 id="programs-title">{t('Włączaj profil {0} przy programie', profile.name)}</h2>
      <p className="hint">{t('Profil włączy się, gdy przejdziesz do jednego z tych programów. Gdy przejdziesz do innego, wróci poprzedni profil.')}</p>
      {programs.length > 0 && <div className="group programs">
        {programs.map((program) => <div className="row" key={program}><span>{programName(program)}<small>{program}</small></span>
          <button className="icon-button" title={t('Usuń')} aria-label={`${t('Usuń')}: ${programName(program)}`} onClick={() => onChange(programs.filter((item) => item !== program))}><Trash2 size={18} /></button></div>)}
      </div>}
      <div className="field"><span>{t('Dodaj program')}</span><div className="field-row">
        <div className="select"><select className="input" aria-label={t('Dodaj program')} value="" onFocus={refresh} onChange={(event) => add(event.target.value)}>
          <option value="">{t('Wybierz z otwartych programów')}</option>
          {open.filter((program) => !programs.includes(program)).map((program) => {
            const owner = ownerOf(program);
            return <option key={program} value={program}>{owner ? t('{0} (teraz w profilu {1})', programName(program), owner) : programName(program)}</option>;
          })}
        </select><ChevronDown size={18} /></div>
        {inDesktopApp() && <button className="button field-button" title={t('Wybierz plik programu')} aria-label={t('Wybierz plik programu')} onClick={() => void pickProgram(notify).then(add)}><FolderOpen size={18} /></button>}
      </div></div>
      <div className="dialog-buttons"><button className="button primary" onClick={onClose}>{t('Gotowe')}</button></div>
    </dialog>
  );
}
