// Loaded only when the user opens the icon library, because it is large.
import { fab } from '@fortawesome/free-brands-svg-icons';
import { fas } from '@fortawesome/free-solid-svg-icons';
import type { IconShape } from './types';

export interface IconEntry extends IconShape {
  /** The name and other names, for searching. */
  words: string;
}

/** Shown before the others. */
const POPULAR = ('house gear play pause stop forward backward music volume-high volume-xmark microphone microphone-slash headphones headset video camera image film clapperboard tower-broadcast circle-dot '
  + 'desktop laptop display tv keyboard computer-mouse gamepad microchip memory hard-drive server wifi globe cloud folder folder-open file floppy-disk copy paste scissors trash pen paintbrush palette code terminal '
  + 'envelope message comment phone bell calendar clock stopwatch hourglass-half user users heart star bookmark flag thumbs-up fire bolt sun moon lightbulb temperature-half fan power-off lock unlock key shield-halved '
  + 'magnifying-glass sliders list check xmark plus minus rotate arrow-left arrow-right arrow-up arrow-down chart-line calculator cart-shopping mug-hot rocket robot layer-group download upload share-nodes link print').split(' ');

function entries(pack: typeof fas): IconEntry[] {
  // Old names of an icon point at the same definition.
  const unique = new Map(Object.values(pack).map((item) => [item.iconName, item]));
  return [...unique.values()].map(({ iconName, icon: [width, height, aliases, , path] }) => ({
    name: iconName, width, height, path: Array.isArray(path) ? path.join('') : path,
    words: [iconName, ...aliases.filter((alias) => typeof alias === 'string')].join(' '),
  })).sort((a, b) => a.name.localeCompare(b.name));
}

const rank = ({ name }: IconEntry) => { const place = POPULAR.indexOf(name); return place < 0 ? POPULAR.length : place; };
export const ICON_SETS = { icons: entries(fas).sort((a, b) => rank(a) - rank(b)), brands: entries(fab) };
