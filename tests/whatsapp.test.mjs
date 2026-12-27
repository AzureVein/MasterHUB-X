import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ANSWER_PLACES, placeText, SESSION_PLACES, STOP_PLACES } from '../src/claude.ts';
import { ACTIONS, defaultCaption } from '../src/model.ts';
import { chatParts, chatText, numberEnd, whatsappLook, WHATSAPP_KEYS } from '../src/whatsapp.ts';

test('a chat keeps its number and all lines of the message', () => {
  assert.deepEqual(chatParts('+48 600\nHi\nthere'), { number: '+48 600', text: 'Hi\nthere' });
  assert.equal(chatText({ number: '+48', text: '' }), '+48');
  assert.deepEqual(chatParts(chatText({ number: '1', text: 'a\nb' })), { number: '1', text: 'a\nb' });
  assert.equal(numberEnd('+48 600 000 123'), '…123');
  assert.equal(numberEnd('+4'), undefined);
});

test('the names of shortcuts are the same in the native part', () => {
  const plan = readFileSync(new URL('../crates/action-engine/src/plan.rs', import.meta.url), 'utf8');
  const list = plan.slice(plan.indexOf('const WHATSAPP_KEYS'), plan.indexOf('];', plan.indexOf('const WHATSAPP_KEYS')));
  assert.deepEqual([...list.matchAll(/\("([^"]+)", "/g)].map(([, name]) => name), WHATSAPP_KEYS);
});

test('a key shows the number of unread chats', () => {
  const look = (unread) => whatsappLook({ type: 'whatsappUnread' }, unread);
  assert.deepEqual([look(3).widget.value, look(0).widget.value, look(null).widget.value, look(undefined).widget.value], ['3', '0', '–', '–']);
  assert.deepEqual([Boolean(look(3).tint), Boolean(look(0).tint)], [true, false]);
  assert.deepEqual(whatsappLook({ type: 'web' }, 3), {});
});

test('places of sessions and answers say what they mean', () => {
  const sessions = [{ id: 'a', slot: 1, project: 'shop', state: 'done', tool: null, since: 1, terminal: false }];
  assert.match(placeText('claudeSession', 'Druga', sessions), /2.*shop/);
  assert.match(placeText('claudeSession', 'Pierwsza', sessions), /wolne/);
  for (const [type, places] of [['claudeSession', SESSION_PLACES], ['claudeStop', STOP_PLACES], ['claudeAnswer', ANSWER_PLACES]]) assert.equal(new Set(places.map((place) => placeText(type, place, []))).size, places.length);
  const caption = (type, param) => defaultCaption({ type, param }, () => undefined);
  assert.deepEqual([caption('claudeSession', 'Druga'), caption('claudeSession'), caption('claudeAnswer'), caption('claudeAnswer', 'Trzecia'), caption('whatsappKeys', 'Wycisz czat')], ['Sesja 2', ACTIONS.claudeSession.short, 'Odp. 1', 'Odp. 3', 'Wycisz czat']);
});
