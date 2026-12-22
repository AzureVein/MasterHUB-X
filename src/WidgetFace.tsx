import type { Widget } from './widgets';

const ACCENT = '#a98bff';
const ALERT = '#ff5a62';
const FONT = "'Segoe UI Variable Text', 'Segoe UI', sans-serif";

interface WidgetFaceProps {
  widget: Widget;
  screen: 'key' | 'dial';
  color: string;
  size: number;
  /** Position inside another SVG. */
  x?: number;
  y?: number;
}

/** About 0.56 of the font size for a digit, less for a colon. */
const fontFor = (text: string, width: number, largest: number) => Math.min(largest, width / [...text].reduce((sum, char) => sum + (/[:,]/.test(char) ? 0.26 : 0.57), 0));

/** The same drawing for the real screen and for the preview. */
export function WidgetFace({ widget, screen, color, size, x, y }: WidgetFaceProps) {
  const { label, value, unit, detail, fraction, alert, dim } = widget;
  const accent = alert ? ALERT : ACCENT;
  const filled = Math.min(1, Math.max(0, fraction ?? 0));
  const text = { textAnchor: 'middle' as const, fontFamily: FONT };
  const shown = alert ? ALERT : color;
  if (screen === 'key') {
    const under = fraction === undefined ? detail : undefined;
    return (
      <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} x={x} y={y} viewBox="0 0 72 72">
        <g opacity={dim ? 0.25 : 1}>
          {label && <text {...text} x="36" y="17" fontSize="11.5" fontWeight="600" fill="#b9b4cc">{label}</text>}
          <text {...text} x="36" y={label ? 43 : 45} fontSize={fontFor(value, 64, 26)} fontWeight="700" fill={shown}>{value}{unit === '%' && <tspan fontSize="14" fontWeight="600"> %</tspan>}</text>
          {unit && unit !== '%' && <text {...text} x="36" y="56" fontSize="11" fontWeight="600" fill="#b9b4cc">{unit}</text>}
          {under && !unit && <text {...text} x="36" y="59" fontSize="11.5" fontWeight="600" fill="#b9b4cc">{under}</text>}
          {fraction !== undefined && <><rect x="9" y="61" width="54" height="4" rx="2" fill="#332f42" /><rect x="9" y="61" width={54 * filled} height="4" rx="2" fill={accent} /></>}
        </g>
      </svg>
    );
  }
  const ring = 'M46.5 193.5A104 104 0 1 1 193.5 193.5';
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} x={x} y={y} viewBox="0 0 240 240">
      <g opacity={dim ? 0.25 : 1}>
        {fraction !== undefined && <>
          <path d={ring} fill="none" stroke="#2b2738" strokeWidth="11" strokeLinecap="round" />
          {filled > 0 && <path d={ring} pathLength="100" strokeDasharray={`${filled * 100} 200`} fill="none" stroke={accent} strokeWidth="11" strokeLinecap="round" />}
        </>}
        {label && <text {...text} x="120" y="77" fontSize="21" fontWeight="600" fill="#b9b4cc">{label}</text>}
        <text {...text} x="120" y="136" fontSize={fontFor(value, 172, 62)} fontWeight="700" fill={shown}>{value}</text>
        {unit && <text {...text} x="120" y="163" fontSize="21" fontWeight="600" fill="#e4e0ef">{unit}</text>}
        {detail && <text {...text} x="120" y={unit ? 188 : 168} fontSize={unit ? 17 : 21} fontWeight={unit ? 400 : 600} fill="#b9b4cc">{detail}</text>}
      </g>
    </svg>
  );
}
