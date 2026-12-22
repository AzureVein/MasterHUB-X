import { useEffect, useRef } from 'react';
import { LIGHTS, colorAt } from './light';
import type { Light } from './types';

/** All previews share one clock, as the modules do. */
function useLightColor<T extends Element & ElementCSSInlineStyle>(id: string, light: Light, position?: number) {
  const ref = useRef<T>(null);
  useEffect(() => {
    let frame = 0;
    const draw = () => {
      const [red, green, blue] = colorAt(light, LIGHTS[id], performance.now() / 1000, position);
      ref.current?.style.setProperty('--light', `rgb(${red} ${green} ${blue})`);
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [id, light, position]);
  return { ref, className: 'light', style: { opacity: light.effect === 0 ? 0 : 0.3 + 0.7 * light.brightness / 100 } };
}

/** Light of a knob or fader, drawn along a path. */
export function LightPath({ id, light, d, position }: { id: string; light: Light; d: string; position?: number }) {
  return (
    <g {...useLightColor<SVGGElement>(id, light, position)}>
      <path d={d} strokeWidth="13" opacity=".5" filter="url(#art-glow)" />
      <path d={d} strokeWidth="4.5" />
    </g>
  );
}

/** Light of the base, drawn around all modules. */
export function BaseLight({ light }: { light: Light }) {
  const props = useLightColor<HTMLDivElement>('base', light);
  return <div {...props} className="light base-light" />;
}
