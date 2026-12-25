import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isNews, noteLines } from '../src/updates.ts';

test('notes of a version are shown without marks and without the installation', () => {
  assert.deepEqual(noteLines('### Added\r\n\r\n- **A key** that opens [a page](https://x.y), see `docs`.\r\nPlain text\r\n\r\n## Installation\r\n\r\nDownload'), [
    { kind: 'heading', text: 'Added' }, { kind: 'item', text: 'A key that opens a page, see docs.' }, { kind: 'text', text: 'Plain text' },
  ]);
  assert.deepEqual(noteLines(''), []);
});

test('each new version is announced once', () => {
  const stored = new Map();
  globalThis.localStorage = { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value) };
  assert.deepEqual([isNews({ version: '1.0.0' }), isNews({ version: '1.0.0' }), isNews({ version: '1.1.0' })], [true, false, true]);
});

test('the update file points at the installer of the release', () => {
  const folder = mkdtempSync(join(tmpdir(), 'update-'));
  try {
    writeFileSync(join(folder, 'sig'), 'abc=\n');
    writeFileSync(join(folder, 'notes'), '- News\n');
    const file = JSON.parse(execFileSync(process.execPath, ['scripts/update-file.mjs', 'v1.2.3', 'MasterHUB-X_1.2.3_x64-setup.exe', join(folder, 'sig'), join(folder, 'notes')], { encoding: 'utf8' }));
    assert.equal(file.version, '1.2.3');
    assert.equal(file.notes, '- News');
    const { endpoints } = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).plugins.updater;
    const repository = endpoints[0].replace(/\/releases\/.*/, '');
    assert.deepEqual(file.platforms, { 'windows-x86_64': { signature: 'abc=', url: `${repository}/releases/download/v1.2.3/MasterHUB-X_1.2.3_x64-setup.exe` } });
  } finally { rmSync(folder, { recursive: true }); }
});
