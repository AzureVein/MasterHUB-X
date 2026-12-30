import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { layoutOnBase, type Box } from './baseLayout';
import type { DialStates } from './deck';
import { kindOfModule } from './units';
import { t } from './i18n';
import { BaseLight } from './LightGlow';
import { deviceStateLabel, moduleTitle, type NameLookup } from './model';
import { ArtDefs, MODULE_CELLS, ModuleArt, type ArtProps } from './ModuleArt';
import { baseTurn, turnOf } from './orientation';
import type { Face } from './ScreenFace';
import type { OpenSheet } from './sheet';
import type { EditProfile, ModuleId, Profile } from './types';
import type { Displays } from './useDisplays';
import type { Hardware } from './useHardware';

const CAPTION_HEIGHT = 30;
/** Width of one cell of the base before scaling. */
const CELL = 75;

const moduleSize = (id: string, profile: Profile): [number, number] => {
  const [width, height] = MODULE_CELLS[kindOfModule(id)].map((cells) => cells * CELL);
  return turnOf(profile, id) % 180 ? [height, width] : [width, height];
};

/** Splits the modules into rows so that the widest row is as narrow as possible. */
function splitRows(profile: Profile, order: string[]): string[][] {
  if (profile.rows === 1) return [order];
  const width = (row: string[]) => row.reduce((sum, id) => sum + moduleSize(id, profile)[0] + profile.moduleGap, 0);
  const widest = (at: number) => Math.max(width(order.slice(0, at)), width(order.slice(at)));
  const cuts = order.slice(1).map((_, index) => index + 1);
  const best = cuts.reduce((a, b) => widest(b) < widest(a) ? b : a);
  return [order.slice(0, best), order.slice(best)];
}


export interface StageProps {
  /** The active profile with the keys of the open page. */
  profile: Profile;
  /** The same page as the modules show it now. */
  screens: Profile;
  names: NameLookup;
  hardware: Hardware;
  dialStates: DialStates;
  displays: Displays;
  /** Shown on the dials for a moment instead of their own screens. */
  notices: Record<string, Face>;
  /** The base of a control and its name there. */
  locate: (control: string) => { hub: number; control: string } | undefined;
  /** The base in the window. */
  focus: number;
  onHub: (index: number) => void;
  /** A list that has taken the keys for a while. */
  sheet?: OpenSheet;
  /** Puts other pictures on all screens, for the test of the modules. */
  onFaces?: (faces?: Record<string, Face>) => void;
}
interface OwnProps extends StageProps, Pick<ArtProps, 'selected' | 'onSelect'>, Partial<Pick<ArtProps, 'also' | 'dragged' | 'dropTarget' | 'moved' | 'onDragOver' | 'onDrop'>> {
  /** The module that is being edited. */
  current?: string;
  /** Modules can be moved. */
  onReorder?: EditProfile;
  overlay?: ReactNode;
  /** The base can be clicked. */
  onBase?: () => void;
  onPointerDown?: (event: PointerEvent) => void;
  onContextMenu?: (event: MouseEvent) => void;
  onDoubleClick?: (event: MouseEvent) => void;
}

/** The modules as they stand on the desk, with everything that they show now. */
export function Stage({ profile, screens, names, hardware, dialStates, displays, notices, selected, also, onSelect, dragged = null, dropTarget = null, moved = null, onDragOver = () => {}, onDrop = () => {}, current, onReorder, overlay, onBase: onBaseClick, onPointerDown, onContextMenu, onDoubleClick }: OwnProps) {
  const arranging = onReorder !== undefined;
  const [draggedModule, setDraggedModule] = useState<ModuleId | null>(null);
  const [area, setArea] = useState({ width: 1000, height: 600 });
  const areaRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setArea({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(areaRef.current!);
    return () => observer.disconnect();
  }, []);

  const dropModule = (target: ModuleId) => {
    if (!draggedModule || draggedModule === target) return;
    onReorder!((current) => {
      const order = current.moduleOrder.filter((id) => id !== draggedModule);
      order.splice(current.moduleOrder.indexOf(target), 0, draggedModule);
      return { ...current, moduleOrder: order };
    }, { message: t('Zmieniono kolejność modułów') });
  };

  const places = useMemo(() => hardware.devices.flatMap(({ id, place }) => place ? [{ id, place }] : []), [hardware.devices]);
  /** The next modules of a kind stand beside the first one. */
  const order = profile.moduleOrder.flatMap((kind) => { const own = hardware.devices.filter(({ id }) => kindOfModule(id) === kind).map(({ id }) => id); return own.length ? own : [kind as string]; });
  const onBase = profile.rows === 'base' && places.length > 0 ? layoutOnBase(places, baseTurn(profile)) : null;
  // Modules that are not on the base stand below it, or beside it when it is taller than wide.
  const loose = order.filter((id) => !places.some((item) => item.id === id));
  const rows = onBase ? (loose.length ? [loose] : []) : splitRows(profile, order);
  const gap = profile.moduleGap;
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  const beside = onBase !== null && rows.length > 0 && baseTurn(profile) % 180 !== 0;
  const blocks = beside ? 1 : rows.length + (onBase ? 1 : 0);
  const baseWidth = onBase ? onBase.columns * CELL : 0;
  const baseHeight = onBase ? onBase.rows * CELL : 0;
  const rowsHeight = sum(rows.map((row) => Math.max(...row.map((id) => moduleSize(id, profile)[1]))));
  const scale = Math.max(0.3, Math.min(1.7,
    ...rows.map((row) => (area.width - 56 - gap * (row.length - (beside ? 0 : 1))) / ((beside ? baseWidth : 0) + sum(row.map((id) => moduleSize(id, profile)[0])))),
    ...(onBase ? [(area.width - 56) / baseWidth] : []),
    (area.height - 48 - gap * (blocks - 1) - CAPTION_HEIGHT * rows.length) / (beside ? Math.max(baseHeight, rowsHeight) : baseHeight + rowsHeight),
  ));
  const cells = ({ x, y, width, height }: Box): CSSProperties => ({ left: x * CELL * scale, top: y * CELL * scale, width: width * CELL * scale, height: height * CELL * scale });
  const artOf = (id: string) => <ModuleArt id={id} profile={screens} live={hardware.live} dialStates={dialStates} content={displays.live} saver={displays.cover?.faces} names={names} {...{ notices, selected, also, dragged, dropTarget, moved, onSelect, onDragOver, onDrop }} />;

  const moduleNote = (id: string) => {
    const device = hardware.devices.find((item) => item.id === id);
    if (!device || hardware.phase !== 'on' || device.state === 'ready') return '';
    return deviceStateLabel(device).toLowerCase();
  };

  const { base } = screens.lights;
  return (
    <section className={`stage ${arranging && !onBase ? 'arranging' : ''}`} aria-label={t('Moduły')} style={{ '--light': base?.effect ? base.color : '#8b66f6' } as CSSProperties}>
      <ArtDefs />
      <div className="stage-area" ref={areaRef} onPointerDown={onPointerDown} onContextMenu={onContextMenu}>{overlay}<div className={`rig ${beside ? 'beside' : ''}`} style={{ gap }}>
          {onBase ? (
            <div className="base-grid" style={{ width: baseWidth * scale, height: baseHeight * scale }}>
              <div className={`base-plate ${selected === 'base' ? 'selected' : ''}`} style={cells(onBase.base)} {...(onBaseClick ? { role: 'button', tabIndex: 0, 'aria-label': t('Baza'), onClick: onBaseClick, onKeyDown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onBaseClick(); } } } : {})}>{screens.lights.base && <BaseLight light={screens.lights.base} />}</div>
              {onBase.modules.map(({ id, turn, ...box }) => {
                // A narrow gap shows where one module ends.
                const [width, height] = MODULE_CELLS[kindOfModule(id)].map((size) => size * CELL * scale * 0.98);
                return (
                  <figure key={id} data-module={id} aria-label={moduleTitle(id)} className={`module on-base ${current === id ? 'current' : ''}`} style={cells(box)}>
                    <div className="module-art" style={{ height: '100%' }} onDoubleClick={onDoubleClick}>
                      <div style={{ position: 'absolute', left: '50%', top: '50%', width, height, transform: `translate(-50%, -50%) rotate(${turn}deg)` }}>{artOf(id)}</div>
                    </div>
                  </figure>
                );
              })}
            </div>
          ) : screens.lights.base && <BaseLight light={screens.lights.base} />}
          {rows.map((row) => (
            <div className="module-row" key={row.join()} style={{ gap }}>
              {row.map((id) => {
                const [width, height] = moduleSize(id, profile).map((size) => size * scale);
                const note = moduleNote(id);
                const turn = turnOf(profile, id);
                const art: CSSProperties = turn
                  ? { position: 'absolute', left: '50%', top: '50%', width: turn % 180 ? height : width, height: turn % 180 ? width : height, transform: `translate(-50%, -50%) rotate(${turn}deg)` }
                  : { width, height };
                return (
                  <figure key={id} data-module={id} draggable={arranging && !onBase} style={{ width }}
                    className={`module ${draggedModule === kindOfModule(id) ? 'dragged' : ''} ${current === id ? 'current' : ''}`}
                    onDragStart={(event) => { event.dataTransfer.setData('text/plain', id); event.dataTransfer.effectAllowed = 'move'; setDraggedModule(kindOfModule(id)); }}
                    onDragEnd={() => setDraggedModule(null)}
                    onDragOver={(event) => { if (draggedModule) event.preventDefault(); }}
                    onDrop={(event) => { if (draggedModule) { event.preventDefault(); dropModule(kindOfModule(id)); setDraggedModule(null); } }}>
                    <div className="module-art" style={{ height }} onDoubleClick={onDoubleClick}>
                      <div style={art}>
                        {artOf(id)}
                      </div>
                    </div>
                    <figcaption style={{ height: CAPTION_HEIGHT }}><span>{moduleTitle(id)}</span>{note && <small>{note}</small>}</figcaption>
                  </figure>
                );
              })}
            </div>
          ))}
        </div></div>
    </section>
  );
}
