import { useEffect, useState } from 'react';
import { AppWindow, ChevronDown, FolderOpen, Trash2 } from 'lucide-react';
import { pickProgram } from './ActionFields';
import { errorText, t } from './i18n';
import { ROOT_PAGE, pageName, pagePath } from './keyPages';
import { inDesktopApp, listOpenPrograms } from './lib';
import { programName } from './model';
import { listRules, removeRule, setRule, type ProgramRule } from './programProfiles';
import type { Profile } from './types';

interface ProgramRulesProps {
  profiles: Profile[];
  activeId: string;
  onChange: (profiles: Profile[], message?: string) => void;
  notify: (message: string) => void;
}

/** Programs that activate a profile or open a page of the keys. */
export function ProgramRules({ profiles, activeId, onChange, notify }: ProgramRulesProps) {
  const [open, setOpen] = useState<string[]>([]);
  const refresh = () => { if (inDesktopApp()) listOpenPrograms().then(setOpen, (error) => notify(errorText(error))); };
  useEffect(refresh, []);
  const rules = listRules(profiles);
  const isUsed = (program: string) => rules.some((rule) => rule.program === program);
  const set = (rule: ProgramRule) => onChange(setRule(profiles, rule));
  const add = (program: string | null) => {
    if (!program) return;
    if (isUsed(program)) notify(t('Ten program jest już na liście.'));
    else set({ program, profileId: activeId });
  };
  return (
    <div className="program-rules">
      <p className="hint">{t('Gdy przejdziesz do programu z listy, włączy się wybrany profil i strona przycisków. Gdy przejdziesz do innego, wróci to, co było wcześniej.')}</p>
      {rules.length > 0 && <div className="group">
        {rules.map((rule) => <Rule key={rule.program} rule={rule} profiles={profiles} onChange={set}
          onRemove={() => onChange(removeRule(profiles, rule.program), t('Usunięto z listy: {0}', programName(rule.program)))} />)}
      </div>}
      <div className="field"><span>{t('Dodaj program')}</span><div className="field-row">
        <div className="select"><select className="input" aria-label={t('Dodaj program')} value="" onFocus={refresh} onChange={(event) => add(event.target.value)}>
          <option value="">{t('Wybierz z otwartych programów')}</option>
          {open.filter((program) => !isUsed(program)).map((program) => <option key={program} value={program}>{programName(program)}</option>)}
        </select><ChevronDown size={18} /></div>
        {inDesktopApp() && <button className="button field-button" onClick={() => void pickProgram(notify).then(add)}><FolderOpen size={18} />{t('Wybierz plik')}</button>}
      </div></div>
    </div>
  );
}

function Rule({ rule, profiles, onChange, onRemove }: { rule: ProgramRule; profiles: Profile[]; onChange: (rule: ProgramRule) => void; onRemove: () => void }) {
  const { program, profileId, page } = rule;
  const name = programName(program);
  const profile = profiles.find(({ id }) => id === profileId)!;
  const path = (id: string) => pagePath(profile, id).map((item) => pageName(profile, item) || t('Folder')).join(' › ');
  return (
    <div className="row" data-program={program}>
      <AppWindow size={20} />
      <span>{name}<small>{program}</small></span>
      <label>{t('Profil')}<div className="select"><select className="input" aria-label={`${t('Profil')}: ${name}`} value={profileId} onChange={(event) => onChange({ program, profileId: event.target.value })}>
        {profiles.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select><ChevronDown size={18} /></div></label>
      <label>{t('Strona przycisków')}<div className="select"><select className="input" aria-label={`${t('Strona przycisków')}: ${name}`} value={page ?? ''} onChange={(event) => onChange({ program, profileId, page: event.target.value || undefined })}>
        <option value="">{t('Dowolna')}</option>
        {[ROOT_PAGE, ...profile.pages.map(({ id }) => id)].map((id) => <option key={id} value={id}>{path(id)}</option>)}
      </select><ChevronDown size={18} /></div></label>
      <button className="icon-button" title={t('Usuń')} aria-label={`${t('Usuń')}: ${name}`} onClick={onRemove}><Trash2 size={18} /></button>
    </div>
  );
}
