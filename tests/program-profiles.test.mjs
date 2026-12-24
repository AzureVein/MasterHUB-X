import assert from 'node:assert/strict';
import { test } from 'node:test';
import { followProgram, listRules, matchRule, readPrograms, removeRule, ruleName, setRule, titleKey } from '../src/programProfiles.ts';
import { newPage } from '../src/keyPages.ts';
import { exportProfiles, importProfiles, newProfile } from '../src/storage.ts';
import { endsRounds, newStep } from '../src/macros.ts';

const profile = (id, ...programs) => ({ ...newProfile(id, id), programs });
const all = [profile('desk'), profile('film', 'resolve.exe'), profile('photo', 'photoshop.exe')];
/** Visits programs one after another. `=id` is a choice of the user. */
const visit = (...steps) => visitPages(all, ...steps).map((place) => place.split('/')[0]);
/** The same with pages, as `profile/page`. */
const visitPages = (profiles, ...steps) => {
  let state = { place: { activeId: 'desk', page: 'root' }, auto: null };
  return steps.map((step) => {
    const [activeId, page = 'root'] = step.slice(1).split('/');
    state = step.startsWith('=') ? { ...state, place: { activeId, page } } : followProgram(profiles, state.place, state.auto, step);
    return `${state.place.activeId}/${state.place.page}`;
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
  assert.equal(followProgram(all, { activeId: 'film', page: 'root' }, { chosen: 'film', before: { activeId: 'gone', page: 'root' } }, 'chrome.exe').place.activeId, 'film');
});

test('a program belongs to one profile', () => {
  const changed = setRule(all, { program: 'resolve.exe', profileId: 'desk' });
  assert.deepEqual(changed.map(({ programs }) => programs), [['resolve.exe'], [], ['photoshop.exe']]);
  assert.equal(changed[2], all[2]);
  assert.deepEqual(removeRule(changed, 'resolve.exe')[0].programs, []);
});

const paged = [{ ...all[0], pages: [newPage('two', 'Two'), newPage('three', 'Three')] }, all[1], { ...all[2], pages: [newPage('brush', 'Brush')] }];
const rules = [['code.exe', 'desk', 'two'], ['excel.exe', 'desk'], ['photoshop.exe', 'photo', 'brush'], ['lightroom.exe', 'photo']]
  .reduce((profiles, [program, profileId, page]) => setRule(profiles, { program, profileId, page }), paged);

test('a program opens a page, and the previous one returns', () => {
  assert.deepEqual(visitPages(rules, '=desk/three', 'code.exe', 'chrome.exe'), ['desk/three', 'desk/two', 'desk/three']);
  assert.deepEqual(visitPages(rules, '=desk/three', 'photoshop.exe', 'code.exe', 'chrome.exe'), ['desk/three', 'photo/brush', 'desk/two', 'desk/three']);
  assert.deepEqual(visitPages(rules, 'photoshop.exe', 'lightroom.exe', 'chrome.exe'), ['photo/brush', 'photo/root', 'desk/root']);
  assert.deepEqual(visitPages(rules, '=desk/three', 'code.exe', 'excel.exe'), ['desk/three', 'desk/two', 'desk/three']);
});

test('a page opened by the user stays while the program needs only the profile', () => {
  assert.deepEqual(visitPages(rules, 'lightroom.exe', '=photo/brush', 'lightroom.exe', 'chrome.exe'), ['photo/root', 'photo/brush', 'photo/brush', 'desk/root']);
  assert.deepEqual(visitPages(rules, '=desk/two', 'code.exe', 'chrome.exe'), ['desk/two', 'desk/two', 'desk/two']);
});

test('rules are listed by name, and a removed page is forgotten', () => {
  assert.deepEqual(listRules(rules).map(({ program, page }) => [program, page]), [['code.exe', 'two'], ['excel.exe', undefined], ['lightroom.exe', undefined], ['photoshop.exe', 'brush'], ['resolve.exe', undefined]]);
  const gone = rules.map((item) => ({ ...item, pages: [] }));
  assert.deepEqual(visitPages(gone, 'photoshop.exe'), ['photo/root']);
  assert.equal(listRules(gone)[0].page, undefined);
  assert.deepEqual(setRule(rules, { program: 'code.exe', profileId: 'desk' })[0].programPages, {});
});

test('pages of programs are kept in a file', () => {
  const [desk] = importProfiles(exportProfiles([rules[0]], []), [], []).profiles;
  assert.deepEqual(desk.programPages, { 'code.exe': 'two' });
  assert.deepEqual(importProfiles(exportProfiles([rules[0]], []), rules, []).profiles[0].programPages, {});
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

test('a window title chooses a profile before the program does', () => {
  const profiles = setRule(setRule(setRule(all, { program: titleKey(' You  Tube'), profileId: 'film' }), { program: titleKey('You Tube Studio'), profileId: 'photo' }), { program: 'chrome.exe', profileId: 'desk' });
  const chosen = (program, title) => matchRule(profiles, program, title)?.owner.id;
  assert.equal(chosen('chrome.exe', 'Cats - YOU TUBE - Chrome'), 'film');
  assert.equal(chosen('chrome.exe', 'you tube studio - Chrome'), 'photo');
  assert.equal(chosen('chrome.exe', 'Mail - Chrome'), 'desk');
  assert.equal(chosen('notes.exe', 'Mail'), undefined);
  assert.equal(ruleName('title:YouTube'), 'okno „YouTube”');
  assert.deepEqual(readPrograms(['title:YouTube', 'title:youtube', 'title: ', 'Code.exe']), ['title:YouTube', 'code.exe']);
  const file = exportProfiles([profile('a', 'title:you tube', 'title:Mail')], []);
  assert.deepEqual(importProfiles(file, profiles, []).profiles[0].programs, ['title:Mail']);
});

test('the default profile returns instead of the previous one', () => {
  const profiles = [...all.map((item) => ({ ...item })), { ...profile('home'), isDefault: true }];
  assert.deepEqual(visitPages(profiles, 'resolve.exe', 'chrome.exe'), ['film/root', 'home/root']);
  assert.deepEqual(visitPages(profiles, '=photo', 'chrome.exe', 'resolve.exe', 'chrome.exe'), ['photo/root', 'photo/root', 'film/root', 'home/root']);
  assert.deepEqual(visitPages(profiles, '=home/two', 'resolve.exe', 'chrome.exe'), ['home/two', 'film/root', 'home/two']);
});
