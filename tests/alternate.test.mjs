import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withSwitched } from '../src/alternate.ts';
import { removePage } from '../src/keyPages.ts';
import { macroUses, withoutMacro } from '../src/macros.ts';
import { withExtraKey } from '../src/shortcut.ts';
import { backupText, newProfile, readBackup } from '../src/storage.ts';

const press = { type: 'play', second: { type: 'macro', param: 'm' } };
const profile = { ...newProfile('a', 'A'), bindings: { 'button-1': { press }, 'button-2': { press: { type: 'macro', param: 'm', second: { type: 'stop' } } }, 'button-3': { press: { type: 'copy', second: { type: 'page', param: 'p' } } } }, pages: [{ id: 'p', name: 'P', bindings: {}, looks: {} }] };
const macro = (steps) => ({ id: 'm', name: 'M', steps, onError: 'stop', repeat: 'ignore', times: 1 });
const reread = (stored) => readBackup(backupText({ profiles: [profile], activeId: 'a', macros: [], rules: [], ...stored }));

test('the screens show the action of the next press', () => {
  assert.equal(withSwitched(profile, []), profile);
  const next = withSwitched(profile, [{ control: 'button-1', action: { ...press, second: { type: 'macro', param: 'm' } } }]);
  assert.deepEqual([next.bindings['button-1'].press, next.bindings['button-2']], [press.second, profile.bindings['button-2']]);
  // An action without settings comes back from the engine with an empty one.
  assert.equal(withSwitched(profile, [{ control: 'button-1', action: { ...press, param: null } }]).bindings['button-1'].press.type, 'macro');
});

test('the second action counts as a use of a macro and of a page', () => {
  assert.deepEqual(macroUses([profile], 'm').map(({ control }) => control), ['button-1', 'button-2']);
  assert.deepEqual(withoutMacro(profile, 'm').bindings, { 'button-1': { press: { type: 'play' } }, 'button-2': {}, 'button-3': profile.bindings['button-3'] });
  assert.deepEqual(removePage(profile, 'p').bindings['button-3'].press, { type: 'copy' });
});

test('two actions and conditions of steps are stored', () => {
  assert.deepEqual(reread({}).profiles[0].bindings, profile.bindings);
  const odd = { ...profile, bindings: { 'button-1': { press: { type: 'play', second: { type: 'timer', param: '5' } } } } };
  assert.deepEqual(reread({ profiles: [odd] }).profiles[0].bindings['button-1'].press, { type: 'play' });
  const steps = [{ wait: 500, when: { type: 'recording' } }, { action: { type: 'play' }, when: { type: 'running', program: 'obs64.exe' } }];
  assert.deepEqual(reread({ macros: [macro(steps)] }).macros[0].steps, steps);
  assert.deepEqual(reread({ macros: [macro([{ wait: 500, when: { type: 'unknown' } }])] }).macros[0].steps, [{ wait: 500 }]);
});

test('keys that keyboards do not have keep the modifiers', () => {
  assert.equal(withExtraKey('Ctrl + Shift + Z', 'F13'), 'Ctrl + Shift + F13');
  assert.equal(withExtraKey('F13', 'F24'), 'F24');
  assert.equal(withExtraKey('Alt + F13', ''), 'Alt');
});
