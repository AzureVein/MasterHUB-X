import { currentLanguage } from './i18n.ts';

/** Names understood by `parse_shortcut` in crates/action-engine/src/shortcut.rs. */
const NAMED_KEYS: Record<string, string> = {
  Backspace: 'Backspace', Tab: 'Tab', Enter: 'Enter', NumpadEnter: 'Enter', Escape: 'Esc', Space: 'Spacja', PageUp: 'PageUp', PageDown: 'PageDown',
  End: 'End', Home: 'Home', ArrowLeft: 'Lewo', ArrowUp: 'Góra', ArrowRight: 'Prawo', ArrowDown: 'Dół', PrintScreen: 'PrintScreen', Insert: 'Insert', Delete: 'Delete',
  Semicolon: ';', Equal: 'Plus', Comma: ',', Minus: 'Minus', Period: '.', Slash: '/', Backquote: '`', BracketLeft: '[', Backslash: '\\', BracketRight: ']', Quote: "'",
};
/** Not in the dictionary, because an arrow is `Up`, but the place of a text is `Top`. */
const ENGLISH_KEYS: Record<string, string> = { Spacja: 'Space', Lewo: 'Left', Góra: 'Up', Prawo: 'Right', Dół: 'Down' };
const keyName = (name: string | undefined) => name && currentLanguage() === 'en' ? ENGLISH_KEYS[name] ?? name : name;

export interface KeyPress {
  code: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

/** Text of the pressed shortcut, or null while only modifiers are down or the key is not supported. */
export function shortcutText(press: KeyPress): string | null {
  // The physical key, because Alt changes letters on the Polish keyboard.
  const key = /^Key([A-Z])$/.exec(press.code)?.[1] ?? /^Digit(\d)$/.exec(press.code)?.[1] ?? /^F([1-9]|1\d|2[0-4])$/.exec(press.code)?.[0] ?? keyName(NAMED_KEYS[press.code]);
  if (!key) return null;
  return [press.ctrlKey && 'Ctrl', press.shiftKey && 'Shift', press.altKey && 'Alt', press.metaKey && 'Win', key].filter(Boolean).join(' + ');
}

/** Ctrl, Shift, Alt and Win alone, for a shortcut without another key. Null for any other key. */
export function modifierText(press: KeyPress): string | null {
  if (!/^(Control|Shift|Alt|Meta)(Left|Right)$/.test(press.code)) return null;
  return [press.ctrlKey && 'Ctrl', press.shiftKey && 'Shift', press.altKey && 'Alt', press.metaKey && 'Win'].filter(Boolean).join(' + ') || null;
}

/** In both languages. */
export const SHORTCUT_KEY_NAMES = [...new Set(Object.values(NAMED_KEYS).flatMap((name) => [name, ENGLISH_KEYS[name] ?? name]))];

/** Programs accept them, but keyboards do not have them, so they never collide with anything. */
export const EXTRA_KEYS = Array.from({ length: 12 }, (_, index) => `F${index + 13}`);
/** Keeps Ctrl, Shift, Alt and Win of the shortcut. */
export function withExtraKey(shortcut: string, key: string): string {
  const modifiers = shortcut.split('+').map((name) => name.trim()).filter((name) => /^(ctrl|control|shift|alt|win)$/i.test(name));
  return [...modifiers, key].filter(Boolean).join(' + ');
}
