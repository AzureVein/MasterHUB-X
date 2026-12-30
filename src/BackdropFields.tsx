import { useRef } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { keepAnimation } from './animations';
import { AvatarButton } from './AvatarButton';
import { AngleField, FILL_COLORS } from './Appearance';
import { ratioOf, readPicture, readWallpaper } from './faces';
import { errorText, t } from './i18n';
import { PlacingField } from './PlacingField';
import { SceneFields } from './SceneFields';
import { SCENE_IDS, isScene, newScene } from './scenes';
import type { Backdrop, Placing, Scene } from './types';
import { ColorSwatches, Segmented, Slider, Switch } from './ui';

const PICTURES = 'image/png,image/jpeg,image/webp,image/gif,image/bmp,image/svg+xml';

export type BackdropKind = Backdrop['kind'];
const KINDS: [BackdropKind, string][] = [['none', 'Brak'], ['color', 'Kolor'], ['gradient', 'Gradient'], ['image', 'Obraz'], ['scene', 'Scena']];

interface BackdropFieldsProps {
  value: Backdrop;
  /** Size of the screen. The keys share one picture. */
  size: [width: number, height: number];
  dial?: boolean;
  /** Only some of the kinds, with their names. */
  kinds?: [BackdropKind, string][];
  /** Whether the lights have the colors of the scene, and a way to make them so. */
  lit?: (scene: Scene) => boolean;
  onLights?: (scene: Scene) => void;
  onChange: (value: Backdrop, group?: string) => void;
  notify: (message: string) => void;
}
export function BackdropFields({ value, size: [width, height], dial, kinds = KINDS, lit, onLights, onChange, notify }: BackdropFieldsProps) {
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(value);
  latest.current = value;
  const change = (part: Partial<Backdrop>, group?: string) => onChange({ ...latest.current, ...part }, group);
  const load = async (file?: File, more: Partial<Backdrop> = {}) => {
    if (!file) return;
    try {
      const { image, ratio } = dial ? await readPicture(file, 'dial') : await readWallpaper(file).then(async (image) => ({ image, ratio: await ratioOf(image) }));
      // A file that is too large for an animation is still a good picture.
      const animation = await keepAnimation(file).catch((error) => { notify(errorText(error)); return undefined; });
      change({ kind: 'image', image, placing: { ratio }, animation, smooth: undefined, ...more });
    } catch (error) { notify(errorText(error)); }
  };
  const place = async (placing: Placing, group: string) => change({ placing: { ...placing, ratio: placing.ratio ?? await ratioOf(value.image!) } }, `place-${group}`);
  return (
    <>
      <Segmented label="" value={value.kind} options={kinds.map(([kind, name]): [BackdropKind, string] => [kind, t(name)])} onChange={(kind) => change({ kind, ...(kind === 'scene' && !value.scene ? { scene: newScene(SCENE_IDS[0]), shade: 20 } : {}) })} />
      {(value.kind === 'color' || value.kind === 'gradient') && <div className="field"><span>{value.kind === 'color' ? t('Kolor tła') : t('Kolor początkowy')}</span><ColorSwatches label={t('Kolor tła')} colors={FILL_COLORS} value={value.color} onChange={(color) => change({ color }, 'color')} /></div>}
      {value.kind === 'gradient' && <><div className="field"><span>{t('Kolor końcowy')}</span><ColorSwatches label={t('Kolor końcowy')} colors={FILL_COLORS} value={value.color2} onChange={(color2) => change({ color2 }, 'color2')} /></div>
        <AngleField value={value.angle} colors={[value.color, value.color2]} onChange={(angle) => change({ angle }, 'angle')} /></>}
      {value.kind === 'image' && !value.image && <button className="drop" data-field="picture" onClick={() => input.current?.click()} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); void load(event.dataTransfer.files[0]); }}><ImagePlus size={24} /><b>{t('Wybierz obraz lub animację')}</b><small>{dial ? t('Zajmie cały ekran Dialu') : t('Rozłoży się na 15 przycisków')}</small></button>}
      {value.kind === 'image' && value.image && <>
        <div className="field-row"><button className="button" data-field="picture" onClick={() => input.current?.click()}><ImagePlus size={18} />{t('Zmień obraz')}</button><button className="icon-button" title={t('Usuń obrazek')} aria-label={t('Usuń obrazek')} onClick={() => change({ image: undefined, placing: undefined, animation: undefined, smooth: undefined })}><Trash2 size={18} /></button></div>
        <div className="field"><span>{t('Przyciemnienie')}</span><Slider label="" name={t('Przyciemnienie')} max={90} value={value.shade} onChange={(shade) => change({ shade }, 'shade')} /></div>
        <PlacingField image={value.image} value={value.placing ?? {}} width={width} height={height} round={dial} onChange={(placing, group) => void place(placing, group)} />
        {value.animation && <div className="line" title={t('Dodaje brakujące klatki, zmieszane z sąsiednich. Widać to na module, nie w podglądzie. Szybki ruch może się lekko rozmywać.')}><span>{t('Płynniejszy ruch')}</span><Switch label={t('Płynniejszy ruch')} checked={Boolean(value.smooth)} onChange={(smooth) => change({ smooth: smooth || undefined })} /></div>}
      </>}
      {value.kind === 'image' && dial && <div className="field-row"><AvatarButton onFile={(file) => load(file, { shade: 0 })} notify={notify} /></div>}
      {isScene(value) && <SceneFields {...{ value, lit, onLights, onChange }} />}
      <input ref={input} type="file" accept={PICTURES} hidden onChange={(event) => { void load(event.target.files?.[0]); event.target.value = ''; }} />
    </>
  );
}
