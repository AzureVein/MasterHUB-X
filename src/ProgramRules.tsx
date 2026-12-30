import { useState } from 'react';
import { ChevronDown, PanelTop, Phone, Plus, Trash2 } from 'lucide-react';
import { t } from './i18n';
import { ROOT_PAGE, pageName, pagePath } from './keyPages';
import { OPEN_PROGRAMS, ProgramDialog, ProgramIcon } from './ProgramPicker';
import { CALL, TITLE_LIMIT, listRules, removeRule, ruleName, sameKey, setRule, titleKey, titleOf, type ProgramRule } from './programProfiles';
import type { Profile } from './types';
import { Switch } from './ui';

interface ProgramRulesProps {
  auto: boolean;
  onAuto: (on: boolean) => void;
  profiles: Profile[];
  activeId: string;
  onChange: (profiles: Profile[], message?: string) => void;
  notify: (message: string) => void;
}

/** Programs that activate a profile or open a page of the keys. */
export function ProgramRules({ auto, onAuto, profiles, activeId, onChange, notify }: ProgramRulesProps) {
  const [choosing, setChoosing] = useState(false);
  const rules = listRules(profiles);
  const isUsed = (program: string) => rules.some((rule) => sameKey(rule.program, program));
  const set = (rule: ProgramRule) => onChange(setRule(profiles, rule));
  const add = (program: string) => {
    if (isUsed(program)) notify(t('To jest już na liście.'));
    else set({ program, profileId: activeId });
  };
  const [title, setTitle] = useState('');
  const addTitle = () => { if (title.trim()) add(titleKey(title)); setTitle(''); };
  return (
    <div className="work"><div className="work-content program-rules">
      <div className="work-head"><p className="hint">{profiles.some((item) => item.isDefault) ? t('Gdy przejdziesz do programu z listy, włączy się wybrany profil i strona przycisków. Gdy przejdziesz do innego, wróci profil domyślny.') : t('Gdy przejdziesz do programu z listy, włączy się wybrany profil i strona przycisków. Gdy przejdziesz do innego, wróci to, co było wcześniej.')}</p>
        <button className="button primary" data-field="add-program" onClick={() => setChoosing(true)}><Plus size={18} />{t('Dodaj program')}</button></div>
      {rules.length > 0 && <div className="setting" data-field="auto-profiles"><span>{t('Zmieniaj profil razem z programem')}{!auto && <small className="hint"> {t('Wstrzymane. Lista zostaje.')}</small>}</span><Switch label={t('Zmieniaj profil razem z programem')} checked={auto} onChange={onAuto} /></div>}
      {rules.length > 0 && <div className="group">
        {rules.map((rule) => <Rule key={rule.program} rule={rule} profiles={profiles} onChange={set}
          onRemove={() => onChange(removeRule(profiles, rule.program), t('Usunięto z listy: {0}', ruleName(rule.program)))} />)}
      </div>}
      {choosing && <ProgramDialog wanted="program" first={OPEN_PROGRAMS} onPick={add} onClose={() => setChoosing(false)} notify={notify} />}
      {!isUsed(CALL) && <div className="line" data-field="call-rule"><span>{t('Profil na czas rozmowy')}<small className="hint">{t('Włączy się, gdy zacznie się rozmowa w dowolnym programie, i ustąpi po jej końcu.')}</small></span><button className="button" onClick={() => add(CALL)}><Phone size={18} />{t('Dodaj')}</button></div>}
      <form className="field" onSubmit={(event) => { event.preventDefault(); addTitle(); }}><span>{t('Dodaj stronę internetową lub okno')}</span><div className="field-row">
        <input className="input" data-field="title-rule" aria-label={t('Fragment tytułu okna')} maxLength={TITLE_LIMIT} value={title} placeholder={t('np. YouTube')} onChange={(event) => setTitle(event.target.value)} />
        <button className="button field-button" disabled={!title.trim()}><Plus size={18} />{t('Dodaj')}</button>
      </div><p className="hint field-hint">{t('Wpisz fragment tytułu okna. W przeglądarce tytułem okna jest nazwa otwartej strony.')}</p></form>
    </div></div>
  );
}

function Rule({ rule, profiles, onChange, onRemove }: { rule: ProgramRule; profiles: Profile[]; onChange: (rule: ProgramRule) => void; onRemove: () => void }) {
  const { program, profileId, page } = rule;
  const title = titleOf(program);
  const name = ruleName(program);
  const profile = profiles.find(({ id }) => id === profileId)!;
  const path = (id: string) => pagePath(profile, id).map((item) => pageName(profile, item) || t('Folder')).join(' › ');
  return (
    <div className="row" data-program={program}>
      {program === CALL ? <Phone size={20} /> : title === null ? <ProgramIcon source={program} /> : <PanelTop size={20} />}
      <span>{title ?? name}<small>{program === CALL ? t('w dowolnym programie') : title === null ? program : t('w tytule okna')}</small></span>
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
