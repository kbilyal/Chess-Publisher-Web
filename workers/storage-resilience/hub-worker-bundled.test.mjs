import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import worker, { resetStorageCaches } from './bundle/hub-worker.js';

const sha256 = v => createHash('sha256').update(v).digest('hex');

function createBundledTestHarness() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE organizers (id TEXT PRIMARY KEY, display_name TEXT NOT NULL, user_id TEXT, created_at TEXT NOT NULL, disabled_at TEXT);
    CREATE TABLE users (id TEXT PRIMARY KEY, google_sub TEXT UNIQUE, email TEXT, name TEXT, avatar_url TEXT, organizer_id TEXT, created_at TEXT NOT NULL);
    CREATE TABLE organizer_credentials (id TEXT PRIMARY KEY, organizer_id TEXT NOT NULL, token_prefix TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, label TEXT NOT NULL, created_at TEXT NOT NULL, last_used_at TEXT, revoked_at TEXT);
    CREATE TABLE participant_access_tokens (id TEXT PRIMARY KEY, token_hash TEXT);
    CREATE TABLE tournaments (
      id TEXT PRIMARY KEY, owner_id TEXT, user_id TEXT, public_slug TEXT UNIQUE, is_public INTEGER,
      deleted_at TEXT, current_revision INTEGER, updated_at TEXT, name TEXT, status TEXT, format TEXT,
      pairing_system TEXT, time_control TEXT, rating_type TEXT, fide_rated INTEGER, federation TEXT, city TEXT,
      start_at TEXT, end_at TEXT, rounds_declared INTEGER, latest_round INTEGER, player_count INTEGER,
      current_checksum TEXT, current_object_key TEXT, snapshot_schema_version TEXT, manage_key_hash TEXT,
      created_at TEXT, published_at TEXT, purge_after TEXT, deleted_prev_is_public INTEGER, local_key TEXT
    );
    CREATE TABLE tournament_audit (
      tournament_id TEXT, action TEXT, revision INTEGER, client_version TEXT,
      details_json TEXT, created_at TEXT, organizer_id TEXT
    );
    CREATE TABLE publish_revisions (
      tournament_id TEXT, revision INTEGER, checksum TEXT, object_key TEXT,
      snapshot_schema_version TEXT, client_version TEXT, bytes INTEGER, created_at TEXT,
      PRIMARY KEY (tournament_id, revision)
    );
  `);
  const db = {
    prepare(sql) {
      const q = sqlite.prepare(sql);
      let args = [];
      return {
        bind(...v) { args = v; return this; },
        async first() { return q.get(...args) ?? null; },
        async all() { return { results: q.all(...args) }; },
        run() { return { meta: { changes: q.run(...args).changes } }; }
      };
    },
    async batch(stmts) {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const res = stmts.map(s => s.run());
        sqlite.exec('COMMIT');
        return res;
      } catch (e) {
        sqlite.exec('ROLLBACK');
        throw e;
      }
    }
  };
  const b2Objects = new Map();
  const r2Objects = new Map();
  let b2Down = false;
  let b2DownloadCount = 0;

  const r2Bucket = {
    async get(key) {
      const b = r2Objects.get(key);
      return b ? { async arrayBuffer() { return b.slice().buffer; } } : null;
    },
    async put(key, bytes) { r2Objects.set(key, new Uint8Array(bytes)); },
    async delete(key) { r2Objects.delete(key); },
    async list() { return { objects: [...r2Objects.keys()].map(key => ({ key })) }; },
    async head(key) { return r2Objects.has(key) ? { key } : null; }
  };

  async function mockFetch(input, init = {}) {
    const url = new URL(input);
    if (url.href === 'https://api.backblazeb2.com/b2api/v4/b2_authorize_account') {
      if (b2Down) return new Response(JSON.stringify({ code: 'service_unavailable' }), { status: 503 });
      return Response.json({
        accountId: 'acc-1',
        authorizationToken: 'tok-1',
        apiInfo: { storageApi: { apiUrl: 'https://api.b2.invalid', downloadUrl: 'https://dl.b2.invalid', allowed: { capabilities: ['writeFiles'] } } }
      });
    }
    if (url.origin === 'https://api.b2.invalid') {
      if (b2Down) return new Response(JSON.stringify({ code: 'service_unavailable' }), { status: 503 });
      if (url.pathname === '/b2api/v4/b2_list_buckets') {
        return Response.json({ buckets: [{ bucketId: 'bkt-1', bucketName: 'bkt-1' }] });
      }
      if (url.pathname === '/b2api/v4/b2_get_upload_url') {
        return Response.json({ uploadUrl: 'https://pod.b2.invalid/upload', authorizationToken: 'utok' });
      }
    }
    if (url.href === 'https://pod.b2.invalid/upload') {
      if (b2Down) return new Response(JSON.stringify({ code: 'service_unavailable' }), { status: 503 });
      const key = decodeURIComponent(new Headers(init.headers).get('X-Bz-File-Name'));
      b2Objects.set(key, new Uint8Array(init.body));
      return Response.json({ fileName: key });
    }
    if (url.origin === 'https://dl.b2.invalid') {
      b2DownloadCount += 1;
      if (b2Down) return new Response(JSON.stringify({ code: 'service_unavailable' }), { status: 503 });
      const key = decodeURIComponent(url.pathname.slice('/file/bkt-1/'.length));
      const b = b2Objects.get(key);
      return b ? new Response(b) : new Response(null, { status: 404 });
    }
    return new Response(null, { status: 404 });
  }

  const token = 'cp_org_bundled_test_token_0000000';
  const now = new Date().toISOString();
  sqlite.prepare('INSERT INTO organizers (id, display_name, created_at) VALUES (?, ?, ?)').run('org-1', 'Org 1', now);
  sqlite.prepare('INSERT INTO organizer_credentials (id, organizer_id, token_prefix, token_hash, label, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run('cred-1', 'org-1', token.slice(0, 14), sha256(token), 'Test', now);

  const env = {
    DB: db,
    B2_BUCKET: 'bkt-1',
    B2_BUCKET_ID: 'bkt-1',
    B2_KEY_ID: 'bkt-1',
    B2_APPLICATION_KEY: 'bkt-1',
    SNAPSHOT_R2: r2Bucket,
    STORAGE_MODE: 'dual_active',
    STORAGE_PREFERRED_READ: 'r2',
    HUB_BETA_CREATE_KEY: 'admin-key',
    SESSION_SECRET: 'bundled-worker-secret-'.repeat(2)
  };

  return {
    sqlite,
    env,
    token,
    b2Objects,
    r2Objects,
    mockFetch,
    setB2Down: v => { b2Down = v; },
    getB2Downloads: () => b2DownloadCount
  };
}

test('bundled hub-worker preserves protected markers, auth boundaries, conditional arbiter reads, and B2/R2 failover', async t => {
  const source = readFileSync(new URL('./bundle/hub-worker.js', import.meta.url), 'utf8');
  for (const marker of [
    'arbiter_snapshot_b2_v1',
    'arbiter_canonical_snapshot_read_v1',
    'arbiter_conditional_snapshot_read_v1',
    'private_cloud_sync_lineage_v1',
    'arbiter_pending_delivery_replace_v1',
    'arbiter_results_ack_guard_v1',
    'cloud_replica_repair_queue',
    'cloud_deleted_tournaments'
  ]) {
    assert.ok(source.includes(marker), `Missing marker in bundled worker: ${marker}`);
  }

  resetStorageCaches();
  const h = createBundledTestHarness();
  t.after(() => h.sqlite.close());
  const nativeFetch = globalThis.fetch;
  globalThis.fetch = h.mockFetch;
  t.after(() => { globalThis.fetch = nativeFetch; });

  // Health 200 and auth boundaries 401
  const health = await worker.fetch(new Request('https://api.chess-publisher.org/api/v1/health'), h.env);
  assert.equal(health.status, 200);
  const healthBody = await health.json();
  assert.equal(healthBody.ok, true);
  assert.equal(healthBody.r2Bound, true);
  assert.equal((await worker.fetch(new Request('https://api.chess-publisher.org/api/v1/cloud/workspace'), h.env)).status, 401);
  assert.equal((await worker.fetch(new Request('https://api.chess-publisher.org/api/v1/arbiter/tournament?knownTournamentId=x&knownRevision=1'), h.env)).status, 401);
  assert.equal((await worker.fetch(new Request('https://api.chess-publisher.org/api/v1/admin/storage/status'), h.env)).status, 401);

  // Create tournament & save rev 1
  const auth = { Authorization: `Bearer ${h.token}`, 'Content-Type': 'application/json' };
  const created = await (await worker.fetch(new Request('https://api.chess-publisher.org/api/v1/cloud/tournaments', {
    method: 'POST', headers: auth, body: JSON.stringify({ localKey: 'lk-1', name: 'Bundled Open' })
  }), h.env)).json();
  const tid = created.tournament.id;

  const snap = {
    data: {
      currentTournament: 'Bundled Open',
      tournaments: {
        'Bundled Open': {
          name: 'Bundled Open',
          players: [{ localKey: 'p1', pairingNumber: 1, name: 'A', rating: 2000 }, { localKey: 'p2', pairingNumber: 2, name: 'B', rating: 1900 }],
          pairings: { round: '1', liveBoards: { '1': [{ board: 1, whiteKey: 'p1', blackKey: 'p2', result: '-' }] } }
        }
      }
    }
  };
  const put1 = await worker.fetch(new Request(`https://api.chess-publisher.org/api/v1/cloud/tournaments/${tid}/snapshot`, {
    method: 'PUT', headers: auth, body: JSON.stringify({ baseRevision: 0, snapshot: snap })
  }), h.env);
  assert.equal(put1.status, 201);

  // Conditional arbiter poll skips storage
  const grant = await (await worker.fetch(new Request(`https://api.chess-publisher.org/api/v1/cloud/tournaments/${tid}/arbiter-access`, {
    method: 'POST', headers: auth, body: JSON.stringify({})
  }), h.env)).json();
  const accessCode = new URL(grant.accessUrl).searchParams.get('arbiter');
  const join = await (await worker.fetch(new Request('https://api.chess-publisher.org/api/v1/arbiter/join', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accessCode, name: 'Guest', deviceId: 'dev-1' })
  }), h.env)).json();
  const dlBefore = h.getB2Downloads();
  const poll = await (await worker.fetch(new Request(`https://api.chess-publisher.org/api/v1/arbiter/tournament?knownTournamentId=${tid}&knownRevision=1`, {
    headers: { Authorization: `Bearer ${join.sessionToken}` }
  }), h.env)).json();
  assert.equal(poll.unchanged, true);
  assert.equal(h.getB2Downloads(), dlBefore);

  // B2 outage failover: rev 2 commits via R2 & schedules repair
  h.setB2Down(true);
  resetStorageCaches();
  const snap2 = structuredClone(snap);
  snap2.data.tournaments['Bundled Open'].pairings.liveBoards['1'][0].result = '1 - 0';
  const put2 = await worker.fetch(new Request(`https://api.chess-publisher.org/api/v1/cloud/tournaments/${tid}/snapshot`, {
    method: 'PUT', headers: auth, body: JSON.stringify({ baseRevision: 1, snapshot: snap2 })
  }), h.env);
  assert.equal(put2.status, 201);

  // Admin storage status & repair when B2 returns
  h.setB2Down(false);
  resetStorageCaches();
  const statusRes = await (await worker.fetch(new Request('https://api.chess-publisher.org/api/v1/admin/storage/status', {
    headers: { 'X-Beta-Key': 'admin-key' }
  }), h.env)).json();
  assert.equal(statusRes.repair.backlog, 1);

  const repairRes = await (await worker.fetch(new Request('https://api.chess-publisher.org/api/v1/admin/storage/repair', {
    method: 'POST', headers: { 'X-Beta-Key': 'admin-key' }
  }), h.env)).json();
  assert.equal(repairRes.repaired, 1);
});

test('team Hub uses authenticated idempotent allocation, revision checks and public team rendering', async t => {
  resetStorageCaches();
  const h = createBundledTestHarness();
  const nativeFetch = globalThis.fetch;
  globalThis.fetch = h.mockFetch;
  t.after(() => { globalThis.fetch = nativeFetch; h.sqlite.close(); });
  const call = (path, method = 'GET', body, revision = undefined, token = h.token) => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    if (revision !== undefined) headers['X-Expected-Revision'] = String(revision);
    return worker.fetch(new Request('https://api.chess-publisher.org' + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body)
    }), h.env);
  };
  const id = n => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
  const ownerPath = '/api/v1/organizer/team-tournaments';
  const create = { localKey: 'team-' + id(1), name: 'Team <Test>', roundsDeclared: 1 };
  assert.equal((await (await call('/api/v1/team-capabilities')).json()).snapshotSchema, 'team-1.0');
  assert.equal((await call(ownerPath, 'POST', create, undefined, '')).status, 401);
  const created = await call(ownerPath, 'POST', create);
  assert.equal(created.status, 201);
  const { tournament } = await created.json();
  const repeated = await call(ownerPath, 'POST', create);
  assert.equal(repeated.status, 200);
  assert.equal((await repeated.json()).tournament.id, tournament.id);
  const team = {
    schemaVersion: 'team-1.0', localEventID: id(1), name: 'Team <Test>',
    start: '2027-01-01T10:00:00Z', timeZone: 'UTC', format: { roundRobin: { cycles: 1 } },
    boardCount: 1, roundCount: 1, rankingRound: 1, primary: 'matchPoints',
    teams: [2, 3].map((n, index) => ({ id: id(n), number: index + 1, name: 'Team ' + n, federation: 'BUL',
      roster: [{ id: id(n + 10), name: 'Player <' + n + '>', federation: 'BUL' }] })),
    rounds: [{ number: 1, closed: true, unpaired: [], matches: [{
      fixture: { id: id(20), first: id(2), second: id(3), firstColour: 'white', table: 1 },
      score: { first: { matchPoints: 2, gameHalves: 2 }, second: { matchPoints: 0, gameHalves: 0 } },
      boards: [{ number: 1, white: { id: id(12), name: 'Player <2>', federation: 'BUL' },
        black: { id: id(13), name: 'Player <3>', federation: 'BUL' }, result: 'whiteWin' }]
    }] }],
    standings: [2, 3].map((n, index) => ({ teamID: id(n), rank: index + 1, tied: false,
      points: { matchPoints: index === 0 ? 2 : 0, gameHalves: index === 0 ? 2 : 0 }, tieBreakValues: [] }))
  };
  const snapshot = { schemaVersion: 'team-1.0', client: { product: 'Chess-Publisher', version: 'test' },
    publication: { hubTournamentId: tournament.id, publicSlug: tournament.publicSlug }, team };
  const path = '/api/v1/organizer/tournaments/' + tournament.id + '/snapshot';
  assert.equal((await call(path, 'PUT', snapshot, 0, '')).status, 401);
  const otherToken = 'cp_org_bundled_team_other_0000000';
  h.sqlite.prepare('INSERT INTO organizers (id, display_name, created_at) VALUES (?, ?, ?)')
    .run('org-2', 'Other organizer', team.start);
  h.sqlite.prepare('INSERT INTO organizer_credentials (id, organizer_id, token_prefix, token_hash, label, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run('cred-2', 'org-2', otherToken.slice(0, 14), sha256(otherToken), 'Other', team.start);
  assert.equal((await call(path, 'PUT', snapshot, 0, otherToken)).status, 403);
  assert.equal((await call(path, 'PUT', { ...snapshot, team: { ...team, localEventID: id(99) } }, 0)).status, 409);
  assert.equal((await call(path, 'PUT', { ...snapshot, team: { ...team, privateNotes: 'private' } }, 0)).status, 400);
  const published = await call(path, 'PUT', snapshot, 0);
  assert.equal(published.status, 200, await published.clone().text());
  assert.equal((await published.json()).revision, 1);
  assert.equal((await call(path, 'PUT', snapshot, 0)).status, 409);
  const api = '/api/v1/public/tournaments/' + tournament.publicSlug;
  const visible = await (await call(api, 'GET', undefined, undefined, '')).json();
  assert.equal(visible.revision, 1);
  assert.deepEqual(visible.team, team);
  const page = await call(visible.teamPageUrl, 'GET', undefined, undefined, '');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('Content-Type'), /text\/html/);
  const html = await page.text();
  assert.match(html, /Team &lt;Test&gt;/);
  assert.match(html, /Player &lt;2&gt;/);
  assert.doesNotMatch(html, /Player <2>/);
});

test('team Hub validates optional public metadata, serves regulations file, rejects private keys, and exposes public page URL', async t => {
  resetStorageCaches();
  const h = createBundledTestHarness();
  const nativeFetch = globalThis.fetch;
  globalThis.fetch = h.mockFetch;
  t.after(() => { globalThis.fetch = nativeFetch; h.sqlite.close(); });
  const call = (path, method = 'GET', body, revision = undefined, token = h.token) => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    if (revision !== undefined) headers['X-Expected-Revision'] = String(revision);
    return worker.fetch(new Request('https://api.chess-publisher.org' + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body)
    }), h.env);
  };
  const caps = await (await call('/api/v1/team-capabilities')).json();
  assert.equal(caps.snapshotSchema, 'team-1.0');
  assert.equal(caps.metadataVersion, 1);

  const id = n => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
  const created = await (await call('/api/v1/organizer/team-tournaments', 'POST', {
    localKey: 'team-' + id(50), name: 'National Team Cup', roundsDeclared: 2
  })).json();
  const tid = created.tournament.id;
  const slug = created.tournament.publicSlug;

  // Upload regulations PDF via organizer regulations endpoint
  const pdfBytes = new Uint8Array(Buffer.from('%PDF-1.4\n%Team Regulations\n%%EOF\n'));
  const uploadRes = await worker.fetch(new Request(`https://api.chess-publisher.org/api/v1/organizer/tournaments/${tid}/regulations-file`, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + h.token,
      'Content-Type': 'application/pdf',
      'X-File-Name': 'Team-Regulations.pdf'
    },
    body: pdfBytes
  }), h.env);
  assert.equal(uploadRes.status, 201, await uploadRes.clone().text());
  const uploadedFile = (await uploadRes.json()).file;
  assert.ok(uploadedFile.objectKey.startsWith(`tournaments/${tid}/regulations/`));

  const team = {
    schemaVersion: 'team-1.0', localEventID: id(50), name: 'National Team Cup',
    start: '2027-03-10T09:30:00Z', end: '2027-03-11T17:00:00Z', timeZone: 'Europe/Sofia',
    format: { swiss: { rounds: 2 } }, boardCount: 2, roundCount: 2, rankingRound: 1,
    primary: 'matchPoints', swissBye: { matchPoints: 1, gameHalves: 2 },
    federation: 'BUL',
    location: { city: 'Sofia', venue: 'National Hall' },
    timeControl: '90+30', ratingType: 'Standard', fideRated: true, fideEventID: '445566',
    pinBoard: 'Round 2 lineups due by 09:15\nhttps://chess-publisher.org',
    staff: { organizer: 'Bulgarian Chess Federation', chiefArbiter: 'IA Ivan Petrov' },
    contact: { website: 'https://chess-publisher.org', email: 'arbiter@example.org' },
    schedule: {
      rounds: [{ round: 1, start: '2027-03-10T09:30:00Z', lineupDeadline: '2027-03-10T09:15:00Z', note: 'Hall A' }],
      openingCeremony: '2027-03-10 09:00',
      notes: 'Captains submit lineups 15 min before round start.'
    },
    regulations: {
      eligibility: 'Registered club teams',
      defaultTime: '30 min',
      prizeFund: '5000 EUR',
      attachment: uploadedFile
    },
    tieBreakLabels: ['GP', 'EDE'],
    teams: [51, 52].map((n, index) => ({
      id: id(n), number: index + 1, name: 'Club ' + n, federation: 'BUL',
      roster: [
        { id: id(n * 10 + 1), name: 'Player ' + n + 'A', federation: 'BUL', fideID: 2900000 + n, rating: 2200 },
        { id: id(n * 10 + 2), name: 'Player ' + n + 'B', federation: 'BUL', fideID: 2900100 + n, rating: 2100 }
      ]
    })),
    rounds: [{
      number: 1, closed: true, unpaired: [], matches: [{
        fixture: { id: id(90), first: id(51), second: id(52), firstColour: 'white', table: 1 },
        score: { first: { matchPoints: 2, gameHalves: 3 }, second: { matchPoints: 0, gameHalves: 1 } },
        boards: [
          { number: 1, white: { id: id(511), name: 'Player 51A', federation: 'BUL', fideID: 2900051, rating: 2200 },
            black: { id: id(521), name: 'Player 52A', federation: 'BUL', fideID: 2900052, rating: 2200 }, result: 'whiteWin' },
          { number: 2, white: { id: id(522), name: 'Player 52B', federation: 'BUL', fideID: 2900152, rating: 2100 },
            black: { id: id(512), name: 'Player 51B', federation: 'BUL', fideID: 2900151, rating: 2100 }, result: 'draw' }
        ]
      }]
    }],
    standings: [
      { teamID: id(51), rank: 1, tied: false, points: { matchPoints: 2, gameHalves: 3 }, tieBreakValues: [1.5, 2] },
      { teamID: id(52), rank: 2, tied: false, points: { matchPoints: 0, gameHalves: 1 }, tieBreakValues: [0.5, 0] }
    ]
  };
  const snapshot = {
    schemaVersion: 'team-1.0',
    client: { product: 'Chess-Publisher', version: 'test' },
    publication: { hubTournamentId: tid, publicSlug: slug },
    team
  };
  const snapPath = `/api/v1/organizer/tournaments/${tid}/snapshot`;

  // Foreign attachment objectKey must be rejected
  const badAttachment = structuredClone(snapshot);
  badAttachment.team.regulations.attachment.objectKey = 'tournaments/other_id/regulations/evil.pdf';
  assert.equal((await call(snapPath, 'PUT', badAttachment, 0)).status, 400);

  // Private fields must still be rejected
  const badPrivate = structuredClone(snapshot);
  badPrivate.team.notes = 'private arbiter note';
  assert.equal((await call(snapPath, 'PUT', badPrivate, 0)).status, 400);

  const published = await call(snapPath, 'PUT', snapshot, 0);
  assert.equal(published.status, 200, await published.clone().text());
  assert.equal((await published.json()).revision, 1);

  const detail = await (await call(`/api/v1/public/tournaments/${slug}`, 'GET', undefined, undefined, '')).json();
  assert.equal(detail.federation, 'BUL');
  assert.equal(detail.timeControl, '90+30');
  assert.equal(detail.playerCount, 4);
  assert.equal(detail.teamCount, 2);
  assert.equal(detail.boardCount, 2);
  assert.equal(detail.location, 'Sofia, National Hall');
  assert.equal(detail.publicPageUrl, `https://chess-publisher.org/tournaments?id=${slug}`);
  assert.equal(detail.pinBoard.text, team.pinBoard);
  assert.deepEqual(detail.tieBreaks, ['GP', 'EDE']);

  // Public regulations download works for team tournaments
  const fileRes = await call(`/api/v1/public/tournaments/${slug}/regulations-file`, 'GET', undefined, undefined, '');
  assert.equal(fileRes.status, 200);
  assert.match(fileRes.headers.get('Content-Type'), /application\/pdf/);
  assert.match(await fileRes.text(), /Team Regulations/);
});
