import { useEffect, useRef } from 'react';
import { EFFECT, FADER_LEDS, LIGHTS, colorAt } from './light';
import { usePulse } from './musicPulse';
import type { Light } from './types';

/** All previews share one clock, as the modules do. */
function useLightColor<T extends Element & ElementCSSInlineStyle>(id: string, light: Light, position?: number) {
  const ref = useRef<T>(null);
  const pulse = usePulse(light.effect === EFFECT.music);
  useEffect(() => {
    let frame = 0;
    const draw = () => {
      const [red, green, blue] = colorAt(light, LIGHTS[id], performance.now() / 1000, pulse ? pulse.current : position);
      ref.current?.style.setProperty('--light', `rgb(${red} ${green} ${blue})`);
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [id, light, position, pulse]);
  return { ref, className: 'light', style: { opacity: light.effect === 0 ? 0 : 0.3 + 0.7 * light.brightness / 100 } };
}

/** Light of a knob, drawn along a path. */
export function LightPath({ id, light, d, position }: { id: string; light: Light; d: string; position?: number }) {
  return (
    <g {...useLightColor<SVGGElement>(id, light, position)}>
      <path d={d} strokeWidth="13" opacity=".5" filter="url(#art-glow)" />
      <path d={d} strokeWidth="4.5" />
    </g>
  );
}

/** The three LEDs beside the track of a fader. The module turns them on from the bottom as the cap moves up. */
export function FaderLight({ id, light, x, position }: { id: string; light: Light; x: number; position?: number }) {
  return (
    <g {...useLightColor<SVGGElement>(id, light, position)}>
      {FADER_LEDS.map((from, index) => {
        const d = `M${x - 3.5} ${140 - index * 40}v-36M${x + 3.5} ${140 - index * 40}v-36`;
        // All of them stay faint while the position is unknown.
        return (
          <g key={from} opacity={position == null ? 0.35 : position >= from ? 1 : 0}>
            <g className={light.effect === EFFECT.shimmer ? 'climbing' : undefined} style={{ animationDelay: `${index * 0.15}s` }}>
              <path d={d} strokeWidth="13" opacity=".5" filter="url(#art-glow)" />
              <path d={d} strokeWidth="4.5" />
            </g>
          </g>
        );
      })}
    </g>
  );
}

/** Light of the base, drawn around all modules. */
export function BaseLight({ light }: { light: Light }) {
  const props = useLightColor<HTMLDivElement>('base', light);
  return <div {...props} className="light base-light" />;
}
