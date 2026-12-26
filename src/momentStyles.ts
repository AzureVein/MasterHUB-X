/** How the dial shows what has just happened. */
export const MOMENT_STYLES = [['ring', 'Pierścień'], ['cover', 'Okładka'], ['neon', 'Neon'], ['minimal', 'Minimalny'], ['ticks', 'Kreski'], ['fill', 'Wypełnienie']] as const;
export type MomentStyle = (typeof MOMENT_STYLES)[number][0];

/** How the time that is left goes away in each of them. The native part draws it, so that it moves smoothly.
 * `arc`: from an angle, clockwise from the top, over so many degrees. `x` and `y`: from one place to another, in pixels of the dial. */
export const SWEEPS = {
  ring: ['arc', 225, 270], cover: ['arc', 0, 360], neon: ['arc', 0, 360], ticks: ['arc', 0, 360], minimal: ['x', 60, 180], fill: ['y', 240, 0],
} as const satisfies Record<MomentStyle, readonly ['arc' | 'x' | 'y', number, number]>;
