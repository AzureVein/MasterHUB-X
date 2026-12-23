import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assignPrograms, followProgram, readPrograms } from '../src/programProfiles.ts';
import { exportProfiles, importProfiles, newProfile } from '../src/storage.ts';
import { endsRounds, newStep } from '../src/macros.ts';

const profile = (id, ...programs) => ({ ...newProfile(id, id), programs });
const all = [profile('desk'), profile('film', 'resolve.exe'), profile('photo', 'photoshop.exe')];
/** Visits programs one after another. `=id` is a choice of the user. */
const visit = (...steps) => {
  let state = { activeId: 'desk', auto: null };
  return steps.map((step) => {
    state = step.startsWith('=') ? { ...state, activeId: step.slice(1) } : followProgram(all, state.activeId, state.auto, step);
    return state.activeId;
  });
};

test('a program activates its profile, and the previous one returns', () => {
  assert.deepEqual(visit('chrome.exe', 'resolve.exe', 'chrome.exe'), ['desk', 'film', 'desk']);
  assert.deepEqual(visit('resolve.exe', 'photoshop.exe', 'chrome.exe'), ['film', 'photo', 'desk']);
});

test('a choice of the user stays until a program with its own profile comes', () => {
  assert.deepEqual(visit('resolve.exe', '=photo', 'chrome.exe', 'resolve.exe', 'chrome.exe'), ['film', 'photo', 'photo', 'film', 'photo']);
  assert.deepEqual(visit('=film', 'resolve.exe', 'chrome.exe'), ['film', 'film', 'film']);
});

test('a removed profile does not return', () => {
  assert.equal(followProgram(all, 'film', { chosen: 'film', before: 'gone' }, 'chrome.exe').activeId, 'film');
});

test('a program belongs to one profile', () => {
  const changed = assignPrograms(all, 'desk', ['resolve.exe', 'code.exe']);
  assert.deepEqual(changed.map(({ programs }) => programs), [['resolve.exe', 'code.exe'], [], ['photoshop.exe']]);
  assert.equal(changed[2], all[2]);
});

test('only file names of programs are read', () => {
  assert.deepEqual(readPrograms(['Code.exe', 'code.exe', 'C:\\a.exe', 'notes.txt', 5, null]), ['code.exe']);
  assert.deepEqual(readPrograms('code.exe'), []);
});

test('programs in a file do not take over those of the existing profiles', () => {
  const file = exportProfiles([profile('a', 'resolve.exe', 'code.exe'), profile('b', 'code.exe')], []);
  assert.deepEqual(importProfiles(file, all, []).profiles.map(({ programs }) => programs), [['code.exe'], []]);
});

test('a macro that locks the computer or puts it to sleep has one round', () => {
  assert.deepEqual(['lock', 'sleep', 'play', 'wait'].map((type) => endsRounds([newStep('play'), newStep(type)])), [true, true, false, false]);
});
