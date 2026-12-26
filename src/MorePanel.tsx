import { t } from './i18n';
import { DEFAULT_SCREEN } from './moduleLights';
import { LoweredNote } from './LightFields';
import { PAGE_MOTIONS, showMotion } from './pageMotion';
import type { Settings } from './storage';
import type { EditProfile, Profile, ScreenDevice } from './types';
import { Slider } from './ui';

/** The motion of a change of the page and the brightness of the screens. */
export function MorePanel({ profile, editProfile, settings, onSettings }: { profile: Profile; editProfile: EditProfile; settings: Settings; onSettings: (settings: Settings) => void }) {
  const setScreen = (device: ScreenDevice, percent: number) => editProfile((current) => ({ ...current, screens: { ...current.screens, [device]: percent } }), { group: `screen:${device}` });
  return (
    <div className="side-scroll">
      <section className="part"><div className="part-head"><h2>{t('Zmiana strony')}</h2><small className="scope">{t('Wszystkie profile')}</small></div>
        <div className="motions" role="group" aria-label={t('Zmiana strony')}>{PAGE_MOTIONS.map(([id, name]) => <button key={id} data-motion={id} aria-pressed={settings.pageMotion === id} onClick={() => { onSettings({ ...settings, pageMotion: id }); window.setTimeout(showMotion, 60); }}>{t(name)}</button>)}</div>
        <p className="hint">{t('Tak zmieniają się strony na przyciskach. Wybór od razu widać na modułach.')}</p></section>
      <section className="part"><div className="part-head"><h2>{t('Jasność ekranów')}</h2><small className="scope">{t('Tylko ten profil')}</small></div>
        <LoweredNote levels={settings.modules} onLevels={(modules) => onSettings({ ...settings, modules })} />
        <div className="field"><span>{t('Przyciski')}</span><Slider label="" name={t('Jasność przycisków')} value={profile.screens.keys ?? DEFAULT_SCREEN} min={5} onChange={(percent) => setScreen('keys', percent)} /></div>
        <div className="field"><span>Dial</span><Slider label="" name={t('Jasność Dialu')} value={profile.screens.dial ?? DEFAULT_SCREEN} min={5} onChange={(percent) => setScreen('dial', percent)} /></div></section>
    </div>
  );
}
