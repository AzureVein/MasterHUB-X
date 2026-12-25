import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reportUrl } from '../src/report.ts';

test('a problem report fills only fields that the form has', () => {
  const { searchParams, origin, pathname } = new URL(reportUrl('https://github.com/a/b', '1.2.3', 'Windows 11 25H2 (26200)', [{ label: 'IPS Dial', state: 'connected' }, { label: '3 Knobs', state: 'missing' }]));
  assert.equal(origin + pathname, 'https://github.com/a/b/issues/new');
  const { template, ...fields } = Object.fromEntries(searchParams);
  const form = readFileSync(new URL(`../.github/ISSUE_TEMPLATE/${template}`, import.meta.url), 'utf8');
  for (const id of Object.keys(fields)) assert.match(form, new RegExp(`id: ${id}\\b`));
  assert.deepEqual(fields, { version: '1.2.3', windows: 'Windows 11 25H2 (26200)', state: 'IPS Dial: connected\n3 Knobs: missing' });
});
