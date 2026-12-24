import assert from 'node:assert/strict';
import { test } from 'node:test';
import { iconSource, siteOf } from '../src/model.ts';

const site = (param) => siteOf({ type: 'web', param });

test('only the home page of a website is asked for the icon', () => {
  assert.equal(site('youtube.com/feed?x=1'), 'https://youtube.com');
  assert.equal(site(' http://localhost:8123/api/webhook/abc '), 'http://localhost:8123');
  assert.equal(site('https://user:secret@example.com/a'), 'https://example.com');
  for (const none of ['', 'yout', 'ftp://example.com', 'https://', undefined]) assert.equal(site(none), undefined);
});

test('icons come from programs and websites only', () => {
  assert.equal(iconSource({ type: 'app', param: 'C:\\a.exe' }), 'C:\\a.exe');
  assert.equal(iconSource({ type: 'http', param: 'https://example.com' }), undefined);
});
