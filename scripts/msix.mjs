// Puts the built application into a package for the Microsoft Store: node scripts/msix.mjs <file.json> [folder of the built files].
// The JSON file has the identity from Partner Center: { "name", "publisher", "owner", "display" }. The Store signs the package itself.
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [identityFile, built = join(root, 'target', 'release')] = process.argv.slice(2);
if (!identityFile) throw new Error('Give the JSON file with the identity from Partner Center. See docs/releasing.md.');
const identity = JSON.parse(readFileSync(identityFile, 'utf8'));
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

// The Store refuses versions that begin with 0 and keeps the last number for itself, so 0.39.1 is 1.39.1.0 there, and 1.0.0 will be 2.0.0.0.
const [major, minor, patch] = version.split('.').map(Number);
const values = { ...identity, version: `${major + 1}.${minor}.${patch}.0` };

const kits = join(process.env['ProgramFiles(x86)'], 'Windows Kits', '10', 'bin');
const kit = readdirSync(kits).filter((name) => existsSync(join(kits, name, 'x64', 'makeappx.exe')))
  .sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1);
if (!kit) throw new Error('makeappx.exe is missing. Install the Windows SDK.');
const tool = (name, ...args) => {
  try { execFileSync(join(kits, kit, 'x64', name), args, { cwd: stage, encoding: 'utf8', stdio: 'pipe' }); }
  catch (error) { throw new Error(`${name}: ${error.stdout}${error.stderr}`); }
};

const out = join(root, 'target', 'msix');
const stage = join(out, 'files');
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });

for (const name of ['masterhub-x-app.exe', 'hardware-transport-windows.exe']) copyFileSync(join(built, name), join(stage, name));
copyFileSync(join(root, 'LICENSE'), join(stage, 'LICENSE.txt'));
copyFileSync(join(root, 'src-tauri', 'binaries', 'THIRD-PARTY-LICENSES.txt'), join(stage, 'THIRD-PARTY-LICENSES.txt'));
cpSync(join(root, 'src-tauri', 'msix', 'Assets'), join(stage, 'Assets'), { recursive: true });

const escaped = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const manifest = readFileSync(join(root, 'src-tauri', 'msix', 'AppxManifest.xml'), 'utf8').replace(/\{(\w+)\}/g, (_, word) => {
  if (!values[word]) throw new Error(`${identityFile} has no "${word}".`);
  return escaped(values[word]);
});
writeFileSync(join(stage, 'AppxManifest.xml'), manifest);

// Without this list Windows does not find the icons made for the taskbar.
const config = join(out, 'priconfig.xml');
tool('makepri.exe', 'createconfig', '/cf', config, '/dq', 'en-US', '/pv', '10.0.0', '/o');
// Otherwise the larger icons go to a list of their own, which only a bundle would use.
writeFileSync(config, readFileSync(config, 'utf8').replace(/<packaging>[\s\S]*?<\/packaging>/, ''));
tool('makepri.exe', 'new', '/pr', stage, '/cf', config, '/mn', join(stage, 'AppxManifest.xml'), '/of', join(stage, 'resources.pri'), '/o');

const file = resolve(out, `MasterHUB-X_${version}_x64.msix`);
tool('makeappx.exe', 'pack', '/d', stage, '/p', file, '/o');
console.log(file);
