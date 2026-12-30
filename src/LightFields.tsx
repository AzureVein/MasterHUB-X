import { EFFECT, LIGHT_IDS, fits, hasSpeed, isDirected, usesColor } from './light';
import { controlName } from './model';
import { COMMON_EFFECTS, DEFAULT_LIGHT, FULL_LEVELS, LIGHT_COLORS, type ModuleLevels } from './moduleLights';
import { lightStrip } from './ThemeList';
import type { Light, Profile, Theme } from './types';
import { ColorSwatches, Segmented, Slider } from './ui';
import { t } from './i18n';

const EFFECTS: [number, string][] = [...COMMON_EFFECTS.slice(0, 5), [EFFECT.position, 'Pozycja fadera'], [EFFECT.level, 'Poziom głośności'], ...COMMON_EFFECTS.slice(5), [EFFECT.off, 'Wyłączone']];
/** For effects with two colors. */
const COLOR_LABELS: Record<number, [string, string]> = {
  [EFFECT.gradient]: ['Lewa strona', 'Prawa strona'], [EFFECT.position]: ['Na dole', 'Na górze'], [EFFECT.level]: ['Cicho', 'Głośno'], [EFFECT.music]: ['Między uderzeniami', 'Przy uderzeniu'],
};

/** An action on the modules may have made them darker than the theme. */
export function LoweredNote({ levels, onLevels }: { levels: ModuleLevels; onLevels: (levels: ModuleLevels) => void }) {
  if (levels.lightsOn && levels.lights === 100 && levels.screens === 100) return null;
  return <div className="from-theme"><span>{levels.lightsOn ? t('Akcja zmniejszyła jasność modułów: ekrany {0}%, podświetlenie {1}%.', levels.screens, levels.lights) : t('Podświetlenie jest wyłączone akcją.')}</span>
    <button className="button small" onClick={() => onLevels(FULL_LEVELS)}>{t('Przywróć')}</button></div>;
}

interface LightFieldsProps {
  lights: Theme['lights'];
  onChange: (lights: Theme['lights'], group?: string) => void;
  /** `all`, `base`, a group such as `knob`, or one element such as `knob-1`. */
  target: string;
  onTarget: (target: string) => void;
  /** Tells which knobs change the volume. */
  profile: Profile;
}

export function LightFields({ lights, onChange, target, onTarget, profile }: LightFieldsProps) {
  const ids = LIGHT_IDS.filter((id) => target === 'all' || id === target || id.startsWith(`${target}-`));
  const group = target.split('-')[0];
  const elements = LIGHT_IDS.filter((id) => id.startsWith(`${group}-`));
  const light = lights[ids[0]];
  /** First and second color of the effect. */
  const [colorLabel, color2Label] = COLOR_LABELS[light?.effect ?? EFFECT.solid] ?? ['Kolor'];
  const withoutVolume = light?.effect === EFFECT.level && ids.some((id) => !['volume', 'appVolume', 'otherVolume', 'microphone', 'obsVolume', 'streamlabsVolume', 'haLevel', 'spotifyVolume'].includes(profile.bindings[id]?.turn?.type ?? ''));
  const change = (part: Partial<Light>, name?: string) => onChange({ ...lights, ...Object.fromEntries(ids.map((id) => [id, { ...(lights[id] ?? light ?? DEFAULT_LIGHT), ...part }])) }, name && `${name}:${target}`);
  const chooseEffect = (effect: number) => change((effect === EFFECT.position || effect === EFFECT.level) && light?.effect !== effect ? { effect, color: '#ff0000', color2: '#00ff00' } : { effect });
  const color = (label: string, name: 'color' | 'color2') => <div className="field"><span>{label}</span><ColorSwatches label={label} colors={LIGHT_COLORS} value={light![name]} onChange={(value, custom) => change({ [name]: value }, custom ? name : undefined)} /></div>;
  return (
    <>
      <Segmented label="" value={group} options={[['all', t('Wszystko')], ['base', t('Baza')], ['knob', t('Pokrętła')], ['fader', t('Fadery')]]} onChange={onTarget} />
      {elements.length > 0 && <Segmented label="" value={target} options={[[group, t('Wszystkie')], ...elements.map((id): [string, string] => [id, id.split('-')[1]])]} onChange={onTarget} />}
      {!light ? <p className="hint">{t('Moduły używają teraz własnego oświetlenia. Wybierz efekt, aby je zmienić.')}</p> : target.includes('-') ? <p className="hint">{controlName(target)}</p> : null}
      <div className="effects" role="group" aria-label={t('Efekt')}>
        {EFFECTS.filter(([id]) => fits(id, group)).map(([id, name]) => <button key={id} data-effect={id} aria-pressed={light?.effect === id} onClick={() => chooseEffect(id)}>{t(name)}<i className="lamp" style={{ background: lightStrip({ ...DEFAULT_LIGHT, ...light, effect: id }) }} /></button>)}
      </div>
      {withoutVolume && <p className="hint">{t('Świecą tylko pokrętła, które regulują głośność.')}</p>}
      {light?.effect === EFFECT.music && <p className="hint">{t('Program słucha tego, co grają głośniki. Niczego nie zapisuje ani nie wysyła.')}</p>}
      {light && usesColor(light.effect) && color(t(colorLabel), 'color')}
      {light && color2Label && color(t(color2Label), 'color2')}
      {light && light.effect !== EFFECT.off && <div className="field"><span>{t('Jasność')}</span><Slider label="" name={t('Jasność')} value={light.brightness} min={5} onChange={(brightness) => change({ brightness }, 'brightness')} /></div>}
      {light && hasSpeed(light.effect) && <div className="field"><span>{t('Tempo')}</span><Slider label="" name={t('Tempo')} value={light.speed} onChange={(speed) => change({ speed }, 'speed')} /></div>}
      {light && isDirected(light.effect) && <div className="field"><span>{t('Kierunek')}</span><Segmented label="" value={light.reverse ? 'left' : 'right'} options={[['left', t('W lewo')], ['right', t('W prawo')]]} onChange={(direction) => change({ reverse: direction === 'left' })} /></div>}
      <p className="hint">{t('Świecą baza, pokrętła i fadery. Przyciski, Dial i rolki nie mają diod.')}</p>
    </>
  );
}
