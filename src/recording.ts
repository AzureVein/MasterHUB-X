import { t } from './i18n.ts';
import type { InputEvent, MouseButton } from './types.ts';

/** Names of the Windows key codes that are not letters, digits or function keys. */
const KEYS: Record<number, string> = {
  0x08: 'Backspace', 0x09: 'Tab', 0x0D: 'Enter', 0x10: 'Shift', 0x11: 'Ctrl', 0x12: 'Alt', 0x13: 'Pause', 0x14: 'Caps Lock', 0x1B: 'Esc', 0x20: 'Spacja', 0x21: 'Page Up', 0x22: 'Page Down', 0x23: 'End', 0x24: 'Home',
  0x25: '←', 0x26: '↑', 0x27: '→', 0x28: '↓', 0x2C: 'Print Screen', 0x2D: 'Insert', 0x2E: 'Delete', 0x5B: 'Win', 0x5C: 'Win', 0x5D: 'Menu', 0x6A: 'Num *', 0x6B: 'Num +', 0x6D: 'Num -', 0x6E: 'Num .', 0x6F: 'Num /',
  0x90: 'Num Lock', 0x91: 'Scroll Lock', 0xA0: 'Shift', 0xA1: 'Shift', 0xA2: 'Ctrl', 0xA3: 'Ctrl', 0xA4: 'Alt', 0xA5: 'Alt Gr',
  0xBA: ';', 0xBB: '=', 0xBC: ',', 0xBD: '-', 0xBE: '.', 0xBF: '/', 0xC0: '`', 0xDB: '[', 0xDC: '\\', 0xDD: ']', 0xDE: "'", 0xE2: '\\',
};
const BUTTONS: Record<MouseButton, string> = { left: 'Lewy klik', right: 'Prawy klik', middle: 'Środkowy klik', x1: 'Klik wstecz', x2: 'Klik dalej' };

export function keyName(key: number): string {
  if ((key >= 0x30 && key <= 0x39) || (key >= 0x41 && key <= 0x5A)) return String.fromCharCode(key);
  if (key >= 0x60 && key <= 0x69) return `Num ${key - 0x60}`;
  if (key >= 0x70 && key <= 0x87) return `F${key - 0x6F}`;
  return KEYS[key] ? t(KEYS[key]) : t('Klawisz {0}', key);
}

/** One press, with the time in milliseconds since the previous one. `count` joins turns of the wheel. */
export interface Press { name: string; gap: number; count: number }

/** What the user pressed, in order. A held key repeats its press, but is shown once. */
export function presses(events: InputEvent[]): Press[] {
  const result: Press[] = [];
  const held = new Set<string>();
  let gap = 0;
  let turning = '';
  for (const event of events) {
    gap += event.after;
    if ('wheel' in event) {
      const name = event.horizontal ? (event.wheel > 0 ? t('Kółko w prawo') : t('Kółko w lewo')) : event.wheel > 0 ? t('Kółko w górę') : t('Kółko w dół');
      if (turning === name) { result[result.length - 1].count++; gap = 0; continue; }
      turning = name;
      result.push({ name, gap, count: 1 });
      gap = 0;
      continue;
    }
    const id = 'key' in event ? `${event.key}${event.extended ?? ''}` : event.button;
    if (event.up) { held.delete(id); continue; }
    if (held.has(id)) continue;
    held.add(id);
    turning = '';
    result.push({ name: 'key' in event ? keyName(event.key) : t(BUTTONS[event.button]), gap, count: 1 });
    gap = 0;
  }
  return result;
}
