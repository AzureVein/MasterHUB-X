import { useRef, type PointerEvent } from 'react';
import { Crosshair } from 'lucide-react';
import { ZOOM, aspectOf, changePlacing, placePicture } from './placing';
import type { Placing } from './types';
import { Segmented, Slider } from './ui';
import { t } from './i18n';

interface PlacingFieldProps {
  image: string;
  value: Placing;
  /** Size of the screen in its pixels. */
  width: number;
  height: number;
  round?: boolean;
  /** All steps of one movement have the same `group`, so they are taken back together. */
  onChange: (value: Placing, group: string) => void;
}

/** How a picture lies on a screen: it can be fitted, enlarged, and moved with the mouse or with exact values. */
export function PlacingField({ image, value, width, height, round, onChange }: PlacingFieldProps) {
  const start = useRef<{ x: number; y: number; from: Placing } | null>(null);
  const change = (part: Partial<Placing>, group: string) => onChange(changePlacing(value, part), group);
  const limit = (number: number, most: number) => Math.round(Math.min(most, Math.max(-most, number)));
  const move = (event: PointerEvent<SVGSVGElement>) => {
    if (!start.current) return;
    const scale = width / event.currentTarget.getBoundingClientRect().width;
    const { x, y, from } = start.current;
    change({ x: limit((from.x ?? 0) + (event.clientX - x) * scale, width), y: limit((from.y ?? 0) + (event.clientY - y) * scale, height) }, 'move');
  };
  return (
    <div className="placing">
      <Segmented label="" value={value.fit ?? 'cover'} options={[['cover', t('Wypełnij')], ['contain', t('Dopasuj')], ['stretch', t('Rozciągnij')]]} onChange={(fit) => change({ fit: fit === 'cover' ? undefined : fit, x: 0, y: 0, zoom: 100 }, 'fit')} />
      <svg className={`placing-pad ${round ? 'round' : ''}`} data-field="placing-pad" viewBox={`0 0 ${width} ${height}`} style={{ aspectRatio: `${width} / ${height}` }} role="img" aria-label={t('Przeciągnij obrazek, aby go przesunąć')}
        onPointerDown={(event) => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); start.current = { x: event.clientX, y: event.clientY, from: value }; }}
        onPointerMove={move} onPointerUp={() => { start.current = null; }} onPointerCancel={() => { start.current = null; }}>
        <image href={image} {...placePicture(value, width, height)} preserveAspectRatio={aspectOf(value)} />
      </svg>
      <p className="hint">{t('Przeciągnij obrazek, aby go przesunąć')}</p>
      <div className="field"><span>{t('Skala')}</span><Slider label="" name={t('Skala')} {...ZOOM} value={value.zoom ?? 100} onChange={(zoom) => change({ zoom }, 'zoom')} /></div>
      <div className="field"><span>{t('W poziomie')}</span><Slider label="" name={t('W poziomie')} unit=" px" min={-width} max={width} value={value.x ?? 0} onChange={(x) => change({ x }, 'move')} /></div>
      <div className="field"><span>{t('W pionie')}</span><Slider label="" name={t('W pionie')} unit=" px" min={-height} max={height} value={value.y ?? 0} onChange={(y) => change({ y }, 'move')} /></div>
      <button className="button field-button" data-field="center" disabled={!value.x && !value.y} onClick={() => change({ x: 0, y: 0 }, 'center')}><Crosshair size={18} />{t('Wyśrodkuj')}</button>
    </div>
  );
}
