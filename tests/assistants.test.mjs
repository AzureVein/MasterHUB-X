import assert from 'node:assert/strict';
import test from 'node:test';
import { ASSISTANTS, nextProvider } from '../src/assistants.ts';
import { claudeLook, claudeProblem, CLAUDE_OFF, limitOf, NO_CLAUDE } from '../src/claude.ts';
import { usesAction } from '../src/actionOrder.ts';

test('turning goes round the assistants that are here, and a fader has a place for each', () => {
  const all = ['claude', 'codex', 'gemini'];
  assert.deepEqual([1, -1, 4].map((by) => nextProvider('claude', all, { by, to: null })), ['codex', 'gemini', 'codex']);
  assert.deepEqual([0, 50, 100].map((to) => nextProvider('claude', all, { by: null, to })), all);
  assert.equal(nextProvider('gemini', ['claude', 'codex'], { by: 1, to: null }), 'claude');
  assert.equal(nextProvider('claude', [], { by: 1, to: null }), 'claude');
});

test('the key of the assistant tells which one is chosen', () => {
  const caption = (param) => claudeLook({ type: 'assistant', param }, NO_CLAUDE, 'gemini').caption;
  assert.deepEqual([undefined, ...ASSISTANTS].map(caption), ['Gemini', 'Gemini', 'Claude', 'ChatGPT', 'Gemini']);
});

test('sessions and limits of other providers have their own names', () => {
  const session = { id: 'a', provider: 'codex', slot: 0, project: 'shop', state: 'working', tool: null, since: 1, terminal: false };
  assert.match(JSON.stringify(claudeLook({ type: 'claudeSession', param: 'Pierwsza' }, { ...NO_CLAUDE, sessions: [session] })), /ChatGPT/);
  const state = { ...NO_CLAUDE, limits: { hours: { used: 1, resets: 1 }, week: null }, codex: { hours: { used: 40, resets: 1 }, week: null } };
  assert.equal(claudeLook({ type: 'claudeLimit', param: 'ChatGPT: pięć godzin' }, state).widget.value, '40');
  assert.equal(claudeLook({ type: 'claudeLimit', param: 'ChatGPT: tydzień' }, state).widget.value, '–');
  const limit = { type: 'claudeLimit', param: 'ChatGPT: tydzień' };
  const profile = { bindings: {}, pages: [{ bindings: { 'button-1': { press: { type: 'play', second: limit } } } }] };
  assert.deepEqual(['codex', 'claude'].map((who) => usesAction([profile], (action) => limitOf(action) === who)), [true, false]);
  assert.deepEqual(['', 'Tydzień', 'ChatGPT: pięć godzin', 'ChatGPT: tydzień'].map((param) => limitOf({ type: 'claudeLimit', param })), ['claude', 'claude', 'codex', 'codex']);
});

test('sessions work when any of the programs tells about them', () => {
  const codex = { provider: 'codex', installed: true, on: true, answers: false, elsewhere: false, signedIn: true };
  assert.equal(claudeProblem({ type: 'claudeSession' }, CLAUDE_OFF, [codex]), null);
  assert.match(claudeProblem({ type: 'claudeAnswer' }, CLAUDE_OFF, [codex]), /odpowiadanie/);
  assert.equal(claudeProblem({ type: 'claudeAnswer' }, CLAUDE_OFF, [{ ...codex, answers: true }]), null);
  const limit = { type: 'claudeLimit', param: 'ChatGPT: tydzień' };
  assert.equal(claudeProblem(limit, CLAUDE_OFF, [codex]), null);
  assert.match(claudeProblem(limit, { ...CLAUDE_OFF, limits: true }, [{ ...codex, signedIn: false }]), /Codex/);
});
