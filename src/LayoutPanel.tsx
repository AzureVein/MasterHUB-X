import { ChevronDown } from 'lucide-react';
import { t } from './i18n';
import { GAP_RANGE, type Settings } from './storage';
import type { EditProfile, Orientation, Profile } from './types';
import { Segmented, Slider, Switch } from './ui';

const ORIENTATIONS: [Orientation, string][] = [['landscape', 'Poziomo'], ['portrait', 'Na lewym boku'], ['portraitRight', 'Na prawym boku'], ['flipped', 'Do góry nogami'], ['auto', 'Automatycznie']];

interface LayoutPanelProps {
  profile: Profile;
  edit: EditProfile;
  /** The base stands on its left side. */
  upright: boolean | null;
  /** The base told where the modules are. */
  placed: boolean;
  settings: Settings;
  onSettings: (settings: Settings) => void;
}

export function LayoutPanel({ profile, edit, upright, placed, settings, onSettings }: LayoutPanelProps) {
  const onBase = profile.rows === 'base';
  const follow = t('Dopasuj ekrany do modułów wpiętych bokiem');
  return (
    <aside className="side" aria-label={t('Układ modułów')}>
      <header className="side-head"><div><h1>{t('Układ modułów')}</h1><small>{!onBase ? t('Przeciągnij moduł w nowe miejsce.') : placed ? t('Moduły są tam, gdzie stoją na bazie.') : t('Połącz sprzęt, a moduły pojawią się tam, gdzie stoją na bazie.')}</small></div></header>
      <div className="side-scroll">
        <div className="field"><span>{t('Ustawienie')}</span><Segmented label="" value={profile.rows} options={[[1, t('Jeden rząd')], [2, t('Dwa rzędy')], ['base', t('Jak na bazie')]]} onChange={(rows) => edit((current) => ({ ...current, rows }), {})} /></div>
        <label className="field"><span>{t('Położenie bazy')}</span>
          <div className="select"><select className="input" value={profile.orientation} onChange={(event) => { const orientation = event.target.value as Orientation; edit((current) => ({ ...current, orientation }), {}); }}>
            {ORIENTATIONS.map(([id, name]) => <option key={id} value={id}>{t(name)}</option>)}
          </select><ChevronDown size={16} /></div>
          {profile.orientation === 'auto' && upright !== null && <small className="hint">{upright ? t('Baza stoi na lewym boku') : t('Baza leży')}</small>}
        </label>
        {!onBase && <div className="field"><span>{t('Odstęp między modułami')}</span><Slider label="" name={t('Odstęp między modułami')} unit=" px" {...GAP_RANGE} value={profile.moduleGap} onChange={(moduleGap) => edit((current) => ({ ...current, moduleGap }), { group: 'gap' })} /></div>}
        <div className="line"><span>{follow}</span><Switch label={follow} checked={settings.followBase} onChange={(followBase) => onSettings({ ...settings, followBase })} /></div>
      </div>
    </aside>
  );
}
