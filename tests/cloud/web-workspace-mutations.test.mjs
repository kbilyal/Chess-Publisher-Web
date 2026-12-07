import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { runInNewContext } from 'node:vm';
import { applyTournamentOperations, tournamentOperations } from '../../src/cloud/workspaceMutations.js';
import { compareRoster } from '../../scripts/audit-private-roster.mjs';

const player = (id, number) => ({ localKey: id, name: 'Synthetic Player ' + id, pairingNumber: number });
const fixture = {
  name: 'Synthetic Cloud Test', settings: { tnr: '123', city: 'Original Venue' },
  players: ['a', 'b', 'c', 'd'].map((id, index) => player(id, index + 1)),
  pairings: { liveBoards: { 1: [
    { board: 1, whiteKey: 'a', blackKey: 'b', result: '-' },
    { board: 2, whiteKey: 'c', blackKey: 'd', result: '-' }
  ] }, engine: { lastGeneratedRound: 1, roundActivationConfirmed: { 1: true } } }
};
function operations(change, base = fixture) {
  const edited = structuredClone(base);
  change(edited);
  return tournamentOperations(base, edited);
}

test('concurrent registrations preserve official numbers and all IDs', () => {
  const first = operations(t => t.players.push(player('e', 5)));
  const second = operations(t => t.players.push(player('f', 5)));
  const a = applyTournamentOperations(fixture, fixture, first).tournament;
  const b = applyTournamentOperations(a, fixture, second).tournament;
  assert.deepEqual(b.players.map(p => [p.localKey, p.pairingNumber]),
    [['a', 1], ['b', 2], ['c', 3], ['d', 4], ['e', 5], ['f', 6]]);
  const duplicate = operations(t => t.players.push({ ...player('g', 6), name: player('e', 5).name }));
  assert.equal(applyTournamentOperations(b, fixture, duplicate).code, 'duplicate_registration');
});

test('scores on different boards survive and competing scores fail without changes', () => {
  const first = operations(t => { t.pairings.liveBoards[1][0].result = '1 - 0'; });
  const second = operations(t => { t.pairings.liveBoards[1][1].result = '0 - 1'; });
  const a = applyTournamentOperations(fixture, fixture, first).tournament;
  const b = applyTournamentOperations(a, fixture, second).tournament;
  assert.deepEqual(b.pairings.liveBoards[1].map(board => board.result), ['1 - 0', '0 - 1']);
  const incompatible = operations(t => { t.pairings.liveBoards[1][0].result = '0 - 1'; });
  assert.equal(applyTournamentOperations(b, fixture, incompatible).code, 'concurrent_edit');
  assert.equal(b.pairings.liveBoards[1][0].result, '1 - 0');
  const newPairings = operations(t => { t.pairings.liveBoards[1][0].whiteKey = 'c'; });
  assert.equal(applyTournamentOperations(b, fixture, newPairings).code, 'pairings_or_roster_changed');
});

test('a concurrent fallback lot keeps its committed value and distinct registrations', () => {
  const first = operations(t => {
    t.players.push({ ...player('e', 5), joinedFromRound: 2 });
    t.pairings.standingsLots = { a: 0.1, e: 0.2 };
  });
  const second = operations(t => {
    t.players.push({ ...player('f', 5), joinedFromRound: 2 });
    t.pairings.standingsLots = { a: 0.8, f: 0.9 };
  });
  const a = applyTournamentOperations(fixture, fixture, first).tournament;
  const b = applyTournamentOperations(a, fixture, second).tournament;
  assert.deepEqual(b.pairings.standingsLots, { a: 0.1, e: 0.2, f: 0.9 });
  assert.equal(b.pairings.engine.needsResort, true);
  assert.deepEqual(b.players.map(p => p.pairingNumber), [1, 2, 3, 4, 5, 6]);
  const duplicateNumber = [{
    path: ['players', 'f', 'pairingNumber'], before: { exists: true, value: 6 }, after: { exists: true, value: 5 }
  }];
  assert.equal(applyTournamentOperations(b, b, duplicateNumber).code, 'duplicate_pairing_number');
});

test('replaying a normalized client edit preserves unedited private fields and detects stale writes', () => {
  const server = structuredClone(fixture);
  server.players[0].birth = '2010-03-19';
  server.players[0].privateNote = 'Only in the workspace';
  const client = structuredClone(server);
  client.settings.website = '';
  const edited = structuredClone(client);
  edited.settings.website = 'https://example.test';
  const changes = tournamentOperations(client, edited, server);
  assert.deepEqual(changes[0].before, { exists: false });
  const saved = applyTournamentOperations(server, server, changes).tournament;
  assert.deepEqual(saved.players, server.players);
  assert.equal(saved.settings.tnr, '123');
  assert.equal(applyTournamentOperations(saved, server, operations(t => {
    t.settings.website = 'https://different.example.test';
  }, server)).code, 'concurrent_edit');
});

test('dry-run roster audit with 42 synthetic published players preserves newer registrations', () => {
  const published = Array.from({ length: 42 }, (_, i) => ({
    name: 'Test ' + i, fideId: i % 2 ? String(1000000 + i) : '', rating: i < 21 ? 1500 : 0, fed: 'BUL'
  }));
  const existing = published.slice(1).map((p, i) => ({ ...p, localKey: 'private-' + i, birth: '2011-04-19' }));
  existing[0].rating = 1600;
  existing.push({ ...existing[1], localKey: 'duplicate' }, { ...player('new-registration', 43), birth: '2012-01-15' });
  const report = compareRoster(published, existing);
  assert.equal(report.matches.length, 40);
  assert.equal(report.missing.length, 1);
  assert.equal(report.ambiguous.length, 1);
  assert.ok(report.duplicates.length);
  assert.ok(report.unmatchedPrivate.includes('new-registration'));
  assert.ok(report.matches.some(match => match.discrepancies.includes('rating')));
  assert.equal(existing[0].birth, '2011-04-19');
});

const migration = await readFile(new URL('../../workers/hub-api/migrations/0002_web_mutation_receipts.sql', import.meta.url), 'utf8');
const handler = await readFile(new URL('../../workers/hub-api/web-mutations.js', import.meta.url), 'utf8');
const snapshots = new Map();
const sha256Hex = async bytes => Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
const snapshot = tournament => ({
  currentTournament: tournament.name,
  data: { currentTournament: tournament.name, tournaments: { [tournament.name]: tournament } },
  cloudWorkspace: { internalId: 'private-stable-id' }
});

class ApiError extends Error {
  constructor(status, code, message) { super(message); Object.assign(this, { status, code }); }
}

function workerHarness() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE cloud_tournaments (
      id TEXT PRIMARY KEY, organizer_id TEXT, local_key TEXT, name TEXT, current_revision INTEGER,
      current_checksum TEXT, current_object_key TEXT, updated_at TEXT, archived_at TEXT
    );
    CREATE TABLE cloud_revisions (
      cloud_tournament_id TEXT, revision INTEGER, object_key TEXT, checksum TEXT, size_bytes INTEGER,
      created_at TEXT, client_version TEXT, device_id TEXT, device_label TEXT, reason TEXT, source_revision INTEGER,
      PRIMARY KEY (cloud_tournament_id, revision)
    );
    INSERT INTO cloud_tournaments VALUES
      ('cloud-test', 'org-a', 'private-stable-id', 'Synthetic Cloud Test', 0, NULL, NULL, NULL, NULL);
  ` + migration);
  const DB = {
    prepare: sql => ({ bind: (...args) => ({
      first: () => sqlite.prepare(sql).get(...args),
      run: () => ({ meta: sqlite.prepare(sql).run(...args) })
    }) }),
    batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map(statement => statement.run());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    }
  };
  const run = runInNewContext(handler + '\nputWebTournamentMutation', {
    applyTournamentOperations, ApiError,
    organizerFromBearer: request => ({ organizer_id: request.headers.get('X-Expected-Organizer'), user_id: 'user' }),
    cloudTournamentForOrganizer: (_env, organizer, id) => {
      const row = sqlite.prepare('SELECT * FROM cloud_tournaments WHERE id = ? AND organizer_id = ?').get(id, organizer);
      if (!row) throw new ApiError(404, 'not_found');
      return row;
    },
    clientVersionFromRequest: () => 'synthetic',
    cloudSyncCanonicalValue: value => value, cloudSyncCanonicalSnapshot: value => value,
    cloudSyncTournamentFromSnapshot: snapshot => snapshot.data.tournaments[snapshot.currentTournament],
    validateCloudSnapshot: value => ({ name: value.currentTournament }),
    cloudRevisionRow: (_env, id, revision) => sqlite
      .prepare('SELECT * FROM cloud_revisions WHERE cloud_tournament_id = ? AND revision = ?').get(id, revision),
    b2UploadJson: async (_env, key, bytes) => { snapshots.set(key, JSON.parse(new TextDecoder().decode(bytes))); },
    b2DownloadJson: async (_env, key) => snapshots.get(key),
    encodeUtf8: value => new TextEncoder().encode(value), sha256Hex,
    MAX_CLOUD_SNAPSHOT_BYTES: 8 * 1024 * 1024, readJson: request => request.json(),
    json: (_request, data, status, headers) => Response.json(data, { status, headers })
  });
  const send = (body, organizer = 'org-a') => run(new Request('https://example.test/mutations', {
    method: 'POST', headers: { 'X-Expected-Organizer': organizer }, body: JSON.stringify(body)
  }), { DB }, 'cloud-test');
  return { send, sqlite };
}

test('Worker commits SQLite revision and receipt atomically through a concurrent CAS and lost acknowledgement', async () => {
  const { send, sqlite } = workerHarness();
  const first = { mutationId: crypto.randomUUID(), baseRevision: 0, initialSnapshot: snapshot(fixture) };
  assert.equal((await send(first)).status, 201);
  const a = { mutationId: crypto.randomUUID(), baseRevision: 1, operations: operations(t => t.players.push(player('e', 5))) };
  const b = { mutationId: crypto.randomUUID(), baseRevision: 1, operations: operations(t => t.players.push(player('f', 5))) };
  const [ackA, ackB] = await Promise.all([send(a), send(b)]);
  assert.equal(ackA.status, 201);
  assert.equal(ackB.status, 201);
  const replay = await send(a);
  assert.equal(replay.status, 200);
  assert.equal(replay.headers.get('Cache-Control'), 'private, no-store');
  assert.equal((await replay.json()).revision, (await ackA.json()).revision);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM cloud_web_mutation_receipts').get().n, 3);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM cloud_revisions').get().n, 3);
  const row = sqlite.prepare('SELECT * FROM cloud_tournaments').get();
  assert.equal(row.current_revision, 3);
  assert.equal(snapshots.get(row.current_object_key).data.tournaments[fixture.name].players.length, 6);
  await assert.rejects(send(a, 'org-b'), { status: 404 });
  await assert.rejects(send({ ...a, operations: b.operations }), { code: 'mutation_id_reused' });
});

test('a failed receipt insert rolls back the revision and the same job can be retried', async () => {
  const { send, sqlite } = workerHarness();
  const first = { mutationId: crypto.randomUUID(), baseRevision: 0, initialSnapshot: snapshot(fixture) };
  assert.equal((await send(first)).status, 201);
  const edit = {
    mutationId: crypto.randomUUID(), baseRevision: 1,
    operations: operations(t => { t.settings.city = 'New venue'; })
  };
  sqlite.exec(`
    CREATE TRIGGER injected_failure BEFORE INSERT ON cloud_web_mutation_receipts
    BEGIN SELECT RAISE(ABORT, 'fixture receipt failure'); END;
  `);
  await assert.rejects(send(edit), /fixture receipt failure/);
  assert.equal(sqlite.prepare('SELECT current_revision FROM cloud_tournaments').get().current_revision, 1);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM cloud_revisions').get().n, 1);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM cloud_web_mutation_receipts').get().n, 1);
  sqlite.exec('DROP TRIGGER injected_failure;');
  assert.equal((await send(edit)).status, 201);
  assert.equal(sqlite.prepare('SELECT current_revision FROM cloud_tournaments').get().current_revision, 2);
});
