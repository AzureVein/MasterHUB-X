// Prints latest.json, which tells older versions about this one: the notes, the address of the installer and its signature.
import { readFileSync } from 'node:fs';

const [tag, installer, signatureFile, notesFile] = process.argv.slice(2);
if (!notesFile) throw new Error('Usage: node scripts/update-file.mjs <tag> <installer name> <signature file> <notes file>');
const signature = readFileSync(signatureFile, 'utf8').trim();
if (!signature) throw new Error('The signature is empty.');

console.log(JSON.stringify({
  version: tag.replace(/^v/, ''),
  notes: readFileSync(notesFile, 'utf8').trim(),
  pub_date: new Date().toISOString(),
  platforms: { 'windows-x86_64': { signature, url: `https://github.com/AzureVein/MasterHUB-X/releases/download/${tag}/${encodeURIComponent(installer)}` } },
}, null, 2));
