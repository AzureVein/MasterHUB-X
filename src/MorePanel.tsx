import { t } from './i18n';
import { DEFAULT_SCREEN } from './moduleLights';
import { LoweredNote } from './LightFields';
import { PAGE_MOTIONS, showMotion } from './pageMotion';
import type { Settings } from './storage';
import type { EditProfile, Profile, ScreenDevice, Theme } from './types';
import { NightFields } from './NightFields';
import { SCENES, isScene } from './scenes';
import { Segmented, Slider, Switch } from './ui';

/** The motion of a change of the page and the brightness of the screens. */
export function MorePanel({ profile, editProfile, settings, onSettings, onSaver, themes }: { onSaver: () => void; themes: Theme[]; profile: Profile; editProfile: EditProfile; settings: Settings; onSettings: (settings: Settings) => void }) {
  const setScreen = (device: ScreenDevice, percent: number) => editProfile((current) => ({ ...current, screens: { ...current.screens, [device]: percent } }), { group: `screen:${device}` });
  const { saver } = settings;
  const seen = saver.background.kind === 'none' ? t('czarne tło') : isScene(saver.background) ? t(SCENES[saver.background.scene.id][0]) : t('obraz');
  const line = (label: string, name: 'restFullScreen' | 'restBattery') => <div className="line"><span>{label}</span><Switch label={label} checked={settings[name]} onChange={(on) => onSettings({ ...settings, [name]: on })} /></div>;
  return (
    <div className="side-scroll">
      <section className="part"><div className="part-head"><h2>{t('Zmiana strony')}</h2><small className="scope">{t('Wszystkie profile')}</small></div>
        <div className="motions" role="group" aria-label={t('Zmiana strony')}>{PAGE_MOTIONS.map(([id, name]) => <button key={id} data-motion={id} aria-pressed={settings.pageMotion === id} onClick={() => { onSettings({ ...settings, pageMotion: id }); window.setTimeout(showMotion, 60); }}>{t(name)}</button>)}</div>
        <p className="hint">{t('Tak zmieniają się strony na przyciskach. Wybór od razu widać na modułach.')}</p></section>
      <section className="part"><div className="part-head"><h2>{t('Jasność ekranów')}</h2><small className="scope">{t('Tylko ten profil')}</small></div>
        <LoweredNote levels={settings.modules} onLevels={(modules) => onSettings({ ...settings, modules })} />
        <div className="field"><span>{t('Przyciski')}</span><Slider label="" name={t('Jasność przycisków')} value={profile.screens.keys ?? DEFAULT_SCREEN} min={5} onChange={(percent) => setScreen('keys', percent)} /></div>
        <div className="field"><span>Dial</span><Slider label="" name={t('Jasność Dialu')} value={profile.screens.dial ?? DEFAULT_SCREEN} min={5} onChange={(percent) => setScreen('dial', percent)} /></div></section>
      <NightFields {...{ settings, themes, onSettings }} />
      <section className="part"><div className="part-head"><h2>{t('Ruchome tła')}</h2><small className="scope">{t('Wszystkie profile')}</small></div>
        <div className="field"><span>{t('Płynność')}</span><Segmented label="" value={settings.sparingMotion ? 'low' : 'usual'} options={[['low', t('Oszczędna')], ['usual', t('Zwykła')]]} onChange={(value) => onSettings({ ...settings, sparingMotion: value === 'low' })} /></div>
        <p className="hint">{t('Sceny mają do {0} klatek na sekundę. Mniej klatek mniej obciąża komputer.', settings.sparingMotion ? 10 : 20)}</p>
        {line(t('Zatrzymuj ruch podczas gry i filmu na cały ekran'), 'restFullScreen')}
        {line(t('Zatrzymuj ruch przy pracy na baterii'), 'restBattery')}</section>
      <section className="part"><h2>{t('Gdy nikogo nie ma')}</h2>
        <div className="line"><span>{t('Wygaszacz ekranów')}<small className="hint">{saver.on ? t('Po {0} min: {1}', saver.after, seen) : t('Wyłączony')}</small></span><button className="button small" data-field="open-saver" onClick={onSaver}>{t('Zmień')}</button></div></section>
    </div>
  );
}
