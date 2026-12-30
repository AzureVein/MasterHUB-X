import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SHORTCUT_KEY_NAMES, modifierText, shortcutText } from '../src/shortcut.ts';

const press = (code, ...modifiers) => ({ code, ctrlKey: modifiers.includes('ctrl'), shiftKey: modifiers.includes('shift'), altKey: modifiers.includes('alt'), metaKey: false });

test('a shortcut is written in a fixed order', () => {
  assert.equal(shortcutText(press('KeyZ', 'shift', 'ctrl')), 'Ctrl + Shift + Z');
  assert.equal(shortcutText(press('KeyL', 'ctrl', 'alt')), 'Ctrl + Alt + L');
  assert.equal(shortcutText(press('F12')), 'F12');
  assert.equal(shortcutText(press('Equal', 'ctrl')), 'Ctrl + Plus');
});

test('modifiers alone and unsupported keys do not finish recording', () => {
  assert.equal(shortcutText(press('ControlLeft', 'ctrl')), null);
  assert.equal(shortcutText(press('Numpad5')), null);
});

// The Rust test `understands_every_key_name_of_the_ui` reads the same file.
test('key names match the action engine', () => {
  assert.deepEqual(SHORTCUT_KEY_NAMES, JSON.parse(readFileSync(new URL('./shortcut-keys.json', import.meta.url), 'utf8')));
});

test('Shift, Ctrl, Alt and Win can be a shortcut of their own', () => {
  assert.deepEqual([modifierText(press('ShiftLeft', 'shift')), modifierText(press('AltRight', 'ctrl', 'alt')), modifierText(press('KeyA', 'shift'))], ['Shift', 'Ctrl + Alt', null]);
});
