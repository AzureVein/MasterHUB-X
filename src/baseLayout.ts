import type { ModuleId, ModulePlace } from './types.ts';

/** Cells of the Base 4×6 with the USB cable in the upper left corner. */
const BASE = { columns: 6, rows: 4 };

/** Measured in cells from the upper left corner of the whole drawing. */
export interface Box { x: number; y: number; width: number; height: number }
export interface BaseLayout {
  columns: number;
  rows: number;
  base: Box;
  modules: (Box & { id: ModuleId; turn: number })[];
}

/** Places the modules as they stand on the base. They may hang over its edge. `turn` is the turn of the base, clockwise in degrees. */
export function layoutOnBase(places: { id: ModuleId; place: ModulePlace }[], turn: number): BaseLayout {
  const left = Math.min(1, ...places.map(({ place }) => place.column));
  const top = Math.min(1, ...places.map(({ place }) => place.row));
  const columns = Math.max(BASE.columns + 1, ...places.map(({ place }) => place.column + place.width)) - left;
  const rows = Math.max(BASE.rows + 1, ...places.map(({ place }) => place.row + place.height)) - top;
  const turned = ({ x, y, width, height }: Box): Box => {
    switch (turn) {
      case 90: return { x: rows - y - height, y: x, width: height, height: width };
      case 180: return { x: columns - x - width, y: rows - y - height, width, height };
      case 270: return { x: y, y: columns - x - width, width: height, height: width };
      default: return { x, y, width, height };
    }
  };
  const onSide = turn % 180 !== 0;
  return {
    columns: onSide ? rows : columns, rows: onSide ? columns : rows,
    base: turned({ x: 1 - left, y: 1 - top, width: BASE.columns, height: BASE.rows }),
    modules: places.map(({ id, place }) => ({
      id, ...turned({ x: place.column - left, y: place.row - top, width: place.width, height: place.height }), turn: (place.turn + turn) % 360,
    })),
  };
}
