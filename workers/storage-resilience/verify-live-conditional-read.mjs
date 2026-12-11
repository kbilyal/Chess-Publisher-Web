// Exercise the exact patched executable handler in an isolated VM. No real
// network, credentials, snapshots or D1 writes are available to the handler.
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = readFileSync(process.argv[2], 'utf8');
const declaration = /^([ \t]*)async function getArbiterTournament\(/m.exec(source);
assert.ok(declaration, 'Expected executable Arbiter GET declaration');
const after = declaration.index + declaration[0].length;
const closing = new RegExp('^' + declaration[1] + '\\}\\s*$', 'm').exec(source.slice(after));
assert.ok(closing, 'Expected executable handler closing brace');
const handler = source.slice(declaration.index, after + closing.index + closing[0].length);
assert.ok(handler.includes('arbiter_conditional_snapshot_read_v1'));
let allowed = true, archived = false, revision = 2, reads = 0, scopedLookups = 0, objectKey = 'exact-revision';
const row = () => ({ id: 'private-test', current_revision: revision, current_object_key: objectKey, archived_at: archived });
const context = vm.createContext({
  URL,
  ApiError: class extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } },
  arbiterSessionFromBearer: async () => { if (!allowed) throw Error('unauthorized'); return { id: 'guest', name: 'Arbiter', organizer_id: 'owner', tournament_id: 'private-test' }; },
  cloudTournamentForOrganizer: async (_env, owner, id) => { assert.equal(owner, 'owner'); assert.equal(id, 'private-test'); scopedLookups++; return row(); },
  arbiterIsoNow: () => '2026-12-11T00:00:00Z',
  buildRestrictedArbiterTournament: async (_env, record) => { reads++; return { id: record.id, revision: record.current_revision, players: [] }; },
  json: (_request, body) => body
});
vm.runInContext(handler, context, { timeout: 1000 });
const env = { DB: { prepare: () => ({ bind: () => ({ run: async () => ({ success: true }) }) }) } };
const call = query => context.getArbiterTournament({ url: 'https://example.invalid/api/v1/arbiter/tournament' + query }, env);
const known = '?knownTournamentId=private-test&knownRevision=2';
assert.equal((await call('')).tournament.revision, 2);
assert.equal((await call(known)).unchanged, true);
assert.equal(reads, 1);
assert.equal((await call('?knownTournamentId=other&knownRevision=2')).unchanged, undefined);
revision = 3;
assert.equal((await call(known)).tournament.revision, 3);
assert.equal(reads, 3);
objectKey = '';
assert.equal((await call('?knownTournamentId=private-test&knownRevision=3')).unchanged, undefined);
allowed = false;
await assert.rejects(call(known), /unauthorized/);
allowed = true; archived = true;
await assert.rejects(call(known));
assert.equal(reads, 4);
assert.equal(scopedLookups, 6);
console.log('LIVE_EXECUTABLE_ARBITER_GET_ISOLATED=PASS');
