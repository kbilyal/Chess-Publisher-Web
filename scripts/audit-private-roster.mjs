import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const normalizedName = name => String(name || '').normalize('NFKC').toLowerCase()
  .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().split(' ').sort().join(' ');
const fideId = value => String(value || '').trim().match(/^0*(\d*[1-9]\d*)$/)?.[1] || '';
const fide = player => fideId(player.fideId || player.fideID);
const federation = player => String(player.fed || player.federation || '').trim().toUpperCase();
const internal = player => player.localKey || player.id || null;

export function compareRoster(reference, privatePlayers) {
  const claimed = new Set();
  const matches = [];
  const missing = [];
  const ambiguous = [];
  for (const published of reference) {
    const id = fide(published);
    const name = normalizedName(published.name);
    const exactId = id ? privatePlayers.filter(player => fide(player) === id) : [];
    const sameName = privatePlayers.filter(player => name && normalizedName(player.name) === name);
    const candidates = exactId.length ? exactId : sameName;
    if (!candidates.length) {
      missing.push(published);
      continue;
    }
    const [existing] = candidates;
    if (candidates.length !== 1 || claimed.has(existing) || (id && fide(existing) && id !== fide(existing))) {
      ambiguous.push({ published, candidates: candidates.map(internal) });
      continue;
    }
    claimed.add(existing);
    const discrepancies = [];
    if (name !== normalizedName(existing.name)) discrepancies.push('name');
    if (id !== fide(existing)) discrepancies.push('fideId');
    if (federation(published) !== federation(existing)) discrepancies.push('federation');
    if ((Number(published.rating) || 0) !== (Number(existing.rating) || 0)) discrepancies.push('rating');
    matches.push({ published, internalId: internal(existing), match: exactId.length ? 'fide-id' : 'verify-name', discrepancies });
  }
  const duplicates = [];
  const identifiers = new Map();
  for (const player of privatePlayers) {
    for (const identity of [fide(player) && 'fide:' + fide(player), internal(player) && 'internal:' + internal(player),
      normalizedName(player.name) && 'name:' + normalizedName(player.name)].filter(Boolean)) {
      if (!identifiers.has(identity)) identifiers.set(identity, []);
      identifiers.get(identity).push(internal(player));
    }
  }
  for (const [identity, ids] of identifiers) if (ids.length > 1) duplicates.push({ identity, ids });
  return { matches, missing, ambiguous, duplicates, unmatchedPrivate: privatePlayers.filter(player => !claimed.has(player)).map(internal) };
}

async function audit() {
  const [referencePath, snapshotPath] = process.argv.slice(2);
  if (!referencePath || !snapshotPath) throw new Error('Usage: node scripts/audit-private-roster.mjs reference.json private-head.json');
  const reference = JSON.parse(await readFile(referencePath, 'utf8'));
  const envelope = JSON.parse(await readFile(snapshotPath, 'utf8'));
  const snapshot = envelope.snapshot || envelope;
  const tournament = snapshot.data?.tournaments?.[snapshot.data.currentTournament];
  if (!tournament || !Array.isArray(tournament.players) || !Array.isArray(reference.players)) {
    throw new Error('Expected a published roster and a private single-tournament snapshot.');
  }
  const tnr = String(reference.tnr || '');
  const privateKeys = [tournament.chessResults?.key, tournament.settings?.tnr].filter(Boolean).map(String);
  if (!tnr || !privateKeys.length || privateKeys.some(key => key !== tnr)) {
    throw new Error('Verify the TNR before comparing these files.');
  }
  const report = compareRoster(reference.players, tournament.players);
  console.log(JSON.stringify({
    tnr, name: snapshot.data.currentTournament,
    cloudId: envelope.tournament?.id || snapshot.cloudWorkspace?.cloudTournamentId,
    revision: envelope.tournament?.revision,
    published: reference.players.length, private: tournament.players.length, ...report
  }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await audit();
