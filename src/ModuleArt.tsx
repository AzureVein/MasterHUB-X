import type { DragEvent, KeyboardEvent, ReactNode } from 'react';
import { dialAction, dialFunctions, type DialState } from './dialMenu';
import { WIDGET_SHADE } from './faces';
import { ActionIcon } from './icons';
import { FaderLight, LightPath } from './LightGlow';
import { ACTIONS, DIAL_IDLE_IMAGE, controlName, defaultCaption, gestureFor, keyColor, paramText, type NameLookup } from './model';
import type { ActionType, ModuleId, Profile } from './types';
import type { Displays } from './useDisplays';
import type { LiveStates } from './useHardware';
import { WidgetFace } from './WidgetFace';

/** Drawing size of each module. Everything scales from these units. */
export const ART_SIZE: Record<ModuleId, [width: number, height: number]> = {
  dial: [164, 164], knobs: [164, 164], keys: [300, 192], faders: [236, 164], roller: [190, 62],
};

const DEGREES_PER_STEP = 15;
const ACCENT = '#a98bff';
const UNASSIGNED = '#3a3550';

export interface ArtProps {
  profile: Profile;
  live: LiveStates;
  dialState: DialState;
  widget: Displays['widget'];
  selected: string | null;
  dragged: ActionType | null;
  dropTarget: string | null;
  names: NameLookup;
  onSelect: (control: string) => void;
  onDragOver: (control: string | null) => void;
  onDrop: (control: string) => void;
}

function Gradient({ id, stops, radial }: { id: string; stops: [number, string][]; radial?: boolean }) {
  const content = stops.map(([offset, color]) => <stop key={offset} offset={offset} stopColor={color} />);
  return radial
    ? <radialGradient id={id} cx=".4" cy=".3" r=".8">{content}</radialGradient>
    : <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">{content}</linearGradient>;
}

/** Gradients shared by all modules. Rendered once. */
export function ArtDefs() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <defs>
        <Gradient id="art-body" stops={[[0, '#4d4a59'], [0.08, '#35323f'], [0.6, '#221f2a'], [1, '#16141c']]} />
        <Gradient id="art-rim" stops={[[0, '#8f8a9f'], [0.25, '#4a4459'], [1, '#4d3f7d']]} />
        <Gradient id="art-plate" stops={[[0, '#191720'], [1, '#23202b']]} />
        <Gradient id="art-ring" stops={[[0, '#a5a1b0'], [0.3, '#56525f'], [0.65, '#292631'], [1, '#6a6480']]} />
        <Gradient id="art-screen" stops={[[0, '#1a1629'], [1, '#0c0a13']]} />
        <Gradient id="art-knob" stops={[[0, '#8a8695'], [0.5, '#45414e'], [1, '#1d1a23']]} />
        <Gradient id="art-knob-top" radial stops={[[0, '#625e6c'], [1, '#2b2833']]} />
        <Gradient id="art-key" stops={[[0, '#282533'], [0.5, '#121019'], [1, '#0a090e']]} />
        <Gradient id="art-key-pressed" stops={[[0, '#7a5be0'], [1, '#4a3399']]} />
        <Gradient id="art-cap" stops={[[0, '#d6d3de'], [0.32, '#8b8796'], [0.5, '#4a4654'], [0.54, '#777382'], [1, '#2a2731']]} />
        <Gradient id="art-roll" stops={[[0, '#0a090d'], [0.4, '#8a8695'], [1, '#0a090d']]} />
        <filter id="art-shadow" x="-20%" y="-20%" width="140%" height="150%"><feGaussianBlur stdDeviation="8" /></filter>
        <filter id="art-glow" x="-20" y="-20" width="340" height="240" filterUnits="userSpaceOnUse"><feGaussianBlur stdDeviation="5" /></filter>
        <filter id="art-soft" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="2" /></filter>
      </defs>
    </svg>
  );
}

function Body({ size: [width, height], inset = 9 }: { size: [number, number]; inset?: number }) {
  return (
    <>
      <rect x="2" y="9" width={width - 4} height={height} rx="15" opacity=".55" filter="url(#art-shadow)" />
      <rect y="4" width={width} height={height} rx="15" fill="#08070b" />
      <rect width={width} height={height} rx="15" fill="url(#art-body)" />
      <rect x=".7" y=".7" width={width - 1.4} height={height - 1.4} rx="14.3" fill="none" stroke="url(#art-rim)" strokeWidth="1.4" />
      <rect x={inset} y={inset} width={width - 2 * inset} height={height - 2 * inset} rx="9" fill="url(#art-plate)" stroke="#07060a" />
      <path d={`M${inset + 9} ${height - inset + 0.8}H${width - inset - 9}`} stroke="#fff" opacity=".1" />
    </>
  );
}

/** Open ring around a knob, from the 7 o'clock to the 5 o'clock position. */
function ring(x: number, y: number, radius: number) {
  const offset = radius * Math.SQRT1_2;
  return `M${x - offset} ${y + offset}A${radius} ${radius} 0 1 1 ${x + offset} ${y + offset}`;
}

/** One physical control: selects on click and accepts actions dropped on it. */
function Control({ id, art, children }: { id: string; art: ArtProps; children: ReactNode }) {
  const fits = art.dragged ? (id === 'dial' && art.profile.dialMenu) || gestureFor(id, art.dragged) !== undefined : false;
  const className = [
    'control', art.selected === id ? 'selected' : '', art.dragged ? (fits ? 'fits' : 'unfit') : '', art.dropTarget === id ? 'drop' : '',
  ].filter(Boolean).join(' ');
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    art.onSelect(id);
  };
  const onDragOver = (event: DragEvent) => {
    if (!fits) return;
    event.preventDefault();
    if (art.dropTarget !== id) art.onDragOver(id);
  };
  return (
    <g role="button" tabIndex={0} aria-label={controlName(id)} aria-pressed={art.selected === id} data-control={id} className={className}
      onClick={() => art.onSelect(id)} onKeyDown={onKeyDown}
      onDragOver={onDragOver} onDragLeave={() => art.onDragOver(null)} onDrop={(event) => { event.preventDefault(); if (fits) art.onDrop(id); }}>
      {children}
    </g>
  );
}

/** Keeps the contents of a screen upright when the modules are rotated. */
function Upright({ art, x, y, children }: { art: ArtProps; x: number; y: number; children: ReactNode }) {
  return <g transform={art.profile.orientation === 'portrait' ? `rotate(-90 ${x} ${y})` : undefined}>{children}</g>;
}

const clip = (text: string, length: number) => text.length > length ? `${text.slice(0, length - 1)}…` : text;

const MenuDots = ({ count, index }: { count: number; index: number }) => Array.from({ length: count }, (_, dot) => (
  <circle key={dot} className="dial-dot" cx={82 + (dot - (count - 1) / 2) * 6.5} cy="127" r={dot === index ? 2.5 : 1.6} fill={dot === index ? ACCENT : '#6d6780'} />
));

function DialArt(art: ArtProps) {
  const action = dialAction(art.profile, art.dialState);
  const count = dialFunctions(art.profile).length;
  const index = Math.min(art.dialState.index, count - 1);
  const follows = art.profile.dialMenu ? count > 0 && art.dialState.active : art.profile.bindings.dial?.turn;
  const image = (art.profile.dialMenu ? undefined : art.profile.looks.dial?.image) ?? (action ? undefined : DIAL_IDLE_IMAGE);
  const param = action && paramText(action, art.names);
  const live = art.live.dial;
  const widget = art.widget('dial');
  const ownRing = widget?.fraction !== undefined;
  return (
    <>
      <Body size={ART_SIZE.dial} inset={7} />
      <Control id="dial" art={art}>
        <circle cx="82" cy="85" r="71" opacity=".5" />
        <circle cx="82" cy="82" r="71" fill="url(#art-ring)" />
        <path className="turning" d="M82 13V19" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" style={{ transform: `rotate(${(live?.turn ?? 0) * DEGREES_PER_STEP}deg)`, transformOrigin: '82px 82px' }} />
        <circle cx="82" cy="82" r="62.5" fill="#050409" />
        <circle cx="82" cy="82" r="60" fill={live?.pressed ? 'url(#art-key-pressed)' : 'url(#art-screen)'} />
        {!ownRing && !widget && <path d={ring(82, 82, 50)} fill="none" stroke={follows ? ACCENT : UNASSIGNED} strokeWidth="4" strokeLinecap="round" />}
        {image && <Upright art={art} x={82} y={82}><image href={image} x="22" y="22" width="120" height="120" style={{ clipPath: 'circle(50%)' }} /></Upright>}
        {widget && <Upright art={art} x={82} y={82}>
          {image && <circle cx="82" cy="82" r="60" fill={WIDGET_SHADE} />}
          <WidgetFace widget={widget} screen="dial" color="#fff" x={22} y={22} size={120} />
          <MenuDots count={count} index={index} />
        </Upright>}
        {action && !image && !widget && (
          <Upright art={art} x={82} y={82}>
            <ActionIcon action={action} x={66} y={52} size={32} color="#fff" />
            <text x="82" y="104" textAnchor="middle" fontSize="11.5" fontWeight="600" fill="#e4e0ef">{clip(ACTIONS[action.type].name, 14)}</text>
            {param && <text x="82" y="118" textAnchor="middle" fontSize="9.5" fill="#aaa6ba">{clip(param, 14)}</text>}
            {!follows && <MenuDots count={count} index={index} />}
          </Upright>
        )}
        <circle className="outline" cx="82" cy="82" r="72" />
      </Control>
    </>
  );
}

function KnobsArt(art: ArtProps) {
  return (
    <>
      <Body size={ART_SIZE.knobs} />
      {[[82, 46], [44, 110], [120, 110]].map(([x, y], index) => {
        const id = `knob-${index + 1}`;
        const live = art.live[id];
        return (
          <Control key={id} id={id} art={art}>
            {art.profile.lights[id] && <LightPath id={id} light={art.profile.lights[id]} d={`M${x - 24} ${y}a24 24 0 1 1 48 0a24 24 0 1 1 -48 0`} position={live?.value == null ? undefined : live.value / 100} />}
            <path d={ring(x, y, 28)} fill="none" stroke="#0b0a10" strokeWidth="5" strokeLinecap="round" />
            <path d={ring(x, y, 28)} fill="none" stroke={art.profile.bindings[id]?.turn && live?.value == null ? ACCENT : UNASSIGNED} strokeWidth="3" strokeLinecap="round" />
            {!!live?.value && <path className="level" d={ring(x, y, 28)} pathLength="100" strokeDasharray={`${live.value} 200`} fill="none" stroke={ACCENT} strokeWidth="3" strokeLinecap="round" />}
            <ellipse cx={x} cy={y + 5} rx="22" ry="21" opacity=".65" />
            <circle cx={x} cy={y} r="22" fill="url(#art-knob)" />
            <circle cx={x} cy={y} r="21.3" fill="none" stroke="#fff" strokeOpacity=".16" />
            <circle cx={x} cy={y} r="16.5" fill={live?.pressed ? 'url(#art-key-pressed)' : 'url(#art-knob-top)'} />
            <path className="turning" d={`M${x} ${y - 14.5}v7`} stroke="#fff" strokeWidth="2.2" strokeLinecap="round" style={{ transform: `rotate(${(live?.turn ?? 0) * DEGREES_PER_STEP}deg)`, transformOrigin: `${x}px ${y}px` }} />
            <circle className="outline" cx={x} cy={y} r="33" />
          </Control>
        );
      })}
    </>
  );
}

function KeysArt(art: ArtProps) {
  return (
    <>
      <Body size={ART_SIZE.keys} />
      {Array.from({ length: 15 }, (_, index) => {
        const id = `button-${index + 1}`;
        const x = 17 + (index % 5) * 54;
        const y = 16 + Math.floor(index / 5) * 54.5;
        const action = art.profile.bindings[id]?.press;
        const look = art.profile.looks[id];
        const widget = art.widget(id);
        const caption = widget ? undefined : look?.label || (action && !look?.image ? defaultCaption(action, art.names) : undefined);
        return (
          <Control key={id} id={id} art={art}>
            <rect x={x - 1.5} y={y} width="53" height="52" rx="9" fill="#040307" />
            <rect x={x} y={y} width="50" height="48" rx="8" fill={art.live[id]?.pressed ? 'url(#art-key-pressed)' : 'url(#art-key)'} stroke="#4b475b" strokeWidth=".8" />
            <Upright art={art} x={x + 25} y={y + 24}>
              {look?.image && <image href={look.image} x={x + 1} y={y} width="48" height="48" style={{ clipPath: 'inset(0 round 7px)' }} />}
              {look?.image && caption && <rect x={x + 1} y={y + 35} width="48" height="12.5" opacity=".66" />}
              {widget && look?.image && <rect x={x + 1} y={y} width="48" height="48" rx="7" fill={WIDGET_SHADE} />}
              {widget && <WidgetFace widget={widget} screen="key" color={keyColor(action, look)} x={x + 1} y={y} size={48} />}
              {action && !look?.image && !widget && <ActionIcon action={action} x={x + 15} y={y + 8} size={20} color={keyColor(action, look)} />}
              {caption && <text x={x + 25} y={y + (look?.image ? 44 : action ? 40.5 : 28)} textAnchor="middle" fontSize="9" fontWeight="600" fill="#e4e0ef">{clip(caption, 10)}</text>}
            </Upright>
            <path d={`M${x + 8} ${y + 1.2}h34`} stroke="#fff" opacity=".25" strokeLinecap="round" />
            <rect className="outline" x={x} y={y} width="50" height="48" rx="8" />
          </Control>
        );
      })}
    </>
  );
}

function FadersArt(art: ArtProps) {
  return (
    <>
      <Body size={ART_SIZE.faders} />
      {[36, 77, 118, 159, 200].map((x, index) => {
        const id = `fader-${index + 1}`;
        const value = art.live[id]?.value;
        // The position is unknown until the fader is moved: the cap stays faint.
        const y = 128 - Math.max(0, Math.min(100, value ?? 0)) * 0.92;
        return (
          <Control key={id} id={id} art={art}>
            <rect x={x - 19} y="14" width="38" height="136" fill="transparent" />
            {art.profile.lights[id] && <FaderLight id={id} light={art.profile.lights[id]} x={x} position={value == null ? undefined : value / 100} />}
            <rect x={x - 3} y="21" width="6" height="122" rx="3" fill="#040307" stroke="#3d394c" strokeWidth=".7" />
            {value != null && <rect x={x - 1.3} y={y} width="2.6" height={141 - y} rx="1.3" fill={ACCENT} />}
            <g opacity={value == null ? 0.4 : 1} transform={`translate(${x} ${y})`}>
              <rect x="-14" y="-5" width="28" height="23" rx="4" opacity=".6" filter="url(#art-soft)" />
              <path d="M-13 -12h26l2.5 8v13a3 3 0 0 1-3 3h-25a3 3 0 0 1-3-3v-13Z" fill="url(#art-cap)" stroke="#0b0a10" strokeWidth=".7" />
              <path d="M-12 -8.5h24M-13 -5.5h26M-13 6h26M-13 9h26" stroke="#000" opacity=".35" />
              <path d="M-14 0h28" stroke="#fff" strokeWidth="1.8" />
            </g>
            <rect className="outline" x={x - 19} y="14" width="38" height="136" rx="8" />
          </Control>
        );
      })}
    </>
  );
}

function RollerArt(art: ArtProps) {
  return (
    <>
      <Body size={ART_SIZE.roller} inset={7} />
      {[16, 97].map((x, index) => {
        const id = `roller-${index + 1}`;
        // One notch moves the grooves by a third of their distance.
        const shift = (((-(art.live[id]?.turn ?? 0) * 3) % 9) + 9) % 9;
        return (
          <Control key={id} id={id} art={art}>
            <rect x={x} y="16" width="77" height="30" rx="5" fill="url(#art-roll)" stroke="#050408" />
            <path d={[0, 1, 2, 3].map((row) => row * 9 + shift).filter((y) => y > 1 && y < 29).map((y) => `M${x + 1} ${16 + y}h75`).join('')} stroke="#000" strokeWidth="1.6" opacity=".45" />
            <path d={`M${x + 26} 49.5h25`} stroke={art.profile.bindings[id]?.turn ? ACCENT : UNASSIGNED} strokeWidth="2.5" strokeLinecap="round" />
            <rect className="outline" x={x - 3} y="13" width="83" height="36" rx="7" />
          </Control>
        );
      })}
    </>
  );
}

const ART: Record<ModuleId, (props: ArtProps) => ReactNode> = { dial: DialArt, knobs: KnobsArt, keys: KeysArt, faders: FadersArt, roller: RollerArt };

export function ModuleArt({ id, ...art }: ArtProps & { id: ModuleId }) {
  const Art = ART[id];
  return <svg viewBox={`0 0 ${ART_SIZE[id].join(' ')}`}><Art {...art} /></svg>;
}
