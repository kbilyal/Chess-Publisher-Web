import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';

const fixture = `
// arbiter_snapshot_b2_v1 arbiter_canonical_snapshot_read_v1 private_cloud_sync_lineage_v1
async function getArbiterTournament(request, env) {
  const session = await arbiterSessionFromBearer(request, env);
  const row = await cloudTournamentForOrganizer(env, session.organizer_id, session.tournament_id);
  if (row.archived_at) throw Error("archived");
  const tournament = await buildRestrictedArbiterTournament(env, row);
  return json(request, {
    ok: true,
    role: "arbiter",
    session: { id: session.id, name: session.name },
    tournament
  }, 200, { "Cache-Control": "no-store" });
}
async function untouched() { return "untouched"; }
`;
function patched(source = fixture) {
  const dir = mkdtempSync(join(tmpdir(), 'cp-arbiter-'));
  try {
    const file = join(dir, 'worker.js');
    writeFileSync(file, source);
    const patch = () => spawnSync('python3', ['workers/storage-resilience/patch-arbiter-conditional-read.py', file], { encoding: 'utf8' });
    const first = patch();
    if (first.status !== 0) throw Error(first.stderr);
    const output = readFileSync(file, 'utf8');
    assert.equal(patch().status, 0);
    assert.equal(readFileSync(file, 'utf8'), output, 'Patch must be idempotent.');
    return output;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
test('only exact authorized current revision skips the snapshot read', async () => {
  let reads = 0, auth = true, archived = false, revision = 2, key = 'current';
  const context = vm.createContext({
    URL,
    arbiterSessionFromBearer: async () => { if (!auth) throw Error('unauthorized'); return { id: 'guest', name: 'Arbiter', organizer_id: 'owner', tournament_id: 'test' }; },
    cloudTournamentForOrganizer: async (_env, owner, id) => {
      assert.equal(owner, 'owner'); assert.equal(id, 'test');
      return { id, current_revision: revision, current_object_key: key, archived_at: archived };
    },
    buildRestrictedArbiterTournament: async (_env, row) => { reads++; return { id: row.id, revision: row.current_revision, players: [] }; },
    json: (_request, body) => body
  });
  vm.runInContext(patched(), context);
  const get = (query = '') => context.getArbiterTournament({ url: 'https://example.invalid/api/v1/arbiter/tournament' + query }, {});
  const known = '?knownTournamentId=test&knownRevision=2';
  assert.equal((await get()).tournament.revision, 2);
  assert.equal((await get(known)).unchanged, true);
  assert.equal(reads, 1);
  assert.equal((await get('?knownTournamentId=other&knownRevision=2')).unchanged, undefined);
  assert.equal((await get('?knownTournamentId=test&knownRevision=02')).unchanged, undefined);
  revision = 3;
  assert.equal((await get(known)).tournament.revision, 3);
  assert.equal(reads, 4);
  key = '';
  assert.equal((await get('?knownTournamentId=test&knownRevision=3')).unchanged, undefined);
  auth = false;
  await assert.rejects(get(known), /unauthorized/);
  auth = true; archived = true;
  await assert.rejects(get(known), /archived/);
  assert.equal(reads, 5);
  assert.equal(await context.untouched(), 'untouched');
});
test('refuses missing guards or unknown Worker baseline', () => {
  assert.throws(() => patched(fixture.replace('arbiter_snapshot_b2_v1', 'missing')), /Missing protected baseline/);
  assert.throws(() => patched(fixture.replace('row.archived_at', 'false')), /substring not found/);
});

test('supports a Worker bundled inside a module wrapper', () => {
  const indented = fixture.split('\n').map(line => line ? '  ' + line : line).join('\n');
  const source = '(() => {\n' + indented + '\n})();';
  assert.match(patched(source), /arbiter_conditional_snapshot_read_v1/);
});

test('supports concatenated Worker function declarations', () => {
  const compact = fixture.replace(/^\/\/[^\n]*\n/m, '').replace(/\n\s*/g,' ');
  const source = '// arbiter_snapshot_b2_v1 arbiter_canonical_snapshot_read_v1 private_cloud_sync_lineage_v1\n' + compact;
  assert.match(patched(source), /arbiter_conditional_snapshot_read_v1/);
});
