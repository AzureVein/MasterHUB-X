/** Names understood by `parse_shortcut` in crates/action-engine/src/shortcut.rs. */
const NAMED_KEYS: Record<string, string> = {
  Backspace: 'Backspace', Tab: 'Tab', Enter: 'Enter', NumpadEnter: 'Enter', Escape: 'Esc', Space: 'Spacja', PageUp: 'PageUp', PageDown: 'PageDown',
  End: 'End', Home: 'Home', ArrowLeft: 'Lewo', ArrowUp: 'Góra', ArrowRight: 'Prawo', ArrowDown: 'Dół', PrintScreen: 'PrintScreen', Insert: 'Insert', Delete: 'Delete',
  Semicolon: ';', Equal: 'Plus', Comma: ',', Minus: 'Minus', Period: '.', Slash: '/', Backquote: '`', BracketLeft: '[', Backslash: '\\', BracketRight: ']', Quote: "'",
};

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
  const key = /^Key([A-Z])$/.exec(press.code)?.[1] ?? /^Digit(\d)$/.exec(press.code)?.[1] ?? /^F([1-9]|1\d|2[0-4])$/.exec(press.code)?.[0] ?? NAMED_KEYS[press.code];
  if (!key) return null;
  return [press.ctrlKey && 'Ctrl', press.shiftKey && 'Shift', press.altKey && 'Alt', press.metaKey && 'Win', key].filter(Boolean).join(' + ');
}

export const SHORTCUT_KEY_NAMES = [...new Set(Object.values(NAMED_KEYS))];
