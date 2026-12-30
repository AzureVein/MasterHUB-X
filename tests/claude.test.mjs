import test from 'node:test';
import assert from 'node:assert/strict';
import { claudeLook, claudeProblem, CLAUDE_OFF, commandPages, newSessionParts, newSessionText, NO_CLAUDE, optionsOf, promptList, promptParts, STOP_PLACES } from '../src/claude.ts';
import { runTool } from '../src/claudeTools.ts';
import { setLanguage } from '../src/i18n.ts';
import { faceOf } from '../src/looks.ts';
import { withClaudeSet } from '../src/musicSet.ts';
import { loadSettings, newProfile } from '../src/storage.ts';

setLanguage('pl');
const session = (id, slot, state, tool = null) => ({ id, slot, project: `Projekt ${id}`, state, tool, since: 0 });
const question = { id: 1, session: 'b', project: 'Projekt b', kind: 'permission', text: 'Read', options: [], until: 0 };
const state = { sessions: [session('a', 0, 'working'), session('b', 1, 'asks', 'mcp__files__Read')], front: 'b', question };
const names = () => undefined;
const still = { index: 0, active: false };

test('a session is found by its place or as the most urgent one', () => {
  const look = (param, all = state) => claudeLook({ type: 'claudeSession', param }, all);
  assert.deepEqual(look('Pierwsza').widget, { label: 'Projekt a', value: 'Pracuje' });
  assert.deepEqual(look('Najpilniejsza').widget, { label: 'Projekt b', value: 'Pyta', detail: 'Read' });
  assert.deepEqual(look(undefined).tint, '#b45309');
  assert.deepEqual([look('Piąta'), look('Najpilniejsza', NO_CLAUDE)], [{ status: 'missing' }, {}]);
});

test('the keys carry the answers only while Claude asks', () => {
  const look = (param, asked = question) => claudeLook({ type: 'claudeAnswer', param }, { ...state, question: asked });
  assert.deepEqual([look(undefined).caption, look('Druga').caption, look('W oknie Claude').caption], ['Zezwól', 'Odmów', 'W oknie Claude']);
  assert.notEqual(look('Pierwsza').tint, look('Druga').tint);
  assert.deepEqual([look('Trzecia'), look('Pierwsza', null)], [{ status: 'missing' }, { status: 'missing' }]);
  const choice = { ...question, kind: 'choice', options: ['Tak', 'Nie', 'Później'] };
  assert.equal(look('Trzecia', choice).caption, 'Później');
  assert.deepEqual(optionsOf(choice), choice.options);
});

test('a state colors the screen, but not over a background of the user', () => {
  const view = (look) => ({ ...newProfile('p', 'P'), bindings: { 'button-1': { press: { type: 'claudeSession' } } }, looks: look ? { 'button-1': look } : {} });
  const live = { widget: { label: 'Projekt', value: 'Pyta' }, tint: '#b45309' };
  assert.equal(faceOf(view(), 'button-1', still, names, live).fill, '#b45309');
  assert.equal(faceOf(view({ fill: '#101010' }), 'button-1', still, names, live).fill, '#101010');
  const answer = faceOf(view({ label: 'Moje', image: 'data:,' }), 'button-1', still, names, { caption: 'Zezwól', bare: true, tint: '#166534' });
  assert.deepEqual([answer.title, answer.image, answer.action, answer.fill, answer.own], ['Zezwól', undefined, undefined, '#166534', true]);
});

test('functions tell what is still off', () => {
  assert.match(claudeProblem({ type: 'claudeSession' }, CLAUDE_OFF), /stan sesji/);
  assert.match(claudeProblem({ type: 'claudeAnswer' }, { ...CLAUDE_OFF, on: true }), /odpowiadanie/);
  assert.equal(claudeProblem({ type: 'claudeSession' }, { ...CLAUDE_OFF, on: true }), null);
  assert.equal(claudeProblem({ type: 'play' }, CLAUDE_OFF), null);
  assert.deepEqual(loadSettings().claude, { profiles: false, assistant: false, provider: 'claude', commands: false });
  assert.match(claudeProblem({ type: 'claudeLimit' }, { ...CLAUDE_OFF, on: true }), /limit/);
  assert.equal(claudeProblem({ type: 'claudeLimit' }, { ...CLAUDE_OFF, limits: true }), null);
  assert.equal(claudeProblem({ type: 'claudeNew' }, CLAUDE_OFF), null);
});

test('a command is shown whole, on as many pages as it needs', () => {
  assert.deepEqual(commandPages('npm test'), [['npm test']]);
  const long = `git commit -m "${'word '.repeat(30)}" && rm -rf ${'x'.repeat(70)} 日本語日本語日本語日本語`;
  const pages = commandPages(long);
  assert.equal(pages.flat().join(''), long);
  assert.ok(pages.length > 2 && pages.every((page) => page.length <= 6) && pages.flat().every((line) => [...line.trimEnd()].length <= 20 && !line.startsWith(' ')));
  assert.deepEqual(optionsOf({ kind: 'command', options: [] }), ['Zezwól', 'Odmów']);
});

test('a prompt and a new session keep their parts', () => {
  assert.deepEqual(promptParts('Druga\na\nb'), { place: 'Druga', text: 'a\nb' });
  for (const parts of [{ folder: 'C:\\x', terminal: true, text: 'a\nb' }, { folder: 'C:\\x', terminal: false, text: 'a' }, { folder: 'C:\\x', terminal: false, text: '' }]) assert.deepEqual(newSessionParts(newSessionText(parts)), parts);
});

test('a prompt goes only to a session that waits', () => {
  const session = (state) => ({ sessions: [{ id: 'a', slot: 0, project: 'p', state, detail: null, since: 1 }], front: 'a', question: null, limits: { hours: null, week: null } });
  const look = (state) => claudeLook({ type: 'claudePrompt', param: '\nx' }, session(state)).status;
  assert.deepEqual(['ready', 'done', 'working', 'asks'].map(look), [undefined, undefined, 'missing', 'missing']);
  assert.equal(claudeLook({ type: 'claudePrompt', param: '\nx' }, NO_CLAUDE).status, 'missing');
});

test('only a working session in a terminal can be interrupted', () => {
  const state = { ...NO_CLAUDE, sessions: [{ id: 'a', slot: 0, project: 'p', state: 'working', tool: null, since: 1, terminal: false }, { id: 'b', slot: 1, project: 'q', state: 'working', tool: null, since: 1, terminal: true }] };
  assert.deepEqual(STOP_PLACES.slice(0, 4).map((param) => claudeLook({ type: 'claudeStop', param }, state).status), [undefined, 'missing', undefined, 'missing']);
  assert.deepEqual(promptList('Druga\n a \n\nb'), ['a', 'b']);
});

test('a limit tells how much is used and until when', () => {
  const state = { ...NO_CLAUDE, limits: { hours: { used: 91.6, resets: new Date(2030, 0, 1, 14, 30).getTime() }, week: null } };
  const { widget } = claudeLook({ type: 'claudeLimit', param: 'Pięć godzin' }, state);
  assert.deepEqual([widget.value, widget.unit, widget.detail, widget.alert], ['92', '%', 'do 14:30', true]);
  assert.equal(claudeLook({ type: 'claudeLimit', param: 'Tydzień' }, state).widget.value, '–');
});

test('the ready set takes whole rows of a new folder', () => {
  const { profile, pageId } = withClaudeSet(newProfile('p', 'P'), 'root', 'new');
  const { bindings } = profile.pages.find(({ id }) => id === pageId);
  assert.deepEqual([6, 10, 11, 15].map((key) => bindings[`button-${key}`].press.param), ['Pierwsza', 'Piąta', 'Pierwsza', 'W oknie Claude']);
  assert.equal(Object.keys(bindings).length, 10);
  assert.equal(profile.bindings['button-1'].press.type, 'keyFolder');
});

const programs = [{ name: 'Edytor', start: '"C:\\Edytor\\edytor.exe"', program: 'C:\\Edytor\\edytor.exe' }];
const own = { ...newProfile('one', 'Pierwszy'), bindings: { 'button-1': { press: { type: 'text', param: 'tajne hasło' } }, 'button-2': { press: { type: 'copy' } } }, looks: { 'button-2': { label: 'Kopia' } } };
const context = (more = {}) => ({ profiles: [own], activeId: 'one', macros: [{ id: 'm', name: 'Makro', steps: [] }], devices: [{ id: 'dial', state: 'ready' }], programs: async () => programs, check: async ({ type, param }) => type === 'keys' && !param.includes('+') ? 'zły skrót' : null, now: 5, ...more });
const run = (tool, args, more) => runTool(tool, args, context(more));

test('Claude sees profiles without private texts', async () => {
  const { text, change } = await run('get_profile', { profile: 'one' });
  assert.ok(!text.includes('tajne') && !change);
  assert.deepEqual(JSON.parse(text).controls, [{ control: 'button-1', does: [{ gesture: 'press', function: 'text' }] }, { control: 'button-2', does: [{ gesture: 'press', function: 'copy' }], label: 'Kopia' }]);
  const all = JSON.parse((await run('get_modules', {})).text);
  assert.deepEqual([all.modules[0], all.profiles[0].inUse, all.macros[0].id], [{ module: 'IPS Dial', connected: true }, true, 'm']);
  assert.equal(JSON.parse((await run('list_programs', { search: 'edyt' })).text).programs[0].app, programs[0].start);
  const functions = JSON.parse((await run('list_functions', { search: '' })).text).functions.map(({ id }) => id);
  assert.ok(functions.includes('volume') && !functions.includes('script') && !functions.includes('http'));
});

test('a change touches only the given controls', async () => {
  const { change } = await run('change_profile', { profile: 'one', controls: [{ control: 'button-3', function: 'keys', param: 'Ctrl + S', label: 'Zapisz', background: '#112233' }, { control: 'knob-1', function: 'volume' }, { control: 'button-2', color: '#FF0000' }, { control: 'button-4', show: 'cpu' }, { control: 'button-1', clear: true }] });
  const [{ bindings, looks }] = change.profiles;
  assert.deepEqual(bindings['button-3'], { press: { type: 'keys', param: 'Ctrl + S' } });
  assert.deepEqual([bindings['knob-1'].turn, bindings['button-1'], bindings['button-2']], [{ type: 'volume', param: 'Cały system' }, undefined, own.bindings['button-2']]);
  assert.deepEqual([looks['button-3'], looks['button-2'], looks['button-4'].show], [{ label: 'Zapisz', fill: '#112233' }, { label: 'Kopia', color: '#ff0000' }, { type: 'gauge', metric: 'cpu' }]);
  assert.ok(own.bindings['button-1'], 'the profile itself stays');
});

test('one mistake stops the whole change and all of them are told', async () => {
  const wrong = [
    { control: 'button-16', function: 'copy' }, { control: 'button-3', function: 'script', param: 'x.ps1' }, { control: 'button-4', function: 'app', param: 'cmd.exe /c del' }, { control: 'button-5', function: 'volume' },
    { control: 'button-6', function: 'web', param: 'file:///c:/x' }, { control: 'knob-1', label: 'X' }, { control: 'button-7', function: 'keys', param: 'S' }, { control: 'button-8', function: 'keyFolder', param: 'x' }, { control: 'button-9', function: 'copy', gesture: 'turn' },
  ];
  await assert.rejects(run('change_profile', { profile: 'one', controls: [{ control: 'button-10', function: 'copy' }, ...wrong] }), ({ message }) => wrong.every(({ control }) => message.includes(`${control}:`)) && !message.includes('button-10:'));
  await assert.rejects(run('change_profile', { profile: 'other', controls: [] }), /get_modules/);
  await assert.rejects(run('change_profile', { profile: 'one', controls: [{ control: 'dial', function: 'play' }] }, { profiles: [{ ...own, dialMenu: true }] }), /list of functions/);
});

test('a new profile gets pages and turns on with its program', async () => {
  const input = { name: 'Pierwszy', program: 'C:\\Edytor\\Edytor.exe', controls: [{ control: 'button-1', function: 'page', param: 'Druga' }, { control: 'button-2', function: 'app', param: programs[0].start }], pages: [{ name: 'Druga', controls: [{ control: 'button-1', function: 'page', param: 'root' }] }] };
  const { change } = await run('create_profile', input);
  const added = change.profiles[1];
  assert.deepEqual([added.name, added.programs, change.activeId, change.profiles[0]], ['Pierwszy 2', ['edytor.exe'], undefined, own]);
  assert.equal(added.bindings['button-1'].press.param, added.pages[0].id);
  assert.deepEqual([added.bindings['button-2'].press.name, added.pages[0].bindings['button-1'].press.param], ['Edytor', 'root']);
  const taken = await run('create_profile', { ...input, activate: true }, { profiles: [{ ...own, programs: ['edytor.exe'] }] });
  assert.deepEqual([taken.change.profiles[1].programs, taken.change.activeId], [[], 'profile-5']);
  await assert.rejects(run('create_profile', { ...input, pages: [{ name: 'Druga', controls: [{ control: 'dial', function: 'play' }] }] }), /only keys/);
});
