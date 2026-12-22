// Runs the Tauri CLI after building the HID transport, which is a separate program.
// `build` also puts the transport into the installer; without it the installed
// app cannot reach the hardware.
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeLicenses } from './licenses.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

function run(command, commandArgs) {
  const result = spawnSync(command, commandArgs, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const tauriCli = join(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');

if (args[0] === 'build') {
  run('cargo', ['build', '--release', '--locked', '-p', 'hardware-transport-windows']);
  const host = spawnSync('rustc', ['-vV'], { encoding: 'utf8' }).stdout.match(/^host: (.+)$/m)[1].trim();
  // Tauri expects the target name in the file and removes it when installing.
  const binaries = join(root, 'src-tauri', 'binaries');
  mkdirSync(binaries, { recursive: true });
  copyFileSync(
    join(root, 'target', 'release', 'hardware-transport-windows.exe'),
    join(binaries, `hardware-transport-windows-${host}.exe`),
  );
  writeLicenses(root, join(binaries, 'THIRD-PARTY-LICENSES.txt'));
  run(process.execPath, [tauriCli, 'build', '--config', 'src-tauri/tauri.bundle.conf.json', ...args.slice(1)]);
} else {
  if (args[0] === 'dev') run('cargo', ['build', '-p', 'hardware-transport-windows']);
  run(process.execPath, [tauriCli, ...args]);
}
