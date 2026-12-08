import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { tournamentOperations } from '../../src/cloud/workspaceMutations.js';
import { collectTournamentBackup } from '../../scripts/backup-private-cloud-revisions.mjs';

const [source, dependencies, bundled] = process.argv.slice(2);
assert.ok(source && dependencies, 'Pass the pinned Hub src directory and the Miniflare installation prefix.');
assert.ok(!bundled || bundled === '--bundled', 'Use --bundled for a recovered standalone Worker module.');
const repo = fileURLToPath(new URL('../..', import.meta.url));
const require = createRequire(join(dependencies, 'package.json'));
const { Miniflare, Response: WorkerResponse } = require('miniflare');
const runtime = await mkdtemp(join(tmpdir(), 'cp-workerd-fixture-'));
await cp(source, runtime, { recursive: true });
const worker = join(runtime, 'worker.js');
const original = await readFile(worker, 'utf8');
const patch = (...args) => execFileSync('python3', [join(repo, 'scripts/patch-web-workspace-mutations.py'), worker, ...args]);
let auth = join(runtime, 'auth.js');
if (bundled) {
  // The downloaded entrypoint already bundles the auth functions. Export its
  // signer in a test-only module that never gets added to the Worker bundle.
  auth = join(runtime, 'fixture-auth.mjs');
  await writeFile(auth, original + '\nexport { signSessionJwt };\n');
}
const { signSessionJwt } = await import(pathToFileURL(auth));
const bindings = {
  SESSION_SECRET: 'synthetic-only-session-key-for-local-runtime',
  B2_KEY_ID: 'fixture-key', B2_APPLICATION_KEY: 'fixture-secret',
  B2_BUCKET: 'fixture-bucket', B2_BUCKET_ID: 'fixture-bucket-id',
  WEB_ORIGIN: 'https://chess-publisher.org', PUBLIC_API_ORIGIN: 'https://api.chess-publisher.org'
};
const files = new Map();
const json = (body, status = 200) => WorkerResponse.json(body, { status });
const outboundService = async request => {
  const { hostname, pathname } = new URL(request.url);
  if (hostname === 'api.backblazeb2.com' && pathname === '/b2api/v4/b2_authorize_account') {
    return json({
      authorizationToken: 'fixture-auth',
      apiInfo: { storageApi: { apiUrl: 'https://fixture.invalid', downloadUrl: 'https://fixture.invalid', allowed: { capabilities: ['writeFiles'] } } }
    });
  }
  assert.equal(hostname, 'fixture.invalid', 'Unexpected outbound request');
  if (pathname === '/b2api/v4/b2_get_upload_url') {
    return json({ uploadUrl: 'https://fixture.invalid/upload', authorizationToken: 'fixture-upload' });
  }
  if (pathname === '/upload') {
    files.set(decodeURIComponent(request.headers.get('X-Bz-File-Name')), new Uint8Array(await request.arrayBuffer()));
    return json({ ok: true });
  }
  const bytes = files.get(decodeURIComponent(pathname.replace(/^\/file\/fixture-bucket\//, '')));
  return bytes ? new WorkerResponse(bytes) : new WorkerResponse(null, { status: 404 });
};

const options = {
  compatibilityDate: '2026-07-30', modules: true, modulesRoot: runtime, scriptPath: worker,
  modulesRules: [{ type: 'ESModule', include: ['**/*.js'] }],
  d1Databases: { DB: 'fixture' }, bindings, outboundService
};
const mf = new Miniflare(options);
try {
  const db = await mf.getD1Database('DB');
  await db.batch([
    db.prepare('CREATE TABLE organizers (id TEXT PRIMARY KEY, user_id TEXT, display_name TEXT, disabled_at TEXT)'),
    db.prepare('CREATE TABLE organizer_credentials (id TEXT PRIMARY KEY, organizer_id TEXT, token_hash TEXT, label TEXT, revoked_at TEXT)')
  ]);
  const accounts = [
    { id: 'fixture-user-a', organizer_id: 'fixture-org-a' },
    { id: 'fixture-user-b', organizer_id: 'fixture-org-b' }
  ];
  const organizer = async account => {
    const { token } = await signSessionJwt(account, bindings);
    return {
      Origin: 'https://chess-publisher.org', 'X-Expected-Organizer': account.organizer_id,
      Cookie: `cp_session=${token}`, 'Content-Type': 'application/json'
    };
  };
  const [a, b] = await Promise.all(accounts.map(organizer));
  const path = '/api/v1/cloud/tournaments';
  async function send(url, headers = a, method = 'GET', body) {
    const response = await mf.dispatchFetch('https://api.chess-publisher.org' + url, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body)
    });
    const data = await response.json();
    return { status: response.status, headers: response.headers, data };
  }
  assert.equal((await send(path, {})).status, 401);
  // A signed fixture cookie initializes the auth schema but fails until D1 has the account binding.
  assert.equal((await send(path, a)).status, 401);
  for (const account of accounts) {
    await db.prepare('INSERT INTO users (id, google_sub, organizer_id) VALUES (?, ?, ?)').bind(account.id, account.id, account.organizer_id).run();
    await db.prepare('INSERT INTO organizers (id, user_id) VALUES (?, ?)').bind(account.organizer_id, account.id).run();
  }
  const created = await send(path, a, 'POST', { name: 'Migration fixture', localKey: 'fixture-local' });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const cloudId = created.data.tournament.id;
  const target = `${path}/${cloudId}`;
  const base = { name: 'Migration fixture', settings: { tnr: '123456789' }, players: [{ id: '1', name: 'Rated Fixture', fideId: '1600001', rating: 1712, pairingNumber: 1 }] };
  const snapshot = {
    cloudWorkspace: { internalId: 'fixture-local' },
    data: { currentTournament: base.name, tournaments: { [base.name]: base } }
  };
  const legacy = await send(target + '/snapshot', a, 'PUT', { baseRevision: 0, snapshot });
  assert.equal(legacy.status, 201, JSON.stringify(legacy.data));
  const oldHead = await send(target + '/snapshot');
  assert.equal(oldHead.status, 200);
  assert.equal(oldHead.data.tournament.revision, 1);
  await db.prepare(await readFile(join(repo, 'workers/hub-api/migrations/0002_web_mutation_receipts.sql'), 'utf8')).run();
  patch();
  await mf.setOptions(options);
  const capabilities = await send('/api/v1/cloud/web-mutations-capability', {});
  assert.equal(capabilities.status, 200);
  assert.equal(capabilities.data.contract, 'web-mutations-v1');
  const staleBrowserWrite = () => send(target + '/snapshot', a, 'PUT', { baseRevision: 1, snapshot });
  assert.equal((await staleBrowserWrite()).data.error, 'workspace_update_required');
  assert.equal((await send(target + '/snapshot', b)).status, 404);
  assert.equal((await send(target + '/mutations', b, 'POST', {})).status, 400);
  const wrongAccountHeader = { ...a, 'X-Expected-Organizer': b['X-Expected-Organizer'] };
  assert.equal((await send(target + '/snapshot', wrongAccountHeader)).status, 401);
  assert.equal((await send(path, b)).data.tournaments.length, 0);
  const addPlayer = (id, name) => ({
    mutationId: crypto.randomUUID(), baseRevision: 1,
    operations: tournamentOperations(base, {
      ...base, players: [...base.players, { id, name, pairingNumber: 2 }]
    })
  });
  const first = addPlayer('2', 'First staging registration');
  const second = addPlayer('3', 'Second staging registration');
  assert.equal((await send(target + '/mutations', b, 'POST', first)).status, 404);
  const accepted = await Promise.all([first, second].map(body => send(target + '/mutations', a, 'POST', body)));
  assert.deepEqual(accepted.map(result => result.status), [201, 201], JSON.stringify(accepted.map(x => x.data)));
  const retry = await send(target + '/mutations', a, 'POST', first);
  assert.equal(retry.status, 200);
  assert.equal(retry.data.revision, accepted[0].data.revision);
  const newHead = await send(target + '/snapshot');
  assert.equal(newHead.data.tournament.revision, 3);
  assert.deepEqual(newHead.data.snapshot.data.tournaments[base.name].players.map(p => p.id).sort(), ['1','2','3']);
  assert.match(newHead.headers.get('Cache-Control'), /no-store/i);
  const oldRevision = await send(target + '/revisions/1');
  assert.equal(oldRevision.status, 200);
  assert.deepEqual(oldRevision.data.snapshot, oldHead.data.snapshot);
  const backup = await collectTournamentBackup({
    id: cloudId, tnr: '123456789', directory: join(runtime, 'backup'),
    request: async path => {
      const reply = await send(path);
      assert.equal(reply.status, 200);
      return reply.data;
    }
  });
  assert.equal(backup.verifiedHead, 3);
  assert.deepEqual(backup.entries.map(entry => entry.revision), [1, 2, 3]);
  // Roll back code only. Keep the write fence, D1 database and immutable history.
  await writeFile(worker, original);
  patch('--rollback-fence-only');
  await mf.setOptions(options);
  assert.equal((await send('/api/v1/cloud/web-mutations-capability', {})).status, 404);
  assert.equal((await staleBrowserWrite()).data.error, 'workspace_update_required');
  const rollbackHead = await send(target + '/snapshot');
  assert.equal(rollbackHead.status, 200);
  assert.deepEqual(rollbackHead.data.snapshot, newHead.data.snapshot);
  assert.equal(rollbackHead.data.tournament.revision, 3);
  assert.equal((await (await mf.getD1Database('DB')).prepare('SELECT count(*) AS count FROM cloud_web_mutation_receipts').first()).count, 2);
  // An offline mutation can replay once the candidate is restored.
  const pending = {
    mutationId: crypto.randomUUID(), baseRevision: 3,
    operations: tournamentOperations(newHead.data.snapshot.data.tournaments[base.name], {
      ...newHead.data.snapshot.data.tournaments[base.name], venue: 'Offline venue edit'
    })
  };
  assert.equal((await send(target + '/mutations', a, 'POST', pending)).status, 404);
  await writeFile(worker, original);
  patch();
  await mf.setOptions(options);
  assert.equal((await send(target + '/mutations', a, 'POST', pending)).status, 201);
  const replayed = await send(target + '/snapshot');
  assert.equal(replayed.data.tournament.revision, 4);
  assert.equal(replayed.data.snapshot.data.tournaments[base.name].venue, 'Offline venue edit');
  assert.equal(replayed.data.snapshot.data.tournaments[base.name].players.length, 3);

  // Companion guests receive a board acknowledgement. The organizer's full
  // tournament, including private fields, stays on the authenticated endpoint.
  const companionEvent = {
    name: 'Isolated Companion fixture', settings: { email: 'private@example.test' },
    players: [
      { localKey: 'white', name: 'White Fixture', pairingNumber: 1, birth: '2012-04-03' },
      { localKey: 'black', name: 'Black Fixture', pairingNumber: 2 }
    ],
    pairings: { round: '1', liveBoards: { 1: [{ board: 1, whiteKey: 'white', blackKey: 'black', result: '-' }] } }
  };
  const companionLocalId = 'companion-fixture-local';
  const companionCreated = await send(path, a, 'POST', { name: companionEvent.name, localKey: companionLocalId });
  assert.equal(companionCreated.status, 201);
  const companionId = companionCreated.data.tournament.id;
  const companionPath = `${path}/${companionId}`;
  const initialSnapshot = {
    cloudWorkspace: { internalId: companionLocalId },
    data: { currentTournament: companionEvent.name, tournaments: { [companionEvent.name]: companionEvent } }
  };
  assert.equal((await send(companionPath + '/mutations', a, 'POST', {
    mutationId: crypto.randomUUID(), baseRevision: 0, initialSnapshot
  })).status, 201);
  const grant = await send(companionPath + '/arbiter-access', a, 'POST', {});
  assert.equal(grant.status, 200);
  const guestOrigin = { Origin: 'https://web.chess-publisher.org', 'Content-Type': 'application/json' };
  const joined = await send('/api/v1/arbiter/join', guestOrigin, 'POST', {
    accessCode: new URL(grant.data.accessUrl).searchParams.get('arbiter'), name: 'Fixture Arbiter', deviceId: 'staging-device'
  });
  assert.equal(joined.status, 200);
  const guest = { ...guestOrigin, Authorization: `Bearer ${joined.data.sessionToken}` };
  const guestView = await send('/api/v1/arbiter/tournament', guest);
  assert.deepEqual(guestView.data.permissions, { pairings: true, results: true, publish: false });
  assert.equal(guestView.data.tournament.players[0].birth, undefined);
  assert.equal((await send(companionPath + '/snapshot', guest)).status, 401);
  const board = { round: 1, board: 1, whiteKey: 'white', blackKey: 'black', result: '1 - 0' };
  const result = await send('/api/v1/arbiter/results', guest, 'POST', { ...board, baseRevision: 1 });
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.equal(result.data.revision, 2);
  assert.equal(result.data.submission.tournamentId, companionId);
  assert.deepEqual(Object.fromEntries(Object.keys(board).map(key => [key, result.data.submission[key]])), board);
  assert.equal(Object.hasOwn(result.data, 'snapshot'), false, 'A guest result response must not contain the private snapshot.');
  assert.equal(JSON.stringify(result.data).includes('private@example.test'), false);
  const received = await send(companionPath + '/snapshot', a);
  assert.equal(received.data.tournament.revision, 2);
  const receivedEvent = received.data.snapshot.data.tournaments[companionEvent.name];
  assert.equal(receivedEvent.pairings.liveBoards[1][0].result, '1 - 0');
  assert.equal(receivedEvent.players[0].birth, '2012-04-03');
  assert.equal(receivedEvent.settings.email, 'private@example.test');
  const pendingResults = await send(companionPath + '/arbiter-results', a);
  assert.equal(pendingResults.data.results[0].id, result.data.submission.id);
  const retryResult = await send('/api/v1/arbiter/results', guest, 'POST', { ...board, baseRevision: 2 });
  assert.equal(retryResult.status, 200);
  assert.equal(retryResult.data.unchanged, true);
  assert.equal(retryResult.data.revision, 2);
  assert.equal(Object.hasOwn(retryResult.data, 'snapshot'), false);

  const companionOrganizerEdit = await send(companionPath + '/mutations', a, 'POST', {
    mutationId: crypto.randomUUID(), baseRevision: 1,
    operations: tournamentOperations(companionEvent, { ...companionEvent,
      settings: { ...companionEvent.settings, city: 'Fixture city' } })
  });
  assert.equal(companionOrganizerEdit.status, 201);
  const jointHead = (await send(companionPath + '/snapshot', a)).data.snapshot.data.tournaments[companionEvent.name];
  assert.equal(jointHead.settings.city, 'Fixture city');
  assert.equal(jointHead.pairings.liveBoards[1][0].result, '1 - 0');

  await writeFile(worker, original);
  patch('--rollback-fence-only');
  await mf.setOptions(options);
  const rollbackRetry = await send('/api/v1/arbiter/results', guest, 'POST', { ...board, baseRevision: 3 });
  assert.equal(rollbackRetry.status, 200);
  assert.equal(rollbackRetry.data.submission.id, result.data.submission.id);
  assert.equal(Object.hasOwn(rollbackRetry.data, 'snapshot'), false);
  console.log('WORKER_RUNTIME_COMPANION_RESTRICTED_ACKNOWLEDGEMENT=PASS');
  console.log('WORKER_RUNTIME_MIGRATION_ISOLATION_AND_WRITE_FENCED_ROLLBACK=PASS');
} finally {
  await mf.dispose();
  await rm(runtime, { recursive: true, force: true });
}
