import { createHash } from 'node:crypto';
import { lstat, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { realpathSync } from 'node:fs';

export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export const manifestName = 'shield-manifest.json';

async function inventory(root, relative = '') {
  const files = [];
  for (const entry of (await readdir(join(root, relative), { withFileTypes: true })).sort((a,b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
    const name = relative ? relative + '/' + entry.name : entry.name;
    if (name === manifestName) continue;
    if (entry.isSymbolicLink()) throw Error('Symlinks not allowed: ' + name);
    if (entry.isDirectory()) files.push(...await inventory(root, name));
    else if (entry.isFile()) files.push({ path: name, sha256: digest(await readFile(join(root,name))) });
    else throw Error('Unsupported asset: ' + name);
  }
  return files;
}

export async function makeManifest(root, release) {
  if (!/^[a-zA-Z0-9._-]{1,100}$/.test(release)) throw Error('Invalid release identity');
  if (!(await lstat(root)).isDirectory()) throw Error('Expected application directory');
  const files = await inventory(root);
  for (const required of ['index.html','workspace.html','host.js','autosave.js','engine-adapter.js','pairing-worker.mjs'])
    if (!files.some(f => f.path === required)) throw Error('Missing generated asset: ' + required);
  if (!files.some(f => f.path.startsWith('runtime/'))) throw Error('Missing bundled browser engine runtime');
  return { schema: 1, release, files };
}

export async function verifyRelease(root, expectedManifestHash) {
  if (!/^[a-f0-9]{64}$/.test(expectedManifestHash || '')) throw Error('Trusted manifest SHA-256 required');
  if (!(await lstat(join(root,manifestName))).isFile()) throw Error('Invalid manifest file');
  const bytes = await readFile(join(root,manifestName));
  if (digest(bytes) !== expectedManifestHash) throw Error('Manifest hash mismatch');
  const manifest = JSON.parse(bytes);
  const actual = await makeManifest(root,manifest.release);
  if (JSON.stringify(actual) !== JSON.stringify(manifest)) throw Error('Application asset integrity mismatch');
  return manifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const [root, release] = process.argv.slice(2);
  if (!root || !release) throw Error('Usage: node offline-shield/release.mjs GENERATED_APP_DIRECTORY RELEASE_ID');
  const manifest = await makeManifest(resolve(root),release);
  const bytes = JSON.stringify(manifest);
  await writeFile(join(resolve(root),manifestName),bytes,{flag:'wx'});
  console.log(digest(bytes));
}
