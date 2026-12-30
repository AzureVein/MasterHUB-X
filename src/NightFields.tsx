import { ChevronDown } from 'lucide-react';
import { t } from './i18n';
import { isNight, setNight, type Night } from './night';
import { readTime, timeText } from './rules';
import type { Settings } from './storage';
import { themeName } from './themes';
import type { Theme } from './types';
import { Slider, Switch } from './ui';

/** Darker modules by the clock or by an action. */
export function NightFields({ settings, themes, onSettings }: { settings: Settings; themes: Theme[]; onSettings: (settings: Settings) => void }) {
  const { night } = settings;
  const change = (part: Partial<Night>) => onSettings({ ...settings, night: { ...night, ...part } });
  const on = isNight(night, Date.now());
  const hour = (side: 'from' | 'to', name: string) => <label className="field"><span>{name}</span><input className="input" type="time" data-field={`night-${side}`} value={timeText(night[side])} onChange={(event) => { const minute = readTime(event.target.value); if (minute !== null) change({ [side]: minute, set: undefined }); }} /></label>;
  return (
    <section className="part" data-field="night"><div className="part-head"><h2>{t('Tryb nocny')}</h2><small className="scope">{t('Wszystkie profile')}</small></div>
      <div className="line"><span>{t('Włączony teraz')}<small className="hint">{night.set?.until && night.set.until > Date.now() ? t('Do godziny {0}', timeText(new Date(night.set.until).getHours() * 60 + new Date(night.set.until).getMinutes())) : t('Ustawisz go też na przycisku funkcją „Tryb nocny”')}</small></span>
        <Switch label={t('Włączony teraz')} checked={on} onChange={(wanted) => onSettings({ ...settings, night: setNight(night, wanted, Date.now()) })} /></div>
      <div className="line"><span>{t('Włączaj o stałych godzinach')}</span><Switch label={t('Włączaj o stałych godzinach')} checked={night.auto} onChange={(auto) => change({ auto, set: undefined })} /></div>
      {night.auto && <div className="two-fields">{hour('from', t('Od godziny'))}{hour('to', t('Do godziny'))}</div>}
      <div className="field"><span>{t('Ekrany')}</span><Slider label="" name={t('Ekrany w nocy')} min={5} value={night.screens} onChange={(screens) => change({ screens })} /></div>
      <div className="field"><span>{t('Światła')}</span><Slider label="" name={t('Światła w nocy')} value={night.lights} onChange={(lights) => change({ lights })} /></div>
      <label className="field"><span>{t('Motyw na noc')}</span><div className="select"><select className="input" data-field="night-theme" value={themes.some(({ id }) => id === night.theme) ? night.theme : ''} onChange={(event) => change({ theme: event.target.value })}>
        <option value="">{t('Bez zmiany')}</option>
        {themes.map((theme) => <option key={theme.id} value={theme.id}>{themeName(theme)}</option>)}
      </select><ChevronDown size={18} /></div></label>
      <p className="hint">{night.theme && on ? t('W tej zakładce widać zwykły motyw. Nocny wróci na moduły, gdy ją zamkniesz.') : t('Jasność liczy się od zwykłej: 50% to połowa tego, co ustawiasz wyżej i w motywie.')}</p>
    </section>
  );
}
