import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apiCommand, validPort } from '../src/api.ts';
import { readRequest, requestServer, requestText } from '../src/http.ts';
import { defaultCaption, paramText } from '../src/model.ts';

test('a request keeps its content also with several lines', () => {
  const request = { method: 'PUT', headers: 'Authorization: Bearer x\nX-Id: 5', address: 'https://example.com/a', body: '{\n  "a": 1\n}' };
  assert.deepEqual(readRequest(requestText(request)), request);
  assert.deepEqual(readRequest(undefined), { method: 'POST', headers: '', address: '', body: '' });
  assert.equal(readRequest('TRACE\nx').method, 'POST');
  assert.equal(requestText({ method: 'GET', address: 'a\r\nb', body: '' }), 'GET\nab\n');
});

test('only the server of a request is shown', () => {
  const action = { type: 'http', param: 'POST\nhttps://hooks.example.com:8443/services/secret?key=1\n{}' };
  assert.equal(paramText(action, () => undefined), 'hooks.example.com:8443');
  assert.equal(defaultCaption(action, () => undefined), 'HTTP');
  assert.equal(requestServer('POST\n\n'), '');
});

test('a command for another program has nothing but simple parts', () => {
  assert.equal(apiCommand({ kind: 'macros', id: 'macro-1' }, 41990, 'ab12'), 'curl.exe -X POST -H "Authorization: Bearer ab12" http://127.0.0.1:41990/v1/macros/macro-1/start');
  assert.match(apiCommand({ kind: 'profiles', id: 'p' }, 5000, 'a'), /:5000\/v1\/profiles\/p\/activate$/);
  for (const id of ['', 'a b', 'a"&calc', 'a/../b', 'a\nb']) assert.equal(apiCommand({ kind: 'macros', id }, 41990, 'a'), null, id);
  assert.equal(apiCommand({ kind: 'macros', id: 'a' }, 41990, 'x"y'), null);
});

test('ports of system services are not offered', () => {
  assert.deepEqual([80, 1023, 1024, 41990, 65535, 65536, 5000.5, '5000', undefined].map(validPort), [false, false, true, true, true, false, false, false, false]);
});
