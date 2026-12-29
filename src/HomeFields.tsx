import { useContext, useEffect, useRef, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { HOME_SWITCH, entityName, homeGroups, homeParts } from './home';
import { t } from './i18n';
import { ActionIcon } from './icons';
import { getHomeEntities, inDesktopApp } from './lib';
import { ACTIONS } from './model';
import type { Action } from './types';
import { HomeContext } from './useHome';

/** A large home has thousands of entities. */
const ROWS = 200;

interface FieldsProps { action: Action; onChange: (text: string, name?: string) => void }

export function EntityDialog({ action, onPick, onClose }: { action: Action; onPick: (id: string, name: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { entities } = useContext(HomeContext);
  const [search, setSearch] = useState('');
  useEffect(() => {
    ref.current?.showModal();
    // Something may have been added since the connection. The new list comes by itself.
    if (inDesktopApp()) getHomeEntities().catch(() => {});
  }, []);
  let left = ROWS;
  const groups = homeGroups(entities, action.type, search);
  const shown = groups.map(({ title, items }) => { const part = items.slice(0, left); left -= part.length; return { title, items: part }; }).filter(({ items }) => items.length);
  const cut = groups.reduce((sum, { items }) => sum + items.length, 0) > ROWS;
  const pick = ({ id, name }: { id: string; name: string }) => { onPick(id, name); onClose(); };
  return (
    <dialog className="dialog program-dialog" ref={ref} onClose={onClose} aria-labelledby="entity-title">
      <div className="program-head"><h2 id="entity-title">{t('Wybierz z Home Assistant')}</h2></div>
      <label className="search"><Search size={18} /><input className="input" autoFocus value={search} placeholder={t('Szukaj po nazwie')} aria-label={t('Szukaj po nazwie')} onChange={(event) => setSearch(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Enter' && search.trim() && shown.length) pick(shown[0].items[0]); }} /></label>
      <div className="program-list">
        {shown.map(({ title, items }) => <section key={title}><h3>{title}</h3>
          {items.map((item) => <button key={item.id} data-entity={item.id} onClick={() => pick(item)}><span className="program-icon"><ActionIcon action={{ type: action.type, param: item.id }} /></span><span>{item.name}<small>{item.id}</small></span></button>)}
        </section>)}
        {!shown.length && <p className="hint">{t('Nie ma tu niczego pasującego.')}</p>}
        {cut && <p className="hint">{t('Wpisz część nazwy, żeby zobaczyć resztę.')}</p>}
      </div>
      <div className="dialog-buttons"><button className="button field-button" onClick={onClose}>{t('Anuluj')}</button></div>
    </dialog>
  );
}

/** A device for a condition, chosen from the list or typed while there is no connection. */
export function EntityField({ entity, name, onChange }: { entity: string; name?: string; onChange: (entity: string, name?: string) => void }) {
  const { phase, devices } = useContext(HomeContext);
  const [open, setOpen] = useState(false);
  const action: Action = { type: 'haShow', param: entity };
  const label = t('Urządzenie');
  return (
    <div className="field"><span>{label}</span>
      {phase === 'connected' ? <button className="input program-select" data-field="when-entity" aria-label={label} onClick={() => setOpen(true)}>
        {entity ? <><ActionIcon action={action} /><span>{name || devices[entity]?.name || entityName(entity)}</span></> : <span className="hint">{t('Wybierz z listy')}</span>}<ChevronDown size={18} />
      </button> : <input className="input" data-field="when-entity-id" aria-label={label} spellCheck={false} defaultValue={entity} placeholder={t('np. light.biurko')} onBlur={(event) => onChange(event.target.value.trim())} />}
      {phase !== 'connected' && <p className="hint field-hint">{t('Po połączeniu z Home Assistant wybierzesz nazwę z listy.')}</p>}
      {open && <EntityDialog action={action} onPick={onChange} onClose={() => setOpen(false)} />}</div>
  );
}

function ServiceFields({ action, onChange }: FieldsProps) {
  const [name, data] = homeParts(action.param);
  const { phase } = useContext(HomeContext);
  return (
    <>
      <label className="field"><span>{t('Nazwa akcji')}</span><input className="input" data-field="service" spellCheck={false} value={name} placeholder={t('np. climate.set_temperature')} onChange={(event) => onChange([event.target.value.trim(), data].join('\n'))} /></label>
      <label className="field"><span>{t('Dane (JSON)')}</span><textarea className="input" data-field="service-data" rows={4} spellCheck={false} value={data} placeholder={'{ "entity_id": "climate.salon", "temperature": 21 }'} onChange={(event) => onChange([name, event.target.value].join('\n'))} /></label>
      {phase !== 'connected' ? null : <p className="hint">{t('Nazwy i dane akcji znajdziesz w Home Assistant, w Narzędziach deweloperskich, w części Akcje.')}</p>}
    </>
  );
}

/** The device of a Home Assistant action, and what to do with it. Without the connection its id can be typed. */
export function HomeFields({ action, onChange }: FieldsProps) {
  const { phase, devices } = useContext(HomeContext);
  const [open, setOpen] = useState(false);
  if (action.type === 'haService') return <ServiceFields action={action} onChange={onChange} />;
  const [id, change] = homeParts(action.param);
  const text = (entity: string, option = change) => action.type === 'haSwitch' && option ? `${entity}\n${option}` : entity;
  const label = t(ACTIONS[action.type].param!.label);
  const connected = phase === 'connected';
  return (
    <>
      <div className="field"><span>{label}</span>
        {connected ? <button className="input program-select" data-field="entity" aria-label={label} onClick={() => setOpen(true)}>
          {id ? <><ActionIcon action={{ type: action.type, param: id }} /><span>{action.name || devices[id]?.name || entityName(id)}</span></> : <span className="hint">{t('Wybierz z listy')}</span>}<ChevronDown size={18} />
        </button> : <input className="input" data-field="entity-id" aria-label={label} spellCheck={false} value={id} placeholder={t('np. light.biurko')} onChange={(event) => onChange(text(event.target.value.trim()))} />}
        {!connected && <p className="hint field-hint">{t('Po połączeniu z Home Assistant wybierzesz nazwę z listy.')}</p>}</div>
      {action.type === 'haSwitch' && <label className="field"><span>{t('Co zrobić')}</span>
        <div className="select"><select className="input" data-field="home-switch" value={change || HOME_SWITCH[0]} onChange={(event) => onChange(text(id, event.target.value), action.name)}>
          {HOME_SWITCH.map((option) => <option key={option} value={option}>{t(option)}</option>)}
        </select><ChevronDown size={18} /></div></label>}
      {open && <EntityDialog action={action} onPick={(picked, name) => onChange(text(picked), name)} onClose={() => setOpen(false)} />}
    </>
  );
}
