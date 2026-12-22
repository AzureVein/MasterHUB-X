import { EFFECT, LIGHT_IDS, fits, hasSpeed, isDirected, usesColor } from './light';
import { controlName } from './model';
import type { EditProfile } from './Studio';
import type { Light, Profile, ScreenDevice } from './types';
import { Segmented, Slider } from './ui';

const EFFECTS: [number, string][] = [
  [EFFECT.solid, 'Stały kolor'], [EFFECT.gradient, 'Gradient'], [EFFECT.rainbow, 'Tęcza'], [EFFECT.breathing, 'Oddychanie'], [EFFECT.strobe, 'Miganie'],
  [EFFECT.position, 'Pozycja fadera'], [EFFECT.level, 'Poziom głośności'], [EFFECT.cycle, 'Zmiana kolorów'], [EFFECT.random, 'Losowe kolory'], [EFFECT.shimmer, 'Woda'], [EFFECT.off, 'Wyłączone'],
];
const COLORS: [string, string][] = [
  ['#8c40ff', 'Fioletowy'], ['#2060ff', 'Niebieski'], ['#00d0ff', 'Błękitny'], ['#00ff50', 'Zielony'], ['#ffb000', 'Żółty'], ['#ff2020', 'Czerwony'], ['#ff40a0', 'Różowy'], ['#ffffff', 'Biały'],
];
/** For effects with two colors. */
const COLOR_LABELS: Record<number, [string, string]> = {
  [EFFECT.gradient]: ['Lewa strona', 'Prawa strona'], [EFFECT.position]: ['Na dole', 'Na górze'], [EFFECT.level]: ['Cicho', 'Głośno'],
};
const DEFAULT_LIGHT: Light = { effect: EFFECT.solid, color: '#8c40ff', color2: '#ff40a0', reverse: false, brightness: 80, speed: 50 };
const DEFAULT_SCREEN = 80;

/** `all`, `base`, a group such as `knob`, or one element such as `knob-1`. */
export type LightTarget = string;
const lightsOf = (target: LightTarget) => LIGHT_IDS.filter((id) => target === 'all' || id === target || id.startsWith(`${target}-`));

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (color: string, custom?: boolean) => void }) {
  return (
    <div className="setting"><span>{label}</span><div className="swatches" role="group" aria-label={label}>
      {COLORS.map(([hex, name]) => <button key={hex} style={{ background: hex }} title={name} aria-label={name} aria-pressed={value === hex} onClick={() => onChange(hex)} />)}
      <input type="color" title="Własny kolor" aria-label={`${label}: własny`} value={value} onChange={(event) => onChange(event.target.value, true)} />
    </div></div>
  );
}

interface LightPanelProps {
  profile: Profile;
  edit: EditProfile;
  target: LightTarget;
  onTarget: (target: LightTarget) => void;
}

export function LightPanel({ profile, edit, target, onTarget }: LightPanelProps) {
  const ids = lightsOf(target);
  const group = target.split('-')[0];
  const elements = LIGHT_IDS.filter((id) => id.startsWith(`${group}-`));
  const light = profile.lights[ids[0]];
  /** First and second color of the effect. */
  const [colorLabel, color2Label] = COLOR_LABELS[light?.effect ?? EFFECT.solid] ?? ['Kolor'];
  const withoutVolume = light?.effect === EFFECT.level && ids.some((id) => !['volume', 'appVolume', 'microphone'].includes(profile.bindings[id]?.turn?.type ?? ''));
  const chooseEffect = (effect: number) => {
    if ((effect === EFFECT.position || effect === EFFECT.level) && light?.effect !== effect) change({ effect, color: '#ff2020', color2: '#00ff50' });
    else change({ effect });
  };
  const change = (part: Partial<Light>, name?: string) => edit((current) => ({
    ...current, lights: { ...current.lights, ...Object.fromEntries(ids.map((id) => [id, { ...(current.lights[id] ?? light ?? DEFAULT_LIGHT), ...part }])) },
  }), { group: name && `${name}:${target}` });
  const setScreen = (device: ScreenDevice, percent: number) => edit((current) => ({ ...current, screens: { ...current.screens, [device]: percent } }), { group: `screen:${device}` });

  return (
    <section className="drawer" aria-label="Oświetlenie">
      <div className="drawer-head">
        <h2>Oświetlenie</h2>
        <Segmented label="" value={group} options={[['all', 'Wszystko'], ['base', 'Baza'], ['knob', 'Pokrętła'], ['fader', 'Fadery']]} onChange={onTarget} />
        {elements.length > 0 && <Segmented label="" value={target} options={[[group, 'Wszystkie'], ...elements.map((id): [string, string] => [id, id.split('-')[1]])]} onChange={onTarget} />}
        <span className="hint">{withoutVolume ? 'Świecą tylko pokrętła, które regulują głośność.' : light ? (target.includes('-') ? controlName(target) : 'Kliknij pokrętło lub fader, aby ustawić je osobno.') : 'Moduły używają teraz własnego oświetlenia. Wybierz efekt, aby je zmienić.'}</span>
      </div>
      <div className="effects" role="group" aria-label="Efekt">
        {EFFECTS.filter(([id]) => fits(id, group)).map(([id, name]) => <button key={id} aria-pressed={light?.effect === id} onClick={() => chooseEffect(id)}>{name}</button>)}
      </div>
      <div className="layout-settings">
        {light && usesColor(light.effect) && <ColorField label={colorLabel} value={light.color} onChange={(color, custom) => change({ color }, custom ? 'color' : undefined)} />}
        {light && color2Label && <ColorField label={color2Label} value={light.color2} onChange={(color2, custom) => change({ color2 }, custom ? 'color2' : undefined)} />}
        {light && isDirected(light.effect) && <Segmented label="Kierunek" value={light.reverse ? 'left' : 'right'} options={[['left', 'W lewo'], ['right', 'W prawo']]} onChange={(direction) => change({ reverse: direction === 'left' })} />}
        {light && hasSpeed(light.effect) && <Slider label="Tempo" value={light.speed} onChange={(speed) => change({ speed }, 'speed')} />}
        {light && light.effect !== EFFECT.off && <Slider label="Jasność" value={light.brightness} min={5} onChange={(brightness) => change({ brightness }, 'brightness')} />}
        <Slider label="Ekrany przycisków" value={profile.screens.keys ?? DEFAULT_SCREEN} min={5} onChange={(percent) => setScreen('keys', percent)} />
        <Slider label="Ekran dialu" value={profile.screens.dial ?? DEFAULT_SCREEN} min={5} onChange={(percent) => setScreen('dial', percent)} />
      </div>
    </section>
  );
}
