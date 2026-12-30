import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ideaUrl, reportText, reportUrl } from '../src/report.ts';

const report = { version: '1.2.3', windows: 'Windows 11 25H2 (26200)', words: 'The dial is dark', state: 'IPS Dial: connected\n3 Knobs: missing', logs: 'first\nlast' };
const read = (url) => {
  const { searchParams, origin, pathname } = new URL(url);
  assert.equal(origin + pathname, 'https://github.com/a/b/issues/new');
  const { template, ...fields } = Object.fromEntries(searchParams);
  const form = readFileSync(new URL(`../.github/ISSUE_TEMPLATE/${template}`, import.meta.url), 'utf8');
  for (const id of Object.keys(fields)) assert.match(form, new RegExp(`id: ${id}\\b`));
  return fields;
};

test('a problem report and an idea fill only fields that the form has', () => {
  const { words, ...rest } = report;
  assert.deepEqual(read(reportUrl('https://github.com/a/b', report)), { ...rest, description: words });
  assert.deepEqual(read(reportUrl('https://github.com/a/b', { ...report, words: ' ', logs: '' })), { version: '1.2.3', windows: rest.windows, state: rest.state });
  assert.deepEqual(read(ideaUrl('https://github.com/a/b', 'A clock')), { problem: 'A clock' });
});

test('a long log loses its oldest lines', () => {
  const logs = Array.from({ length: 15 }, (_, index) => `${index} ${'ż'.repeat(150)}`).join('\n');
  const url = reportUrl('https://github.com/a/b', { ...report, logs });
  assert.ok(url.length <= 7500);
  assert.match(new URL(url).searchParams.get('logs'), /\n14 ż+$/);
});

test('the copied report has everything that was shown', () => {
  assert.equal(reportText(report, true), 'The dial is dark\n\nMasterHUB X 1.2.3, Windows 11 25H2 (26200)\n\nIPS Dial: connected\n3 Knobs: missing\n\nfirst\nlast');
  assert.equal(reportText(report, false), 'The dial is dark\n\nMasterHUB X 1.2.3');
});
