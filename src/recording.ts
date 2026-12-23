import { t } from './i18n.ts';
import type { InputEvent, MouseButton } from './types.ts';

/** Names of the Windows key codes that are not letters, digits or function keys. */
const KEYS: Record<number, string> = {
  0x08: 'Backspace', 0x09: 'Tab', 0x0D: 'Enter', 0x10: 'Shift', 0x11: 'Ctrl', 0x12: 'Alt', 0x13: 'Pause', 0x14: 'Caps Lock', 0x1B: 'Esc', 0x20: 'Spacja', 0x21: 'Page Up', 0x22: 'Page Down', 0x23: 'End', 0x24: 'Home',
  0x25: '←', 0x26: '↑', 0x27: '→', 0x28: '↓', 0x2C: 'Print Screen', 0x2D: 'Insert', 0x2E: 'Delete', 0x5B: 'Win', 0x5C: 'Win', 0x5D: 'Menu', 0x6A: 'Num *', 0x6B: 'Num +', 0x6D: 'Num -', 0x6E: 'Num .', 0x6F: 'Num /',
  0x90: 'Num Lock', 0x91: 'Scroll Lock', 0xA0: 'Shift', 0xA1: 'Shift', 0xA2: 'Ctrl', 0xA3: 'Ctrl', 0xA4: 'Alt', 0xA5: 'Alt Gr',
  0xBA: ';', 0xBB: '=', 0xBC: ',', 0xBD: '-', 0xBE: '.', 0xBF: '/', 0xC0: '`', 0xDB: '[', 0xDC: '\\', 0xDD: ']', 0xDE: "'", 0xE2: '\\',
};
const BUTTONS: Record<MouseButton, string> = { left: 'Lewy przycisk', right: 'Prawy przycisk', middle: 'Środkowy przycisk', x1: 'Przycisk wstecz', x2: 'Przycisk dalej' };

export function keyName(key: number): string {
  if ((key >= 0x30 && key <= 0x39) || (key >= 0x41 && key <= 0x5A)) return String.fromCharCode(key);
  if (key >= 0x60 && key <= 0x69) return `Num ${key - 0x60}`;
  if (key >= 0x70 && key <= 0x87) return `F${key - 0x6F}`;
  return KEYS[key] ? t(KEYS[key]) : t('Klawisz {0}', key);
}

const idOf = (event: InputEvent) => 'wheel' in event ? null : 'key' in event ? `${event.key}${event.extended ?? ''}` : event.button;

function eventName(event: InputEvent): string {
  if ('key' in event) return keyName(event.key);
  if ('button' in event) return t(BUTTONS[event.button]);
  if (event.horizontal) return event.wheel > 0 ? t('Kółko w prawo') : t('Kółko w lewo');
  return event.wheel > 0 ? t('Kółko w górę') : t('Kółko w dół');
}

/** One position on the list. A held key repeats its press, and the repeats are not shown. */
export interface Entry {
  /** Place in the recording. */
  index: number;
  name: string;
  kind: 'down' | 'up' | 'wheel';
  /** Milliseconds since the previous position. */
  gap: number;
  /** Time of the repeats that are not shown, included in `gap`. */
  hidden: number;
}

export function entries(events: InputEvent[]): Entry[] {
  const result: Entry[] = [];
  const held = new Set<string>();
  let hidden = 0;
  events.forEach((event, index) => {
    const id = idOf(event);
    if (id !== null && !('up' in event)) {
      if (held.has(id)) { hidden += event.after; return; }
      held.add(id);
    } else if (id !== null) held.delete(id);
    result.push({ index, name: eventName(event), kind: id === null ? 'wheel' : 'up' in event ? 'up' : 'down', gap: hidden + event.after, hidden });
    hidden = 0;
  });
  return result;
}

/** Changes the time before a position. Repeats of a held key that no longer fit in it are removed. */
export function withGap(events: InputEvent[], entry: Entry, gap: number): InputEvent[] {
  const previous = entries(events).filter(({ index }) => index < entry.index).at(-1)?.index ?? -1;
  const fits = gap >= entry.hidden;
  return events.flatMap((event, index) => index === entry.index ? [{ ...event, after: fits ? gap - entry.hidden : gap }] : !fits && index > previous && index < entry.index ? [] : [event]);
}

/** Places of a press, its repeats and its release, so that they are always changed together. */
function wholePress(events: InputEvent[], index: number): Set<number> {
  const id = idOf(events[index]);
  if (id === null) return new Set([index]);
  let current: number[] = [];
  for (const [at, event] of events.entries()) {
    if (idOf(event) !== id) continue;
    current.push(at);
    if (!('up' in event)) continue;
    if (current.includes(index)) break;
    current = [];
  }
  return new Set(current);
}

/** Another key or mouse button in the same place, with the same times. */
export function withKey(events: InputEvent[], index: number, pressed: InputEvent): InputEvent[] {
  if ('wheel' in pressed) return events;
  const { after: _after, up: _up, ...key } = pressed;
  const changed = wholePress(events, index);
  return events.map((event, at) => changed.has(at) ? { ...key, after: event.after, ...('up' in event ? { up: true as const } : {}) } as InputEvent : event);
}

/** Removes a press together with its release. The other events keep their times. */
export function withoutPress(events: InputEvent[], index: number): InputEvent[] {
  const removed = wholePress(events, index);
  const result: InputEvent[] = [];
  let skipped = 0;
  for (const [at, event] of events.entries()) {
    skipped += event.after;
    if (removed.has(at)) continue;
    result.push({ ...event, after: result.length ? skipped : 0 });
    skipped = 0;
  }
  return result;
}
