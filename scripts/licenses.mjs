// Collects the licenses of the libraries that are a part of the application. Most of them require their text to be distributed with it.
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const LICENSE_FILE = /^(licen[sc]e|copying|notice|unlicense)/i;

function rustPackages(root) {
  const { stdout, status, stderr } = spawnSync('cargo', ['metadata', '--format-version', '1', '--locked', '--filter-platform', 'x86_64-pc-windows-msvc'], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (status !== 0) throw new Error(`cargo metadata: ${stderr}`);
  const metadata = JSON.parse(stdout);
  const nodes = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));
  const used = new Set();
  const queue = [...metadata.workspace_members];
  while (queue.length) {
    const id = queue.pop();
    if (used.has(id)) continue;
    used.add(id);
    // Libraries used only by tests and build scripts are not distributed.
    for (const { pkg, dep_kinds: kinds } of nodes.get(id).deps) if (kinds.some(({ kind }) => kind === null)) queue.push(pkg);
  }
  return metadata.packages.filter(({ id, source }) => source && used.has(id))
    .map(({ name, version, license, repository, manifest_path: manifest }) => ({ name, version, license, url: repository, folder: dirname(manifest) }));
}

function npmPackages(root) {
  const { packages } = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
  return Object.entries(packages).filter(([path, { dev, optional }]) => path && !dev && !optional).map(([path]) => {
    const folder = join(root, path);
    const { name, version, license, repository } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
    return { name, version, license, url: repository?.url ?? repository, folder };
  });
}

export function writeLicenses(root, target) {
  const packages = [...npmPackages(root), ...rustPackages(root)].sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const texts = new Map();
  for (const item of packages) {
    for (const file of readdirSync(item.folder, { withFileTypes: true })) {
      if (!file.isFile() || !LICENSE_FILE.test(file.name)) continue;
      const text = readFileSync(join(item.folder, file.name), 'utf8').replaceAll('\r\n', '\n').trim();
      texts.set(text, [...texts.get(text) ?? [], `${item.name} ${item.version}`]);
    }
  }
  const line = '='.repeat(80);
  writeFileSync(target, [
    'MasterHUB X uses the libraries listed below. The texts of their licenses follow the list.',
    '',
    ...packages.map(({ name, version, license, url }) => `${name} ${version} | ${license} | ${url ?? ''}`),
    ...[...texts].flatMap(([text, names]) => ['', line, names.join(', '), line, '', text]),
    '',
  ].join('\n'));
}
