import { EFFECT, LIGHT_IDS, fits, hasSpeed, isDirected, usesColor } from './light';
import { controlName } from './model';
import { COMMON_EFFECTS, DEFAULT_LIGHT, DEFAULT_SCREEN, FULL_LEVELS, LIGHT_COLORS, type ModuleLevels } from './moduleLights';
import type { EditProfile } from './Studio';
import type { Light, Profile, ScreenDevice } from './types';
import { ColorSwatches, Segmented, Slider } from './ui';
import { t } from './i18n';

const EFFECTS: [number, string][] = [...COMMON_EFFECTS.slice(0, 5), [EFFECT.position, 'Pozycja fadera'], [EFFECT.level, 'Poziom głośności'], ...COMMON_EFFECTS.slice(5), [EFFECT.off, 'Wyłączone']];
/** For effects with two colors. */
const COLOR_LABELS: Record<number, [string, string]> = {
  [EFFECT.gradient]: ['Lewa strona', 'Prawa strona'], [EFFECT.position]: ['Na dole', 'Na górze'], [EFFECT.level]: ['Cicho', 'Głośno'],
};

/** `all`, `base`, a group such as `knob`, or one element such as `knob-1`. */
export type LightTarget = string;
const lightsOf = (target: LightTarget) => LIGHT_IDS.filter((id) => target === 'all' || id === target || id.startsWith(`${target}-`));

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (color: string, custom?: boolean) => void }) {
  return (
    <div className="setting"><span>{label}</span><ColorSwatches label={label} colors={LIGHT_COLORS} value={value} onChange={onChange} /></div>
  );
}

interface LightPanelProps {
  profile: Profile;
  edit: EditProfile;
  target: LightTarget;
  onTarget: (target: LightTarget) => void;
  levels: ModuleLevels;
  onLevels: (levels: ModuleLevels) => void;
}

export function LightPanel({ profile, edit, target, onTarget, levels, onLevels }: LightPanelProps) {
  const ids = lightsOf(target);
  const group = target.split('-')[0];
  const elements = LIGHT_IDS.filter((id) => id.startsWith(`${group}-`));
  const light = profile.lights[ids[0]];
  /** First and second color of the effect. */
  const [colorLabel, color2Label] = COLOR_LABELS[light?.effect ?? EFFECT.solid] ?? ['Kolor'];
  const withoutVolume = light?.effect === EFFECT.level && ids.some((id) => !['volume', 'appVolume', 'otherVolume', 'microphone', 'obsVolume'].includes(profile.bindings[id]?.turn?.type ?? ''));
  const chooseEffect = (effect: number) => {
    if ((effect === EFFECT.position || effect === EFFECT.level) && light?.effect !== effect) change({ effect, color: '#ff0000', color2: '#00ff00' });
    else change({ effect });
  };
  const change = (part: Partial<Light>, name?: string) => edit((current) => ({
    ...current, lights: { ...current.lights, ...Object.fromEntries(ids.map((id) => [id, { ...(current.lights[id] ?? light ?? DEFAULT_LIGHT), ...part }])) },
  }), { group: name && `${name}:${target}` });
  const setScreen = (device: ScreenDevice, percent: number) => edit((current) => ({ ...current, screens: { ...current.screens, [device]: percent } }), { group: `screen:${device}` });

  return (
    <section className="drawer" aria-label={t('Oświetlenie')}>
      <div className="drawer-head">
        <h2>{t('Oświetlenie')}</h2>
        <Segmented label="" value={group} options={[['all', t('Wszystko')], ['base', t('Baza')], ['knob', t('Pokrętła')], ['fader', t('Fadery')]]} onChange={onTarget} />
        {elements.length > 0 && <Segmented label="" value={target} options={[[group, t('Wszystkie')], ...elements.map((id): [string, string] => [id, id.split('-')[1]])]} onChange={onTarget} />}
        <span className="hint">{withoutVolume ? t('Świecą tylko pokrętła, które regulują głośność.') : light ? (target.includes('-') ? controlName(target) : t('Kliknij pokrętło lub fader, aby ustawić je osobno.')) : t('Moduły używają teraz własnego oświetlenia. Wybierz efekt, aby je zmienić.')}</span>
      </div>
      {(!levels.lightsOn || levels.lights < 100 || levels.screens < 100) && <div className="lowered"><span>{levels.lightsOn ? t('Akcja zmniejszyła jasność modułów: ekrany {0}%, podświetlenie {1}%.', levels.screens, levels.lights) : t('Podświetlenie jest wyłączone akcją.')}</span>
        <button className="button field-button" onClick={() => onLevels(FULL_LEVELS)}>{t('Przywróć')}</button></div>}
      <div className="effects" role="group" aria-label={t('Efekt')}>
        {EFFECTS.filter(([id]) => fits(id, group)).map(([id, name]) => <button key={id} aria-pressed={light?.effect === id} onClick={() => chooseEffect(id)}>{t(name)}</button>)}
      </div>
      <div className="layout-settings">
        {light && usesColor(light.effect) && <ColorField label={t(colorLabel)} value={light.color} onChange={(color, custom) => change({ color }, custom ? 'color' : undefined)} />}
        {light && color2Label && <ColorField label={t(color2Label)} value={light.color2} onChange={(color2, custom) => change({ color2 }, custom ? 'color2' : undefined)} />}
        {light && isDirected(light.effect) && <Segmented label={t('Kierunek')} value={light.reverse ? 'left' : 'right'} options={[['left', t('W lewo')], ['right', t('W prawo')]]} onChange={(direction) => change({ reverse: direction === 'left' })} />}
        {light && hasSpeed(light.effect) && <Slider label={t('Tempo')} value={light.speed} onChange={(speed) => change({ speed }, 'speed')} />}
        {light && light.effect !== EFFECT.off && <Slider label={t('Jasność')} value={light.brightness} min={5} onChange={(brightness) => change({ brightness }, 'brightness')} />}
        <Slider label={t('Ekrany przycisków')} value={profile.screens.keys ?? DEFAULT_SCREEN} min={5} onChange={(percent) => setScreen('keys', percent)} />
        <Slider label={t('Ekran dialu')} value={profile.screens.dial ?? DEFAULT_SCREEN} min={5} onChange={(percent) => setScreen('dial', percent)} />
      </div>
    </section>
  );
}
