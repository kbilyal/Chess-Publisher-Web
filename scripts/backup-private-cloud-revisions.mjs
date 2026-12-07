import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const origin = 'https://api.chess-publisher.org';
const workspace = '/api/v1/cloud/tournaments';
const checksum = bytes => createHash('sha256').update(bytes).digest('hex');
const writePrivate = (dir, filename, content) =>
  writeFile(join(dir, filename), content, { mode: 0o600, flag: 'wx' });

function validateHead(id, tnr, reply) {
  const { tournament, snapshot } = reply;
  const name = snapshot?.data?.currentTournament;
  const model = snapshot?.data?.tournaments?.[name];
  const references = [model?.settings?.tnr, model?.chessResults?.key].filter(Boolean).map(String);
  if (tournament?.id !== id || !Number.isSafeInteger(tournament.revision) ||
      tournament.revision < 1 || !references.length || references.some(value => value !== tnr)) {
    throw new Error('The active snapshot does not match the requested private tournament and TNR.');
  }
  return tournament;
}

export async function collectTournamentBackup({ request, id, tnr, directory }) {
  if (!/^cloud_[0-9a-f]{32}$/i.test(id) || !/^\d+$/.test(tnr)) {
    throw new Error('Provide the private cloud ID and the numeric Chess-Results TNR.');
  }
  const route = `${workspace}/${id}`;
  const current = await request(`${route}/snapshot`);
  let head = validateHead(id, tnr, current);
  await mkdir(directory, { mode: 0o700 });
  const entries = [];
  for (let pass = 0; pass < 4; pass++) {
    // The inventory endpoint caps its results. Address each immutable revision directly.
    for (let number = entries.length + 1; number <= head.revision; number++) {
      const result = await request(`${route}/revisions/${number}`);
      const record = result.revision;
      if (result.tournament?.id !== id || record?.revision !== number ||
          !result.snapshot || !/^[0-9a-f]{64}$/i.test(record.checksum)) {
        throw new Error(`The API did not return verifiable metadata for revision ${number}.`);
      }
      const bytes = JSON.stringify(result.snapshot);
      const digest = checksum(bytes);
      const filename = `revision-${String(number).padStart(6, '0')}.json`;
      await writePrivate(directory, filename, bytes);
      if (record.checksum.toLowerCase() !== digest) {
        throw new Error(`Revision ${number} was exported but its exact B2 checksum could not be verified.`);
      }
      entries.push({ revision: number, filename, sha256: digest });
    }
    const latest = await request(`${route}/snapshot`);
    const verified = validateHead(id, tnr, latest);
    if (verified.revision === head.revision) {
      const expected = entries.at(-1).sha256;
      if (verified.checksum?.toLowerCase() !== expected ||
          checksum(JSON.stringify(latest.snapshot)) !== expected) {
        throw new Error('The current snapshot does not match its saved immutable revision.');
      }
      await writePrivate(directory, 'current.json', JSON.stringify(latest));
      const manifest = { cloudId: id, tnr, verifiedHead: verified.revision, completedAt: new Date().toISOString(), entries };
      await writePrivate(directory, 'verified-manifest.json', JSON.stringify(manifest, null, 2));
      return manifest;
    }
    if (verified.revision < head.revision) throw new Error('The private head moved backward during export.');
    head = verified;
  }
  throw new Error('The private head kept advancing. The exported revisions are retained, but this backup has no verified final head.');
}

function buildReader(token) {
  return async path => {
    const response = await fetch(origin + path, {
      method: 'GET', cache: 'no-store', redirect: 'error',
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(30_000)
    });
    if (!response.ok) throw new Error(`Cloud read failed for ${path} (HTTP ${response.status}).`);
    const result = await response.json();
    if (result?.ok !== true) throw new Error(`Cloud did not confirm the read for ${path}.`);
    return result;
  };
}

async function main() {
  const token = process.env.CP_RELEASE_READ_TOKEN?.trim();
  if (!token) throw new Error('Set CP_RELEASE_READ_TOKEN through the Cloud environment secret store.');
  const request = buildReader(token);
  const [id, tnr, directory, ...extra] = process.argv.slice(2);
  if (id === '--list' && !tnr) {
    const catalog = await request(workspace);
    for (const { id, name, revision } of catalog.tournaments) console.log([id, name, revision].join('\t'));
    return;
  }
  if (!id || !tnr || !directory || extra.length) {
    throw new Error('Usage: node scripts/backup-private-cloud-revisions.mjs [--list | cloud-id tnr new-backup-directory]');
  }
  const result = await collectTournamentBackup({ request, id, tnr, directory });
  console.log(`Verified ${result.entries.length} revisions through revision ${result.verifiedHead}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
