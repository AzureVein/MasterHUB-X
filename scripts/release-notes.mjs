// Prints the changelog section of the current version. Fails when the tag, the version or the changelog do not match.
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const tag = process.argv[2];
if (tag !== `v${version}`) throw new Error(`Tag ${tag} does not match version ${version}.`);

const changelog = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const section = changelog.split(/^## /m).find((part) => part.startsWith(`[${version}]`));
if (!section) throw new Error(`CHANGELOG.md has no section for ${version}.`);

console.log(`${section.slice(section.indexOf('\n')).trim()}

## Installation

Download the \`setup.exe\` file and run it. Requires Windows 11 and a Cooler Master MasterHUB. The installer is not signed, so Windows may show a warning: choose **More info** and then **Run anyway**. Close the Cooler Master software before connecting to the hardware.`);
