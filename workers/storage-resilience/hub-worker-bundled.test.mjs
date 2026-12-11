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
    CREATE TABLE tournaments (id TEXT PRIMARY KEY, owner_id TEXT, user_id TEXT, public_slug TEXT, is_public INTEGER, deleted_at TEXT, current_revision INTEGER, updated_at TEXT);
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
