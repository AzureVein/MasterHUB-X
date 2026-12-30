import type { DragEvent, KeyboardEvent, ReactNode } from 'react';
import { stateOf, type DialStates } from './deck';
import { hasMenu } from './dialMenu';
import { controlsIn, kindOfModule, onFirst } from './units';
import { FaderLight, LightPath } from './LightGlow';
import { faceOf } from './looks';
import { controlName, defaultCaption, gestureFor, type NameLookup } from './model';
import { turnOf } from './orientation';
import { tileOf } from './songTile';
import { ScreenFace, clip, type Face } from './ScreenFace';
import type { ActionType, ModuleId, Profile } from './types';
import type { Displays } from './useDisplays';
import type { LiveStates } from './useHardware';

/** Cells of the base covered by each module. A cell is 31.5 mm wide: the dial and the knobs measure 63 × 63 mm, the keys 126.4 × 94.4 mm, the faders 126.5 × 63 mm and the roller 126 × 31.5 mm. */
export const MODULE_CELLS: Record<ModuleId, [width: number, height: number]> = {
  dial: [2, 2], knobs: [2, 2], keys: [4, 3], faders: [4, 2], roller: [4, 1],
};

/** Units used inside of each drawing. The proportions are the same as in `MODULE_CELLS`. */
const ART_SIZE: Record<ModuleId, [width: number, height: number]> = {
  dial: [164, 164], knobs: [164, 164], keys: [300, 225], faders: [328, 164], roller: [248, 62],
};

const DEGREES_PER_STEP = 15;
const ACCENT = '#a98bff';
const UNASSIGNED = '#3a3550';

export interface ArtProps {
  profile: Profile;
  live: LiveStates;
  dialStates: DialStates;
  /** `keys`, or `keys.2` for the next one. */
  module: string;
  content: Displays['live'];
  /** Shown on the dial for a moment instead of its own screen. */
  notices: Record<string, Face>;
  /** All screens while the screen saver is on. */
  saver?: Record<string, Face>;
  selected: string | null;
  /** Keys whose look changes together with the selected one. */
  also?: string[];
  dragged: ActionType | null;
  dropTarget: string | null;
  /** The control that is being dragged to another place. */
  moved: string | null;
  names: NameLookup;
  /** `more` adds the control to the selected ones. */
  onSelect: (control: string, more?: boolean) => void;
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
        <filter id="art-glow" x="-20" y="-20" width="380" height="240" filterUnits="userSpaceOnUse"><feGaussianBlur stdDeviation="5" /></filter>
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
  const fits = art.dragged ? hasMenu(art.profile, id) || gestureFor(id, art.dragged) !== undefined : false;
  const className = [
    'control', art.selected === id ? 'selected' : '', art.dragged ? (fits ? 'fits' : 'unfit') : '', art.dropTarget === id ? 'drop' : '', art.moved === id ? 'moved' : '', art.also?.includes(id) ? 'also' : '', art.selected !== id && art.selected?.startsWith('button-') && tileOf(art.profile, id)?.anchor === art.selected ? 'same-tile' : '',
  ].filter(Boolean).join(' ');
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    art.onSelect(id, event.ctrlKey);
  };
  const onDragOver = (event: DragEvent) => {
    if (!fits) return;
    event.preventDefault();
    if (art.dropTarget !== id) art.onDragOver(id);
  };
  return (
    <g role="button" tabIndex={0} aria-label={controlName(id)} aria-pressed={art.selected === id || Boolean(art.also?.includes(id))} data-control={id} className={className}
      onClick={(event) => art.onSelect(id, event.ctrlKey)} onKeyDown={onKeyDown}
      onDragOver={onDragOver} onDragLeave={() => art.onDragOver(null)} onDrop={(event) => { event.preventDefault(); if (fits) art.onDrop(id); }}>
      {children}
    </g>
  );
}

/** Keeps the contents of a screen upright when the modules are rotated. */
function Upright({ art, id, x, y, children }: { art: ArtProps; id: string; x: number; y: number; children: ReactNode }) {
  const turn = turnOf(art.profile, id);
  return <g transform={turn ? `rotate(${-turn} ${x} ${y})` : undefined}>{children}</g>;
}

const NAME_SIZE = 9;
/** What the control does, written below it. The text stays below and upright when the module is turned. */
function Name({ art, id, module, x, y, half: [width, height], room }: { art: ArtProps; id: string; module: string; x: number; y: number; /** Half of the width and height of the control. */ half: [number, number]; /** For the text, lengthwise and across the module. */ room: [number, number] }) {
  const own = art.profile.bindings[id];
  const action = own?.turn ?? own?.press;
  if (!action) return null;
  const turn = turnOf(art.profile, module);
  const across = turn % 180 !== 0;
  const angle = turn * Math.PI / 180;
  const away = (across ? width : height) + NAME_SIZE / 2 + 1;
  const [left, top] = [x + Math.sin(angle) * away, y + Math.cos(angle) * away];
  return <text className="art-name" x={left} y={top} transform={turn ? `rotate(${-turn} ${left} ${top})` : undefined} fontSize={NAME_SIZE} textAnchor="middle" dominantBaseline="central">{clip(defaultCaption(action, art.names), NAME_SIZE, room[across ? 1 : 0], 'Segoe UI', 600)}</text>;
}

function DialArt(art: ArtProps) {
  const [id] = controlsIn(art.module);
  const face = art.saver?.[id] ?? art.notices[id] ?? faceOf(art.profile, id, stateOf(art.dialStates, id), art.names, art.content(id));
  const widget = face.widget;
  const turns = !hasMenu(art.profile, id) && art.profile.bindings[id]?.turn;
  const live = art.live[id];
  return (
    <>
      <Body size={ART_SIZE.dial} inset={7} />
      <Control id={id} art={art}>
        <circle cx="82" cy="85" r="71" opacity=".5" />
        <circle cx="82" cy="82" r="71" fill="url(#art-ring)" />
        <path className="turning" d="M82 13V19" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" style={{ transform: `rotate(${(live?.turn ?? 0) * DEGREES_PER_STEP}deg)`, transformOrigin: '82px 82px' }} />
        <circle cx="82" cy="82" r="62.5" fill="#050409" />
        <circle cx="82" cy="82" r="60" fill={live?.pressed ? 'url(#art-key-pressed)' : 'url(#art-screen)'} />
        {!widget && !face.menu && !face.moment && !face.song && <path d={ring(82, 82, 50)} fill="none" stroke={turns ? ACCENT : UNASSIGNED} strokeWidth="4" strokeLinecap="round" />}
        <Upright art={art} id={art.module} x={82} y={82}><ScreenFace face={face} size={120} x={22} y={22} withImage /></Upright>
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
        const id = controlsIn(art.module)[index];
        const live = art.live[id];
        return (
          <Control key={id} id={id} art={art}>
            {(art.profile.lights[id] ?? art.profile.lights[onFirst(id)]) && <LightPath id={id} light={(art.profile.lights[id] ?? art.profile.lights[onFirst(id)])} d={`M${x - 24} ${y}a24 24 0 1 1 48 0a24 24 0 1 1 -48 0`} position={live?.value == null ? undefined : live.value / 100} />}
            <path d={ring(x, y, 28)} fill="none" stroke="#0b0a10" strokeWidth="5" strokeLinecap="round" />
            <path d={ring(x, y, 28)} fill="none" stroke={art.profile.bindings[id]?.turn && live?.value == null ? ACCENT : UNASSIGNED} strokeWidth="3" strokeLinecap="round" />
            {!!live?.value && <path className="level" d={ring(x, y, 28)} pathLength="100" strokeDasharray={`${live.value} 200`} fill="none" stroke={ACCENT} strokeWidth="3" strokeLinecap="round" />}
            <ellipse cx={x} cy={y + 5} rx="22" ry="21" opacity=".65" />
            <circle cx={x} cy={y} r="22" fill="url(#art-knob)" />
            <circle cx={x} cy={y} r="21.3" fill="none" stroke="#fff" strokeOpacity=".16" />
            <circle cx={x} cy={y} r="16.5" fill={live?.pressed ? 'url(#art-key-pressed)' : 'url(#art-knob-top)'} />
            <path className="turning" d={`M${x} ${y - 14.5}v7`} stroke="#fff" strokeWidth="2.2" strokeLinecap="round" style={{ transform: `rotate(${(live?.turn ?? 0) * DEGREES_PER_STEP}deg)`, transformOrigin: `${x}px ${y}px` }} />
            <circle className="outline" cx={x} cy={y} r="33" />
            <Name art={art} id={id} module={art.module} x={x} y={y} half={turnOf(art.profile, art.module) ? [31, 30] : [27, 25]} room={[66, 60]} />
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
        const id = controlsIn(art.module)[index];
        const x = 17 + (index % 5) * 54;
        const y = 28 + Math.floor(index / 5) * 60;
        const face = art.saver?.[id] ?? faceOf(art.profile, id, stateOf(art.dialStates, id), art.names, art.content(id));
        return (
          <Control key={id} id={id} art={art}>
            <rect x={x - 1.5} y={y} width="53" height="52" rx="9" fill="#040307" />
            <rect x={x} y={y} width="50" height="48" rx="8" fill={art.live[id]?.pressed ? 'url(#art-key-pressed)' : 'url(#art-key)'} stroke="#4b475b" strokeWidth=".8" />
            <Upright art={art} id={art.module} x={x + 25} y={y + 24}>
              <ScreenFace face={face} size={48} x={x + 1} y={y} withImage />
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
      {[48, 106, 164, 222, 280].map((x, index) => {
        const id = controlsIn(art.module)[index];
        const value = art.live[id]?.value;
        // The position is unknown until the fader is moved: the cap stays faint.
        const y = 128 - Math.max(0, Math.min(100, value ?? 0)) * 0.92;
        return (
          <Control key={id} id={id} art={art}>
            <rect x={x - 26} y="14" width="52" height="136" fill="transparent" />
            {(art.profile.lights[id] ?? art.profile.lights[onFirst(id)]) && <FaderLight id={id} light={(art.profile.lights[id] ?? art.profile.lights[onFirst(id)])} x={x} position={value == null ? undefined : value / 100} />}
            <rect x={x - 3} y="21" width="6" height="122" rx="3" fill="#040307" stroke="#3d394c" strokeWidth=".7" />
            {value != null && <rect x={x - 1.3} y={y} width="2.6" height={141 - y} rx="1.3" fill={ACCENT} />}
            <g opacity={value == null ? 0.4 : 1} transform={`translate(${x} ${y})`}>
              <rect x="-14" y="-5" width="28" height="23" rx="4" opacity=".6" filter="url(#art-soft)" />
              <path d="M-13 -12h26l2.5 8v13a3 3 0 0 1-3 3h-25a3 3 0 0 1-3-3v-13Z" fill="url(#art-cap)" stroke="#0b0a10" strokeWidth=".7" />
              <path d="M-12 -8.5h24M-13 -5.5h26M-13 6h26M-13 9h26" stroke="#000" opacity=".35" />
              <path d="M-14 0h28" stroke="#fff" strokeWidth="1.8" />
            </g>
            <rect className="outline" x={x - 26} y="14" width="52" height="136" rx="8" />
            <Name art={art} id={id} module={art.module} x={x} y={82} half={[16, 61]} room={[54, 120]} />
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
      {[17, 127].map((x, index) => {
        // The name is always below the roller.
        const top = turnOf(art.profile, art.module) === 180 ? 20 : 12;
        const id = controlsIn(art.module)[index];
        // One notch moves the grooves by a third of their distance.
        const shift = (((-(art.live[id]?.turn ?? 0) * 3) % 9) + 9) % 9;
        return (
          <Control key={id} id={id} art={art}>
            <rect x={x} y={top} width="104" height="30" rx="5" fill="url(#art-roll)" stroke="#050408" />
            <path d={[0, 1, 2, 3].map((row) => row * 9 + shift).filter((y) => y > 1 && y < 29).map((y) => `M${x + 1} ${top + y}h102`).join('')} stroke="#000" strokeWidth="1.6" opacity=".45" />
            {!art.profile.bindings[id]?.turn && <path d={`M${x + 39} ${top === 12 ? 48.5 : 13.5}h26`} stroke={UNASSIGNED} strokeWidth="2.5" strokeLinecap="round" />}
            <rect className="outline" x={x - 3} y="8" width="110" height="46" rx="7" />
            <Name art={art} id={id} module={art.module} x={x + 52} y={top + 15} half={[45, 17]} room={[100, 48]} />
          </Control>
        );
      })}
    </>
  );
}

const ART: Record<ModuleId, (props: ArtProps) => ReactNode> = { dial: DialArt, knobs: KnobsArt, keys: KeysArt, faders: FadersArt, roller: RollerArt };

export function ModuleArt({ id: module, ...art }: Omit<ArtProps, 'module'> & { id: string }) {
  const id = kindOfModule(module);
  const Art = ART[id];
  return <svg viewBox={`0 0 ${ART_SIZE[id].join(' ')}`}><Art {...art} module={module} /></svg>;
}
