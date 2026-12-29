import { t } from './i18n';
import { LIGHT_COLORS } from './moduleLights';
import { useScene } from './scenePictures';
import { SCENES, SCENE_IDS, changeScene, hasAmount, hasOwnColors, newScene, sceneLook } from './scenes';
import type { Backdrop, Scene } from './types';
import { ColorSwatches, Slider, Switch } from './ui';
import { PANEL } from './wallpaper';

/** The top and the bottom of the panel do not fit. */
const TILE = { width: PANEL.width, height: 200, top: 36 };

function SceneTile({ scene, chosen, onChoose }: { scene: Scene; chosen: boolean; onChoose: () => void }) {
  const ref = useScene(sceneLook(scene, PANEL), { x: 0, y: TILE.top, moves: chosen });
  return <button data-scene={scene.id} aria-pressed={chosen} onClick={onChoose}><canvas ref={ref} width={TILE.width} height={TILE.height} />{t(SCENES[scene.id][0])}</button>;
}

interface SceneFieldsProps {
  value: Backdrop & { scene: Scene };
  lit?: (scene: Scene) => boolean;
  onLights?: (scene: Scene) => void;
  onChange: (value: Backdrop, group?: string) => void;
}

/** A moving background that the program draws. */
export function SceneFields({ value, lit, onLights, onChange }: SceneFieldsProps) {
  const { scene } = value;
  const change = (part: Partial<Scene>, group?: string) => onChange({ ...value, scene: { ...scene, ...part } }, group);
  const color = (label: string, name: 'color' | 'color2') => <div className="field"><span>{label}</span><ColorSwatches label={label} colors={LIGHT_COLORS} value={scene[name]} onChange={(next) => change({ [name]: next }, name)} /></div>;
  const percent = (label: string, name: 'speed' | 'amount') => <div className="field"><span>{label}</span><Slider label="" name={label} min={5} value={scene[name]} onChange={(next) => change({ [name]: next }, name)} /></div>;
  const line = (label: string, note: string, name: 'reacts' | 'music') => <div className="line"><span>{label}<small className="hint">{note}</small></span><Switch label={label} checked={scene[name]} onChange={(on) => change({ [name]: on })} /></div>;
  return (
    <>
      <div className="scenes" role="group" aria-label={t('Scena')}>{SCENE_IDS.map((id) => <SceneTile key={id} scene={id === scene.id ? scene : newScene(id)} chosen={id === scene.id} onChoose={() => { if (id !== scene.id) onChange({ ...value, scene: changeScene(scene, id) }); }} />)}</div>
      {color(t('Kolor główny'), 'color')}
      {color(t('Kolor dodatkowy'), 'color2')}
      {!hasOwnColors(scene) && <button className="button small" data-field="scene-colors" onClick={() => onChange({ ...value, scene: changeScene(scene, scene.id) })}>{t('Przywróć kolory tej sceny')}</button>}
      {percent(t('Tempo'), 'speed')}
      {hasAmount(scene.id) && percent(t('Ile się dzieje'), 'amount')}
      <div className="field"><span>{t('Przyciemnienie')}</span><Slider label="" name={t('Przyciemnienie')} max={90} value={value.shade} onChange={(shade) => onChange({ ...value, shade }, 'shade')} /></div>
      {line(t('Reakcja na naciśnięcie'), t('Od naciśniętego przycisku rozchodzi się fala.'), 'reacts')}
      {line(t('Ruch w rytm muzyki'), t('Program słucha tego, co grają głośniki. Niczego nie zapisuje ani nie wysyła.'), 'music')}
      {onLights && <button className="button" data-field="scene-lights" disabled={lit?.(scene)} onClick={() => onLights(scene)}>{t('Ustaw światła w kolorach sceny')}</button>}
    </>
  );
}
