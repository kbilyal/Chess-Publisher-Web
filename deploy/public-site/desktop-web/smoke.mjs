import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

const [url, modules, executablePath] = process.argv.slice(2);
const playwright = createRequire(`${modules}/package.json`)('playwright-core');
const browserName = process.env.CP_SAVE_BROWSER || 'chromium';
const saveOnly = Boolean(process.env.CP_SAVE_BROWSER);
assert.ok(['chromium', 'firefox', 'webkit'].includes(browserName));
const browserType = playwright[browserName];
await Promise.all(['.', 'workspace.html'].map(async pagePath => {
  const markup = await (await fetch(new URL(pagePath, url))).text();
  if (pagePath === 'workspace.html') {
    assert.match(markup, /182 Chess-Publisher v.*? \/ Gacrux 1\.12\.66`/);
  }
  const assets = [...markup.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="(\.\/[^"?]+\.(?:js|mjs|css))(?:\?v=([a-f0-9]+))?"/g)];
  assert.ok(assets.length >= 2, 'The release HTML must reference its bundled assets.');
  await Promise.all(assets.map(async ([, path, version]) => {
    assert.ok(version, `The release HTML must use a versioned URL for ${path}.`);
    const response = await fetch(new URL(`${path}?v=${version}`, url));
    assert.ok(response.ok, `Could not load deployed asset ${path}.`);
    const digest = createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');
    assert.equal(version, digest.slice(0, 10), `${path} must match the release referenced by the HTML.`);
  }));
}));
const browser = await browserType.launch(executablePath ? { executablePath } : {});
const screenshotDir = process.env.CP_AUDIT_SCREENSHOT_DIR || '';
if (screenshotDir) mkdirSync(screenshotDir, { recursive: true });
async function snap(page, name) {
  if (!screenshotDir) return;
  await page.screenshot({ path: join(screenshotDir, `${name}.png`) });
}

// Exercise the exact merge helper shipped in the generated browser artifact.
const mergeSource = await (await fetch(new URL('webview/CloudWorkspaceRedesign.js', url))).text();
const mergeStart = mergeSource.indexOf('    function stableArrayMergeKey(');
const mergeEnd = mergeSource.indexOf('    function applyConflictChoices(', mergeStart);
assert.ok(mergeStart >= 0 && mergeEnd > mergeStart, 'Generated Web merge functions missing');
const merge = runInNewContext(`
const text=v=>v==null?"":String(v).trim();
const clone=v=>v===undefined?undefined:JSON.parse(JSON.stringify(v));
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==="object"?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const stable=v=>JSON.stringify(canonical(v));
const equal=(a,b)=>stable(a)===stable(b);
${mergeSource.slice(mergeStart,mergeEnd)}
mergeThreeWay;
`);
const mergeBase = {
  settings: { tournamentFormat: 'Individual Swiss' },
  chessResults: { key: '12345', createdAt: '2026-11-28T11:00:00Z', clientId: 'smoke', publishCount: 38, lastUpload: '2026-12-01T10:00:00Z', activityLog: [] },
  pairings: { liveBoards: {}, engine: { firstRoundRegistrationSyncedSignature: 'base', firstRoundRegistrationNeedsResort: false } },
  players: [{ localKey: 'a', name: 'Alpha', fideId: '111', pairingNumber: 1 }]
};
const mergeLocal = structuredClone(mergeBase), mergeRemote = structuredClone(mergeBase);
mergeLocal.chessResults.publishCount=41; mergeRemote.chessResults.publishCount=39;
mergeLocal.chessResults.lastUpload='2026-12-04T11:06:03.436Z'; mergeRemote.chessResults.lastUpload='2026-12-03T17:39:20.404Z';
mergeLocal.chessResults.activityLog=[{ at:'2026-12-04T11:06:03.436Z',type:'ok',message:'Local publication' }];
mergeRemote.chessResults.activityLog=[{ at:'2026-12-03T17:39:20.404Z',type:'ok',message:'Remote publication' }];
mergeLocal.pairings.engine.firstRoundRegistrationSyncedSignature='local';
mergeRemote.pairings.engine.firstRoundRegistrationSyncedSignature='remote';
mergeLocal.players.push({ localKey:'b',name:'Beta',fideId:'222',pairingNumber:2 });
mergeRemote.players.push({ localKey:'c',name:'Gamma',fideId:'333',pairingNumber:3 });
const merged = merge(mergeBase,mergeLocal,mergeRemote);
assert.equal(merged.conflicts.length,0);
assert.equal(merged.value.chessResults.publishCount,41);
assert.equal(merged.value.chessResults.lastUpload,mergeLocal.chessResults.lastUpload);
assert.equal(merged.value.chessResults.activityLog.length,2);
assert.equal(merged.value.players.length,3);
assert.equal(merged.value.pairings.engine.firstRoundRegistrationSyncedSignature,'');
assert.equal(merged.value.pairings.engine.firstRoundRegistrationNeedsResort,true);
const duplicate = structuredClone(mergeRemote);duplicate.players[1].pairingNumber=2;
assert.ok(merge(mergeBase,mergeLocal,duplicate).conflicts.some(c=>c.path==='players'));
const changedIdentity = structuredClone(mergeRemote);changedIdentity.chessResults.key='99999';
assert.ok(merge(mergeBase,mergeLocal,changedIdentity).conflicts.some(c=>c.path==='chessResults.publishCount'));
const started = [mergeBase,mergeLocal,mergeRemote].map(x=>{const y=structuredClone(x);y.pairings.engine.firstRoundRegistrationLocked=true;return y;});
assert.ok(merge(...started).conflicts.some(c=>c.path==='players'));
console.log('Web publication metadata and conservative registration merge regression passed.');

const origin = new URL(url).origin;
const userA = { id: 'usr_smoke_a', email: 'a@example.com', name: 'Smoke Org A', organizerId: 'org_smoke_a' };
const userB = { id: 'usr_smoke_b', email: 'b@example.com', name: 'Smoke Org B', organizerId: 'org_smoke_b' };
const rows = new Map();
const hubRows = new Map();
let activeAuthUser = userA;
let failNextUpload = false;
let failedUploads = 0;
let putDelayMs = 0;
let conflictResponses = 0;
let rejectWith401 = false;
let uploadsAfter401 = 0;
let arbiterGrant = null;

function sha256Hex(v) {
  return createHash('sha256').update(String(v)).digest('hex');
}

async function seedGoogleCookieSession(page, user) {
  const scope = sha256Hex(user.organizerId);
  await page.addInitScript(({ user: u, scope: s }) => {
    if (!sessionStorage.getItem('cp.__e2e_seeded')) {
      sessionStorage.setItem('cp.__e2e_seeded', '1');
      sessionStorage.setItem('cp.desktop-web.session', JSON.stringify({
        authMode: 'cookie',
        scope: s,
        user: u
      }));
    }
  }, { user, scope });
}

async function installCloudFixture(page, expectedUser = userA,
    { authenticated = true, storage = { rows, hubRows } } = {}) {
  const { rows: privateRows, hubRows: publicRows } = storage;
  let isAuthed = authenticated;
  await page.route('https://accounts.google.com/**', route =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: '' })
  );
  const handleApiRoute = async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    const headers = {
      'access-control-allow-origin': origin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'GET, OPTIONS, POST, PUT, DELETE',
      'access-control-allow-headers': 'Authorization, Content-Type, X-Client-Version, X-Expected-Revision, X-Expected-Organizer'
    };
    const reply = (json, status = 200) => route.fulfill({ status, headers, json });
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });

    if (path === '/api/auth/config') return reply({ ok: true, googleClientId: 'smoke-client.apps.googleusercontent.com' });
    if (path === '/api/auth/me') {
      if (rejectWith401 || !isAuthed) return reply({ ok: true, authenticated: false, user: null });
      return reply({ ok: true, authenticated: true, user: activeAuthUser, organizer: { id: activeAuthUser.organizerId, displayName: activeAuthUser.name } });
    }
    if (path === '/api/auth/logout' && method === 'POST') {
      isAuthed = false;
      return reply({ ok: true });
    }

    const expectedOrg = (await request.allHeaders())['x-expected-organizer'];
    if (expectedOrg !== expectedUser.organizerId || rejectWith401) {
      if (path.includes('/snapshot') && method === 'PUT') uploadsAfter401 += 1;
      return reply({ ok: false, error: 'session_expired' }, 401);
    }

    if (path === '/api/v1/cloud/workspace') {
      return reply({ ok: true, organizer: { id: expectedUser.organizerId, displayName: expectedUser.name }, storage: { tournamentCount: privateRows.size, revisionCount: privateRows.size } });
    }
    if (path === '/api/v1/cloud/settings') {
      return reply({ ok: true, revision: 0, settings: null });
    }
    if (path === '/api/v1/cloud/tournaments') {
      if (method === 'GET') return reply({ ok: true, tournaments: [...privateRows.values()].map(r => r.tournament) });
      if (method === 'POST') {
        const { name, localKey } = request.postDataJSON();
        const id = `cloud_${String(privateRows.size + 1).padStart(32, '0')}`;
        const tournament = { id, name, localKey, revision: 0, updatedAt: new Date().toISOString() };
        privateRows.set(id, { tournament, snapshot: null, revisions: [] });
        return reply({ ok: true, tournament }, 201);
      }
    }

    const submissions = /^\/api\/v1\/cloud\/tournaments\/([^/]+)\/arbiter-results$/.exec(path);
    if (submissions && method === 'GET') return reply({ ok: true, results: privateRows.get(submissions[1])?.pending || [] });
    const arbiterMatch = /^\/api\/v1\/cloud\/tournaments\/([^/]+)\/arbiter-access$/.exec(path);
    if (arbiterMatch) {
      if (method === 'GET') {
        const row = privateRows.get(arbiterMatch[1]);
        return reply({ ok: true, tournamentId: arbiterMatch[1], grant: arbiterGrant, sessions: [],
          pendingResults: row?.reportedPending ?? row?.pending?.length ?? 0 });
      }
      if (method === 'POST') {
        arbiterGrant = { id: 'arb-grant:smoke', createdAt: new Date().toISOString(), lastUsedAt: null };
        return reply({ ok: true, tournamentId: arbiterMatch[1], grant: arbiterGrant, sessions: [], pendingResults: 0, accessUrl: 'https://web.chess-publisher.org/?arbiter=arb_smoke_code_1234567890' });
      }
      if (method === 'DELETE') {
        arbiterGrant = null;
        return reply({ ok: true, revoked: true, tournamentId: arbiterMatch[1] });
      }
    }

    const revMatch = /^\/api\/v1\/cloud\/tournaments\/([^/]+)\/revisions$/.exec(path);
    if (revMatch && method === 'GET') {
      const row = privateRows.get(revMatch[1]);
      return reply({ ok: true, tournament: row?.tournament, revisions: row?.revisions || [] });
    }

    const historical = /^\/api\/v1\/cloud\/tournaments\/([^/]+)\/revisions\/(\d+)$/.exec(path);
    if (historical && method === 'GET') {
      const row = privateRows.get(historical[1]);
      const snapshot = row?.history?.get(Number(historical[2]));
      return snapshot ? reply({ ok: true, snapshot, tournament: { ...row.tournament, revision: Number(historical[2]) } }) : reply({ error: 'not_found' }, 404);
    }
    const match = /^\/api\/v1\/cloud\/tournaments\/([^/]+)(?:\/(snapshot))?$/.exec(path);
    if (match) {
      const row = privateRows.get(match[1]);
      if (!row || (method === 'GET' && match[2] && !row.snapshot)) return reply({ error: 'not_found' }, 404);
      if (method === 'GET') return match[2]
        ? reply({ ok: true, private: true, snapshot: row.snapshot, tournament: row.tournament })
        : reply({ ok: true, private: true, tournament: row.tournament });
      if (method === 'PUT' && match[2]) {
        if (row.unconfirmedWrites) {
          row.unconfirmedWrites += 1;
          return reply({ ok: false, error: 'temporarily_unavailable' });
        }
        if (failNextUpload) {
          failNextUpload = false;
          failedUploads += 1;
          return reply({ error: 'temporarily_unavailable' }, 503);
        }
        if (putDelayMs > 0) await new Promise(resolve => setTimeout(resolve, putDelayMs));
        const { baseRevision, snapshot } = request.postDataJSON();
        if (baseRevision !== row.tournament.revision) {
          conflictResponses += 1;
          return reply({ error: 'cloud_revision_conflict' }, 409);
        }
        row.snapshot = snapshot;
        row.tournament = { ...row.tournament, revision: baseRevision + 1, updatedAt: new Date().toISOString() };
        (row.history ||= new Map()).set(row.tournament.revision, structuredClone(snapshot));
        row.revisions.unshift({ revision: row.tournament.revision, createdAt: row.tournament.updatedAt, deviceLabel: 'Browser', reason: 'sync', size: 1024 });
        if (row.interruptNextWrite) {
          const interrupt = row.interruptNextWrite;
          delete row.interruptNextWrite;
          interrupt.stored();
          await interrupt.release;
          return reply({ ok: true });
        }
        if (row.loseNextAck) {
          row.loseNextAck = false;
          return reply({ ok: true });
        }
        return reply({ ok: true, tournament: row.tournament, revision: row.tournament.revision });
      }
    }

    if (path === '/api/v1/organizer/tournaments') {
      if (method === 'GET') return reply({ ok: true, organizer: { id: expectedUser.organizerId }, tournaments: [...publicRows.values()] });
      if (method === 'POST') {
        const body = request.postDataJSON();
        const rec = { id: 'hub_smoke1', publicSlug: 'smoke-open', publicPageUrl: 'https://chess-publisher.org/tournaments?id=smoke-open', revision: 0, name: body.name, isPublic: true, deleted: false, manageToken: 'mg_smoke_1' };
        publicRows.set(rec.id, rec);
        return reply({ ok: true, tournament: rec }, 201);
      }
    }
    const pubSnap = /^\/api\/v1\/organizer\/tournaments\/([^/]+)\/snapshot$/.exec(path);
    if (pubSnap && method === 'PUT') {
      const rec = publicRows.get(pubSnap[1]);
      if (rec) rec.revision += 1;
      return reply({ ok: true, revision: rec?.revision || 1, checksum: 'sha256-smoke' });
    }
    return reply({ ok: true, settings: null });
  };
  await page.route('https://api.chess-publisher.org/**', handleApiRoute);
  await page.route('https://chess-publisher-hub-api-beta.kyamranbilyal.workers.dev/**', handleApiRoute);
}

function savedResult() {
  const snapshot = [...rows.values()][0]?.snapshot;
  const tournament = snapshot?.data?.tournaments?.['Browser workflow test'];
  return tournament?.pairings?.liveBoards?.['1']?.[0]?.result;
}

function advanceCloudFixture(row, snapshot) {
  const revision = row.tournament.revision + 1;
  row.snapshot = snapshot;
  row.tournament = { ...row.tournament, revision, updatedAt: new Date().toISOString() };
  row.history.set(revision, structuredClone(snapshot));
  return revision;
}

async function waitForCloudSave() {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (savedResult() === '1 - 0') return;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error(`Cloud autosave did not upload the result (records: ${rows.size}, interrupted uploads: ${failedUploads}).`);
}

async function checkCloudDeletion() {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  await installCloudFixture(page, userA);
  await seedGoogleCookieSession(page, userA);
  await page.goto(new URL('workspace.html', url).href);
  await page.locator('#firstTournamentName').waitFor();
  const name = 'Test Open';
  const id = 'cloud_' + 'a'.repeat(32);
  const other = 'cloud_' + 'b'.repeat(32);
  const tournament = { id, name, localKey: 'key-a', revision: 3, updatedAt: '2026-12-19T13:00:00Z' };
  const entry = await page.evaluate(() => createEmptyTournament());
  entry.players = [{ name: 'Test Player', localKey: 'p1', pairingNumber: 1 }];
  entry.cloud = { cloudTournamentId: id, internalId: 'key-a' };
  const snapshot = { currentTournament: name, data: { currentTournament: name, tournaments: { [name]: entry } } };
  const record = { tournament, snapshot };
  rows.set(id, record);
  rows.set(other, { tournament: { ...tournament, id: other, localKey: 'key-b', revision: 2 } });
  const deletes = [];
  let mode = 'conflict';
  // Keep every destructive request within this isolated fixture.
  await page.route('**/api/**', async route => {
    const req = route.request();
    if (req.method() !== 'DELETE') return route.fallback();
    const headers = await req.allHeaders();
    deletes.push([req.url(), headers['x-expected-organizer'], headers['x-expected-revision']]);
    const success = mode === 'success';
    if (success) rows.delete(id);
    return route.fulfill({
      headers: { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' },
      status: mode === 'conflict' ? 409 : 200,
      json: { ok: true, private: true, deleted: true, permanent: true, deletedRevision: 3, tournamentId: success ? id : other }
    });
  });
  await page.locator('#cpNewOnlineChoice').click();
  const target = page.locator('#cpNewOnlineTournamentBody tr').filter({ has: page.locator('td:nth-child(2)', {hasText: /^3$/}) });
  const open = () => target.locator('.cp-cloud-delete-row').click();
  const dialog = page.locator('#cpCloudDelete');
  const status = dialog.locator('[role=status]');
  const cancel = () => dialog.locator('.cancel').click();
  let downloads = 0;
  page.on('download', () => { downloads++; });
  const commit = dialog.locator('.danger');
  const downloadButton = dialog.locator('.download');
  async function saveBackup() {
    const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()]);
    assert.equal(await download.failure(), null);
    assert.match(download.suggestedFilename(), /aaaaaaaa - r3\.json$/);
    return readFileSync(await download.path());
  }
  await page.evaluate(id => {
    data.currentTournament = 'Active';
    data.tournaments.Active = { cloud: { cloudTournamentId: id } };
  }, id);
  await open();
  await status.getByText(/different tournament/).waitFor();
  assert.ok(await downloadButton.isEnabled(), 'The current tournament must still allow a backup');
  assert.equal(JSON.parse(await saveBackup()).data.currentTournament, name);
  assert.ok(await commit.isDisabled());
  await cancel();
  await page.evaluate(() => { delete data.tournaments.Active; data.currentTournament = ''; });
  arbiterGrant = { id: 'guest' };
  await open();
  await status.getByText(/Guest Arbiter/).waitFor();
  await saveBackup();
  assert.ok(await commit.isEnabled(), 'An existing invitation alone must not block permanent deletion');
  assert.match(await commit.textContent(), /end guest access/i);
  await snap(page, 'cloud-delete-guest');
  await cancel();
  assert.equal(arbiterGrant.id, 'guest');
  assert.equal(deletes.length, 0);
  await open();
  await dialog.locator('.danger:enabled').waitFor();
  arbiterGrant = { id: 'replacement' };
  await commit.click();
  await status.getByText(/guest.*changed/i).waitFor();
  await cancel();
  assert.equal(deletes.length, 0);
  const pending = { id: 'guest-result-1', tournamentId: id, round: 4, board: 12, result: '1 - 0',
    updatedAt: '2026-12-19T13:02:00Z', arbiterName: 'Test <Guest>' };
  record.pending = [pending];
  await open();
  await status.getByText(/1 pending guest result/).waitFor();
  assert.match(await dialog.locator('.guest-results').textContent(), /Round 4 · Board 12 · 1 - 0 · Test <Guest>/);
  assert.equal(await commit.textContent(), 'Delete tournament and 1 result');
  await snap(page, 'cloud-pending-mobile');
  await cancel();
  assert.equal(deletes.length, 0);
  await open();
  await dialog.locator('.danger:enabled').waitFor();
  record.pending = [{ ...pending, result: '0 - 1', updatedAt: '2026-12-19T13:03:00Z' }];
  await commit.click();
  await status.getByText(/pending results changed/i).waitFor();
  await cancel();
  assert.equal(deletes.length, 0);
  arbiterGrant = null;
  record.reportedPending = 2;
  await open();
  await status.getByText(/verify every pending/).waitFor();
  assert.ok(await commit.isDisabled());
  await cancel();
  delete record.reportedPending;
  record.pending = [{ ...pending, tournamentId: other }];
  await open();
  await status.getByText(/verify every pending/).waitFor();
  assert.ok(await commit.isDisabled());
  await cancel();
  record.pending = [];
  record.snapshot = null;
  await open();
  await status.getByText(/verification failed/).waitFor();
  assert.ok(await downloadButton.isDisabled() && await commit.isDisabled());
  await cancel();
  record.snapshot = { ...snapshot, data: { ...snapshot.data, tournaments: { ...snapshot.data.tournaments, extra: {} } } };
  await open();
  await status.getByText(/does not match/).waitFor();
  await cancel();
  record.snapshot = snapshot;
  await open();
  await dialog.locator('.download:enabled').waitFor();
  assert.equal(await dialog.locator('input').count(), 0, 'Deletion needs only a confirmation click');
  await dialog.locator('.danger:enabled').waitFor();
  assert.equal(await dialog.locator('.target').textContent(), name);
  assert.match(await dialog.locator('.details').textContent(), new RegExp(id));
  assert.ok(await dialog.locator('.cancel').evaluate(el => el === document.activeElement));
  await page.keyboard.press('Enter');
  await dialog.waitFor({state:'detached'});
  assert.equal(deletes.length, 0);
  async function review() {
    await open();
    await dialog.locator('.danger:enabled').waitFor();
  }
  await review();
  const size = await downloadButton.boundingBox();
  assert.ok(size.height >= 48 && size.width >= 280, 'Mobile download button must be easy to tap');
  await snap(page, 'cloud-download-ready');
  await page.evaluate(() => {
    window.originalBackup = window.cpWebDownloadTournamentBackup;
    window.cpWebDownloadTournamentBackup = () => { throw new Error('Blocked download'); };
  });
  await downloadButton.click();
  await dialog.getByText(/could not start/i).waitFor();
  assert.ok(await commit.isEnabled(), 'Optional download failure must not block confirmation');
  assert.equal(deletes.length, 0);
  await page.evaluate(() => { window.cpWebDownloadTournamentBackup = window.originalBackup; });
  const bytes = await saveBackup();
  const backup = JSON.parse(bytes);
  assert.deepEqual(Object.keys(backup.data.tournaments), [name]);
  assert.equal(backup.data.tournaments[name].cloud, undefined);
  assert.equal(backup.data.tournaments[name].players[0].name, 'Test Player');
  await dialog.getByText(/Downloads/).waitFor();
  assert.deepEqual(await saveBackup(), bytes);
  assert.ok(await commit.isEnabled());
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  assert.equal(deletes.length, 0);
  const optionalDownloads = downloads;
  await review();
  await snap(page, 'cloud-delete-mobile');
  record.tournament = { ...tournament, revision: 4 };
  await commit.click();
  await status.getByText(/tournament changed/).waitFor();
  await cancel();
  assert.equal(deletes.length, 0);
  record.tournament = tournament;
  await page.setViewportSize({ width: 1440, height: 920 });
  await snap(page, 'cloud-list');
  for (mode of ['conflict', 'wrong-receipt', 'success']) {
    if (mode === 'wrong-receipt') arbiterGrant = { id: 'guest' };
    if (mode === 'success') record.pending = [pending, { ...pending, id: 'second', board: 13, result: '-' }];
    await review();
    if (mode === 'success') {
      assert.equal(await dialog.locator('.guest-results li').count(), 2);
      assert.match(await status.textContent(), /end Guest Arbiter access.*2 pending guest results/);
      assert.equal(await commit.textContent(), 'Delete tournament and 2 results');
      await page.setViewportSize({ width: 1024, height: 480 });
      const box = await commit.boundingBox();
      assert.ok(box.y > 0 && box.y + box.height <= 480, 'Keep the confirmation button in view on a short PC window');
      assert.ok(await commit.evaluate(button => {
        const r = button.getBoundingClientRect();
        return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === button;
      }), 'The button must receive the mouse click without scrolling the results');
      await snap(page, 'cloud-pending-desktop');
      await commit.click();
    }
    else await commit.evaluate(button => { button.click(); button.click(); });
    if (mode === 'success') break;
    await status.getByText(/Deletion unconfirmed/).waitFor();
    assert.ok(await commit.isDisabled());
    await cancel();
  }
  await dialog.waitFor({ state: 'detached' });
  await page.locator('#cpNewOnlineState').getByText(/Deleted/).waitFor();
  assert.equal(await page.locator('#cpNewOnlineTournamentBody tr').count(), 1);
  assert.equal(await page.locator('#cpNewOnlineTournamentBody td:nth-child(2)').textContent(), '2');
  assert.deepEqual(deletes, Array(3).fill(['https://api.chess-publisher.org/api/v1/cloud/tournaments/' + id, userA.organizerId, '3']));
  assert.deepEqual([...rows.keys()], [other]);
  assert.equal(downloads, optionalDownloads, 'Confirming deletion must not start a download');
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#cpNewLocalChoice').click()]);
  await picker.setFiles({ name: 'backup.json', mimeType: 'application/json', buffer: bytes });
  await page.waitForFunction(() => getCurrentTournament()?.players?.[0]?.name === 'Test Player');
  assert.notEqual(await page.evaluate(() => getCurrentTournament().cloud?.cloudTournamentId), id);
  await page.close();
  rows.clear();
  arbiterGrant = null;
  console.log('Private Cloud deletion, Guest Arbiter access, pending result review, optional backup and recovery passed.');
}

async function macSidebarPreview() {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  try {
    await installCloudFixture(page, userA, { storage: { rows: new Map(), hubRows: new Map() } });
    await seedGoogleCookieSession(page, userA);
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(new URL('workspace.html?ui=mac', url).href);
    await page.locator('#firstTournamentName').fill('Sidebar preview');
    await page.locator('#cpNewTournamentCreateBtn').click();
    await page.locator('#main').waitFor();
    const nav = page.locator('#cpMacSidebar');
    await nav.waitFor();
    const action = name => nav.getByRole('button', { name, exact: true });
    assert.equal(await nav.locator('.cp-mac-link').count(), 9);
    for (const name of ['Pairings & Results', 'Standings', 'Special Prizes']) {
      assert.ok(await action(name).isDisabled(), name);
    }
    async function checkContrast(selector) {
      const ratio = await page.locator(selector).first().evaluate(node => {
        const rgb = color => color.match(/[\d.]+/g).map(Number);
        const lum = values => values.slice(0, 3).reduce((sum, channel, i) => {
          const s = channel / 255;
          return sum + [0.2126,0.7152,0.0722][i] *
            (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);
        }, 0);
        const fg = lum(rgb(getComputedStyle(node).color));
        for (let parent = node; parent; parent = parent.parentElement) {
          const color = rgb(getComputedStyle(parent).backgroundColor);
          if (color.length === 4 && color[3] < 1) continue;
          const bg = lum(color);
          return (Math.max(fg,bg) + 0.05) / (Math.min(fg,bg) + 0.05);
        }
        throw new Error('No solid background found');
      });
      assert.ok(ratio >= 4.5, selector + ' has contrast ' + ratio);
    }
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForFunction(() => document.getElementById('appWindow').dataset.macTheme === 'Dark');
    await page.evaluate(() => { void appAlert('Preview warning', 'Workspace test', 'warning'); });
    await page.locator('#appMessageOk').waitFor();
    await checkContrast('#appMessageText');
    await page.locator('#appMessageOk').click();
    for (const scheme of ['dark','light']) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForFunction(mode => document.getElementById('appWindow').dataset.macTheme === mode,
        scheme === 'dark' ? 'Dark' : 'Light');
      for (const selector of ['#cpMacSidebar .cp-mac-brand','#cpMacSidebar .cp-mac-group',
        '#cpMacSidebar [aria-current]', '#mainTournamentName']) await checkContrast(selector);
      await checkContrast('#currentFileLabel');
      const surface = loc => loc.evaluate(el => getComputedStyle(el).backgroundColor);
      assert.notEqual(await surface(action('Tournament Setup')), await surface(action('Players')),
        'Selected page must be visually distinct in ' + scheme);
      await snap(page, 'registration-visual-mac-setup-' + scheme);
    }
    // Complete initial ownership assignment before measuring appearance-only changes.
    // Compare the entire tournament including Cloud metadata after another flush.
    const snapshot = () => page.evaluate(async () => {
      await cpFlushPersistence();
      await window.cpWebFlushAutosave();
      await window.cpWebWaitAutosaveIdle();
      return [stateDirty, JSON.stringify(getCurrentTournament())];
    });
    await snapshot();
    await page.waitForFunction(owner => getCurrentTournament()?.cloud?.ownerId === owner &&
      Number(getCurrentTournament()?.cloud?.baseRevision) > 0, userA.organizerId);
    const before = await snapshot();
    for (const [mode, expected] of [['System','Light'], ['Light','Dark'], ['Dark','Light']]) {
      await action('Appearance: ' + mode).click();
      assert.equal(await page.locator('#appWindow').getAttribute('data-mac-theme'), expected);
    }
    assert.deepEqual(await page.evaluate(() => [stateDirty, JSON.stringify(getCurrentTournament())]), before);
    assert.deepEqual(await snapshot(), before);
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForFunction(() => document.getElementById('appWindow').dataset.macTheme === 'Dark');
    await action('Tie-Breaks').click();
    await page.waitForFunction(() => document.activeElement?.id === 'tieBreakAddSelect');
    for (const [label, id] of [['Schedule','schedule'], ['Players','registration'],
      ['Publishing','chessresults'], ['Export & Print','exportPage'], ['Tournament Setup','main']]) {
      await action(label).click();
      await page.locator('#' + id + '.active').waitFor();
      assert.equal(await nav.locator('[aria-current]').count(), 1);
      await checkContrast('#' + id);
      await snap(page, 'registration-visual-mac-' + id + '-dark');
    }
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await nav.isHidden());
    assert.ok(await page.locator('#tabMain').isVisible());
    await page.setViewportSize({ width: 1440, height: 900 });
    await action('Players').click();
    const disclosure = page.locator('.cp-reg-manual-collapse-btn');
    if (await disclosure.count() && await disclosure.getAttribute('aria-expanded') === 'false') await disclosure.click();
    await page.locator('#manualName').fill('Alpha');
    await page.locator('#manualFirstName').fill('One');
    await page.locator('#manualAddPlayerBtn').click();
    await page.locator('#registeredBody tr').first().locator('td').nth(2).click();
    await action('Player Inspector').click();
    await page.locator('#cpMacInspector h3').waitFor();
    assert.equal(await page.locator('#cpMacInspector h3').textContent(), 'Alpha, One');
    assert.ok(await page.locator('#cpMacInspector button').last().isHidden());
    await checkContrast('#cpMacInspector h3');
    await checkContrast('#cpRatingListLibraryStatus');
    await checkContrast('.cp-reg-fide-search-hint');
    await checkContrast('.cp-reg-export-label');
    const exports = '#startingRankBox .cp-reg-export-segmented button:visible';
    assert.equal(await page.locator(exports).count(), 3);
    for (let index = 0; index < 3; index++) {
      const selector = exports + ' >> nth=' + index;
      await checkContrast(selector);
      await page.locator(selector).hover();
      await checkContrast(selector);
    }
    await page.locator('#cpMacInspector h3').hover();
    const clipped = await page.locator('#startingRankBox .cp-reg-subbar-muted button:visible').evaluateAll(buttons =>
      buttons.filter(button => {
        const bounds = button.closest('#startingRankBox').getBoundingClientRect();
        const rect = button.getBoundingClientRect();
        return rect.left < bounds.left - 1 || rect.right > bounds.right + 1;
      }).map(button => button.textContent));
    assert.deepEqual(clipped, [], 'Inspector must not clip player export actions');
    await snap(page, 'registration-visual-mac-inspector-dark');
    await action('Tournament Setup').click();
    assert.ok(await page.locator('#cpMacInspector').isHidden());
    await action('Classic view').click();
    assert.equal(await page.locator('#cpMacInspector').count(), 0);
    assert.equal(await page.locator('#appWindow').getAttribute('data-mac-theme'), null);
    assert.equal(await nav.count(), 0);
    assert.ok(await page.locator('#tabMain').isVisible());
    assert.equal(await page.locator('#mainTournamentSelect').inputValue(), 'Sidebar preview');
  } finally {
    await page.close();
  }
}

async function crossBrowserSaveOnly() {
  const page = await browser.newPage({ viewport: { width: 1440, height: 920 }, acceptDownloads: true });
  await installCloudFixture(page, userA);
  await seedGoogleCookieSession(page, userA);
  await page.goto(new URL('workspace.html', url).href);
  await page.locator('#firstTournamentName').waitFor();
  await page.locator('#firstTournamentName').fill('Browser workflow test');
  await page.locator('#cpNewTournamentCreateBtn').click();
  await page.locator('#main').waitFor();
  assert.equal(await page.locator('#mainTournamentSelect').inputValue(), 'Browser workflow test');
  await page.locator('#tabRegistration').click();
  const disclosure = page.locator('.cp-reg-manual-collapse-btn');
  if (await disclosure.count() && await disclosure.getAttribute('aria-expanded') === 'false') await disclosure.click();
  await page.locator('#manualName').waitFor();
  assert.equal(await page.locator('#manualFirstName').getAttribute('aria-label'),'First name');
  for (const name of ['Alpha, One', 'Beta, Two', 'Gamma, Three', 'Delta, Four']) {
    const [last,first]=name.split(', ');
    await page.locator('#manualName').fill(last);
    await page.locator('#manualFirstName').fill(first);
    await page.locator('#manualAddPlayerBtn').click();
    await page.waitForFunction(expected => getCurrentTournament().players.some(p => p.name === expected), name);
    assert.equal(await page.locator('#manualFirstName').inputValue(),'');
    await page.evaluate(() => cpFlushPersistence());
  }
  assert.deepEqual(await page.evaluate(()=>parseRegistrationCsvPlayers(
    'Last name;First name;Rating\nVan der Berg;Anna Maria;1800\nИванов;Иван;1500'
  ).players.map(p=>p.name)),['Van der Berg, Anna Maria','Иванов, Иван']);
  assert.equal(await page.evaluate(() => typeof window.showSaveFilePicker), 'undefined',
    'This gate must exercise the browser without a native save picker.');
  await page.locator('#fileMenuRoot > .menu-button').click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#fileMenu button[onclick^="fileSaveAsTournament"]').click()
  ]);
  // WebKit can normalize spaces in a suggested download filename to underscores.
  // Allow only that known normalization; still check the actual JSON and roster.
  const filename = download.suggestedFilename();
  const allowedNames = browserName === 'webkit'
    ? ['Browser workflow test.json', 'Browser_workflow_test.json']
    : ['Browser workflow test.json'];
  assert.ok(allowedNames.includes(filename), 'Unexpected download filename: ' + filename);
  assert.equal(await download.failure(), null);
  const file = await download.path();
  const backup = JSON.parse(readFileSync(file, 'utf8'));
  const names = ['Alpha, One', 'Beta, Two', 'Gamma, Three', 'Delta, Four'].sort();
  assert.equal(backup.currentTournament, 'Browser workflow test');
  assert.deepEqual(backup.data.tournaments[backup.currentTournament].players.map(p => p.name).sort(), names);
  assert.equal(backup.telegramGlobal?.token, undefined);
  await page.waitForFunction(() => !cpTournamentScopedOperationBusy);
  assert.equal(await page.evaluate(() => cpNativeTournamentFileHandle), null);
  await page.evaluate(() => cpFlushPersistence());
  assert.deepEqual(await page.evaluate(() => {
    const data = JSON.parse(window.cpWebStorage.getItem('ChessPublisherProfessionalData'));
    return data.tournaments[data.currentTournament].players.map(p => p.name).sort();
  }), names);
  await page.reload();
  await page.waitForFunction(() => getCurrentTournament()?.players?.length === 4);
  assert.deepEqual(await page.evaluate(() => getCurrentTournament().players.map(p => p.name).sort()), names);
  // Open the downloaded bytes via the ordinary file input. The original remains read-only.
  await page.locator('#fileMenuRoot > .menu-button').click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('#fileMenu button[onclick^="fileOpenTournament"]').click()
  ]);
  await chooser.setFiles({ name: download.suggestedFilename(), mimeType: 'application/json', buffer: readFileSync(file) });
  await page.waitForFunction(name => !cpTournamentScopedOperationBusy && cpNativeTournamentFileName === name, filename);
  assert.deepEqual(await page.evaluate(() => getCurrentTournament().players.map(p => p.name).sort()), names);
  assert.equal(await page.evaluate(() => cpNativeTournamentFileHandle), null);
  await page.close();
  console.log(browserName + ': Save As, JSON download, workspace persistence, reload and file open passed.');
}

try {
  if (process.env.CP_ARBITER_SIM || process.env.CP_ARBITER_SCALE || process.env.CP_ARBITER_SMOKE) {
  // 2. Boot Google-authenticated workspace
  const page = await browser.newPage({ viewport: { width: 1440, height: 920 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const inboundDiagnostics = [];
  page.on('console', message => { if (/Automatic Cloud receive|\[SYNC r4\]|Cloud workspace|Cloud autosave/.test(message.text())) inboundDiagnostics.push(message.text()); });
  await installCloudFixture(page, userA);
  await seedGoogleCookieSession(page, userA);
  await page.goto(new URL('workspace.html', url).href);

  // Confirm Online & Cloud (Beta) tab and manual token controls do not exist
  assert.equal(await page.locator('#tabHub, #hub, #hubOrganizerToken').count(), 0);

  await page.locator('#firstTournamentName').waitFor();
  await page.waitForFunction(() => typeof resortStartingList === 'function' && typeof cpFlushPersistence === 'function');
  await page.locator('#firstTournamentName').fill('Browser workflow test');
  await page.locator('#cpNewTournamentCreateBtn').click();
  await page.locator('#main').waitFor();
  assert.equal(await page.locator('#mainTournamentSelect').inputValue(), 'Browser workflow test');
  console.log('Tournament created in the Google-authenticated web workspace.');

    const { exerciseArbiter, simulate, scaleRegistration } = await import('./arbiter-smoke.mjs');
    page.on('pageerror', e => console.error(e.message));
    if (process.env.CP_ARBITER_SCALE) await scaleRegistration(page);
    else {
      await exerciseArbiter(page);
      if (process.env.CP_ARBITER_SIM) {
        await page.locator('#tabMain').click();
        await simulate(page);
      }
    }
    assert.deepEqual(errors, []);

  } else if (saveOnly) {
    await crossBrowserSaveOnly();
  } else {
  await checkCloudDeletion();
  // 1. Verify login page has no manual token entry and unauthenticated workspace redirects to ./
  if (['localhost','127.0.0.1'].includes(new URL(url).hostname)) await macSidebarPreview();
  const unauthPage = await browser.newPage();
  await installCloudFixture(unauthPage, userA, { authenticated: false });
  await unauthPage.goto(new URL('workspace.html', url).href);
  await unauthPage.getByRole('heading', { name: 'Chess-Publisher Web' }).waitFor();
  assert.equal(await unauthPage.locator('#legacy-token-details, #organizer-token').count(), 0);
  await unauthPage.close();

  // Exercise the real fetch wrapper without delaying the tournament scenario.
  const throttled = await browser.newPage();
  await installCloudFixture(throttled, userA);
  await seedGoogleCookieSession(throttled, userA);
  await throttled.goto(new URL('workspace.html', url).href);
  const retryUrl = 'https://api.chess-publisher.org/api/v1/cloud/retry-fixture';
  let retryHeader = '120';
  await throttled.route(retryUrl, route => route.fulfill({
    status: route.request().method() === 'OPTIONS' ? 204 : 429,
    headers: {
      'Access-Control-Allow-Origin': new URL(url).origin,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'X-Expected-Organizer',
      'Access-Control-Expose-Headers': 'Retry-After',
      'Retry-After': retryHeader
    }
  }));
  const probeRetry = () => throttled.evaluate(async endpoint => {
    const start = Date.now();
    await fetch(endpoint);
    return {start, deadline:window.__cpLastHubRetryAfter?.untilMs};
  }, retryUrl);
  const numeric = await probeRetry();
  assert.ok(numeric.deadline >= numeric.start + 120000, 'Honor 120s Retry-After');
  retryHeader = '5';
  assert.equal((await probeRetry()).deadline, numeric.deadline, 'A shorter hint cannot lift a cooldown');
  retryHeader = new Date(numeric.start + 240000).toUTCString();
  assert.equal((await probeRetry()).deadline, Date.parse(retryHeader), 'Honor an HTTP date');
  await throttled.close();

  // 2. Boot Google-authenticated workspace
  const page = await browser.newPage({ viewport: { width: 1440, height: 920 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const inboundDiagnostics = [];
  page.on('console', message => { if (/Automatic Cloud receive|\[SYNC r4\]|Cloud workspace|Cloud autosave/.test(message.text())) inboundDiagnostics.push(message.text()); });
  await installCloudFixture(page, userA);
  await seedGoogleCookieSession(page, userA);
  await page.goto(new URL('workspace.html', url).href);

  // Confirm Online & Cloud (Beta) tab and manual token controls do not exist
  assert.equal(await page.locator('#tabHub, #hub, #hubOrganizerToken').count(), 0);

  await page.locator('#firstTournamentName').waitFor();
  await page.waitForFunction(() => typeof resortStartingList === 'function' && typeof cpFlushPersistence === 'function');
  await page.locator('#firstTournamentName').fill('Browser workflow test');
  await page.locator('#cpNewTournamentCreateBtn').click();
  await page.locator('#main').waitFor();
  assert.equal(await page.locator('#mainTournamentSelect').inputValue(), 'Browser workflow test');
  console.log('Tournament created in the Google-authenticated web workspace.');

  await page.locator('#cpMenuMyCloudTournaments').waitFor({ state: 'attached' });
  await page.locator('#cpMenuGuestArbiterAccess').waitFor({ state: 'attached' });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 920 });
    for (const [label, heading, control] of [
      ['Tournament presets…', 'Tournament presets', 'Tournament preset'],
      ['Import from Excel / CSV…', 'Import participants', 'Paste spreadsheet'],
      ['Spreadsheet reports…', 'Spreadsheet reports', 'List'],
    ]) {
      await page.locator('#fileMenuRoot > .menu-button').click();
      await page.locator('#fileMenu').getByRole('button', { name: label, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: heading, exact: true });
      await dialog.getByLabel(control, { exact: true }).waitFor();
      assert.equal(await page.locator('#fileMenu').isVisible(), false);
      await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    }
    for (const [menuId, commandCount] of [['fileMenu', 15], ['pairingsMenu', 13]]) {
      const button = page.locator(`#${menuId}Root > .menu-button`);
      await button.click();
      const menu = page.locator(`#${menuId}`);
      await menu.waitFor();
      if (menuId === 'fileMenu') {
        const bounds = await menu.boundingBox();
        const trigger = await button.boundingBox();
        assert.ok(bounds.y <= trigger.y + trigger.height + 8, 'Files should open next to its button');
        assert.ok(bounds.y + bounds.height <= page.viewportSize().height, 'Files must fit the viewport');
      }
      const icons = await menu.locator(':scope > button:visible').evaluateAll(commands => Promise.all(commands.map(async command => {
        const style = getComputedStyle(command, '::before');
        const source = style.maskImage.match(/^url\("(data:image\/svg\+xml,[^"]+)"\)$/)?.[1];
        const image = new Image();
        if (source) image.src = source;
        return {
          label: command.querySelector('span')?.textContent,
          content: style.content,
          size: [style.width, style.height],
          decodes: Boolean(source) && await image.decode().then(() => image.naturalWidth > 0, () => false)
        };
      })));
      assert.equal(icons.length, commandCount, `${width}px #${menuId} command count`);
      for (const icon of icons) {
        assert.equal(icon.content, '""', `${width}px ${icon.label} must render without a font glyph`);
        assert.deepEqual(icon.size, ['16px', '16px'], `${width}px ${icon.label} icon size`);
        assert.ok(icon.decodes, `${width}px ${icon.label} needs a decodable SVG icon`);
      }
      await button.click();
    }
  }
  await page.setViewportSize({ width: 1440, height: 920 });
  console.log('Files and Pairings commands render font-independent icons on desktop and mobile.');

  // Exercise tournament filtering with isolated display-only rows; never open,
  // create or publish a tournament as part of this layout test.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => newTournamentPrompt());
  await page.locator('#createScreen').waitFor({state:'visible'});
  await page.evaluate(async () => { await openMyOnlineTournamentsFromNewDialog(); });
  const onlineBody = page.locator('#cpNewOnlineTournamentBody');
  await onlineBody.evaluate(body => {
    window.__cpSmokeOnlineRows = Array.from(body.childNodes);
    body.replaceChildren();
    for (const name of ['Sofia test fixture', 'Karlovo test fixture']) {
      const row = body.insertRow();
      const cell = row.insertCell();
      const strong = document.createElement('b');
      strong.textContent = name;
      cell.append(strong);
      row.insertCell().textContent = '1';
      row.insertCell().textContent = '2026-12-10';
      row.insertCell().textContent = 'Fixture only';
    }
  });
  const tournamentSearch = page.locator('#cpPhoneOnlineSearch');
  await tournamentSearch.waitFor({state:'visible'});
  await tournamentSearch.fill('Karlovo');
  assert.equal(await onlineBody.locator('tr:visible').count(), 1);
  assert.match(await onlineBody.locator('tr:visible').textContent(), /Karlovo/);
  await tournamentSearch.fill('No match fixture');
  assert.equal(await onlineBody.locator('tr:visible').count(), 0);
  await tournamentSearch.fill('');
  assert.equal(await onlineBody.locator('tr:visible').count(), 2);
  await onlineBody.evaluate(body => {
    body.replaceChildren(...window.__cpSmokeOnlineRows);
    delete window.__cpSmokeOnlineRows;
  });
  await page.evaluate(() => closeNewTournamentDialog());
  await page.locator('#createScreen').waitFor({state:'hidden'});
  await page.setViewportSize({ width: 1440, height: 920 });


  const timeControl = page.locator('#timeControl');
  assert.equal(await timeControl.locator('option[value="60+30"]').textContent(), '60+30 (Fast Classical)');
  await timeControl.selectOption('60+30');
  assert.equal(await page.locator('#tournamentRatingType').inputValue(), 'Standard');
  await page.evaluate(() => {
    const tournament = getCurrentTournament();
    Object.assign(tournament.settings, {
      fideRated: 'Yes', startDate: '2026-11-19T08:00', endDate: '2026-11-19T22:00',
      rounds: '3', lastSwissRounds: '3'
    });
    tournament.schedule.rows = ['09:00', '13:00', '17:00'].map((time, index) => ({
      event: 'Round ' + (index + 1), dateTime: '2026-11-19T' + time
    }));
    refreshEverything();
  });

  await page.locator('#tabRegistration').click();
  const manualDisclosure = page.locator('.cp-reg-manual-collapse-btn');
  if (await manualDisclosure.count() && await manualDisclosure.getAttribute('aria-expanded') === 'false') {
    await manualDisclosure.click();
  }
  await page.locator('#manualName').waitFor({ state: 'visible' });
  for (const name of ['Alpha One', 'Beta Two', 'Gamma Three', 'Delta Four']) {
    await page.locator('#manualName').fill(name);
    await page.locator('#manualAddPlayerBtn').click();
    await page.waitForFunction(expected => getCurrentTournament().players.some(player => player.name === expected), name);
    await page.evaluate(() => cpFlushPersistence());
  }

  // Exercise Safari/Firefox's missing native picker in the actual workspace.
  // This is a Chromium capability simulation, not real WebKit certification.
  await page.evaluate(() => {
    window.cpSmokePickerDescriptor = Object.getOwnPropertyDescriptor(window, 'showSaveFilePicker');
    Object.defineProperty(window, 'showSaveFilePicker', { configurable: true, value: undefined });
  });
  try {
    await page.locator('#fileMenuRoot > .menu-button').click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#fileMenu button[onclick^="fileSaveAsTournament"]').click()
    ]);
    assert.equal(download.suggestedFilename(), 'Browser workflow test.json');
    const backup = JSON.parse(readFileSync(await download.path(), 'utf8'));
    assert.equal(backup.currentTournament, 'Browser workflow test');
    assert.equal(backup.data.currentTournament, 'Browser workflow test');
    assert.equal(backup.data.tournaments['Browser workflow test'].players.length, 4);
    assert.equal(backup.telegramGlobal?.token, undefined);
    await page.waitForFunction(() => !cpTournamentScopedOperationBusy);
    assert.equal(await page.evaluate(() => cpNativeTournamentFileHandle), null);
    await page.evaluate(() => cpFlushPersistence());
    console.log('Save As without File System Access API downloads compatible tournament JSON.');
  } finally {
    await page.evaluate(() => {
      if (window.cpSmokePickerDescriptor) Object.defineProperty(window, 'showSaveFilePicker', window.cpSmokePickerDescriptor);
      else delete window.showSaveFilePicker;
      delete window.cpSmokePickerDescriptor;
    });
  }

  await page.evaluate(async () => {
    const tournament = getCurrentTournament();
    Object.assign(tournament.settings, {
      fideRated: 'No', startDate: '2026-11-19T10:00', endDate: '2026-11-19T16:00',
      timeControl: '15+5', timeControlPreset: '15+5', rounds: '3', lastSwissRounds: '3'
    });
    tournament.regulations.rating = 'Unrated';
    refreshEverything();
    saveAll();
    void resortStartingList();
  });
  await page.locator('#appMessageOk').click();
  await page.locator('#tabPairings').click();
  // Resort is a normal secondary toolbar action. Keep its actual handler.
  const resortToolbar=page.locator('#pairingsResortStartingListBtn');
  const hubToolbar=page.locator('#pairingsHubPublishBtn');
  await resortToolbar.waitFor({state:'visible'});
  assert.equal(await resortToolbar.textContent(),'Resort Starting List');
  assert.equal(await resortToolbar.getAttribute('onclick'),'resortStartingList()');
  assert.equal(await resortToolbar.evaluate(el=>el.classList.contains('cp-ws-btn-secondary')),true);
  const secondaryStyle=el=>{
    const s=getComputedStyle(el);
    return [s.borderRadius,s.fontSize,s.fontWeight,s.lineHeight,s.minHeight,s.paddingLeft];
  };
  assert.deepEqual(await resortToolbar.evaluate(secondaryStyle),await hubToolbar.evaluate(secondaryStyle));
  assert.equal(await resortToolbar.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
  // Presentation only: simulate the existing Chess-Results renderer's DOM
  // output; never contact the publication API or modify tournament identity.
  const mergedStatus=page.locator('#roundControlLog > #cpRoundLogChessResults');
  await mergedStatus.waitFor({state:'attached'});
  assert.equal(await mergedStatus.count(),1);
  const roundLog=page.locator('#roundControlLog');
  const roundSection=roundLog.locator(':scope > .cp-ws-log-round-section');
  const participationSection=roundLog.locator(':scope > .cp-ws-log-participation');
  await roundSection.waitFor({state:'attached'});
  assert.match(await roundSection.textContent(),/Generate:/);
  assert.match(await participationSection.textContent(),/Not paired \/ BYE/);
  const expandLog=page.locator('#cpRoundLogExpand');
  assert.equal(await expandLog.getAttribute('aria-expanded'),'false');
  const compactHeight=await roundLog.evaluate(el=>el.clientHeight);
  await expandLog.click();
  assert.equal(await expandLog.getAttribute('aria-expanded'),'true');
  assert.ok(await roundLog.evaluate(el=>el.clientHeight)>compactHeight);
  await expandLog.click();
  assert.equal(await expandLog.getAttribute('aria-expanded'),'false');
  assert.equal(await roundLog.evaluate(el=>el.clientHeight),compactHeight);
  await page.evaluate(()=>{
    document.getElementById('crXmlInterfaceStatus').textContent='Published';
    document.getElementById('crXmlInterfaceStatus').className='crxml-status ready';
    document.getElementById('crXmlUploadStatus').textContent='Published / updated';
    document.getElementById('crXmlTournamentKey').textContent='123456';
    document.getElementById('crXmlLastUpload').textContent='11 Dec 2026';
    const line=document.createElement('span');
    line.className='crlog-line ok';
    line.textContent='Synthetic publish status';
    document.getElementById('crLiveLog').replaceChildren(line);
  });
  await page.waitForFunction(()=>document.querySelector('#cpRoundLogChessResults')?.textContent.includes('Synthetic publish status'));
  assert.match(await mergedStatus.textContent(),/TNR 123456/);
  assert.match(await mergedStatus.textContent(),/Published \/ updated/);
  await page.evaluate(()=>window.cpRefreshRoundControlLog());
  await page.waitForFunction(()=>document.querySelector('#roundControlLog > #cpRoundLogChessResults')?.textContent.includes('TNR 123456'));
  assert.equal(await mergedStatus.count(),1);
  assert.equal(await roundSection.count(),1);
  assert.equal(await participationSection.count(),1);
  assert.match(await roundSection.textContent(),/Generate:/);
  assert.match(await participationSection.textContent(),/Absent \/ Not Paired/);
  await page.evaluate(()=>{
    const status=document.getElementById('crXmlInterfaceStatus');
    status.textContent='Attention';
    status.className='crxml-status error';
  });
  await page.waitForFunction(()=>document.querySelector('#cpRoundLogChessResults .cp-log-bad')?.textContent.includes('Attention'));
  await page.evaluate(()=>refreshChessResultsXmlUi());
  await page.waitForFunction(()=>!document.querySelector('#cpRoundLogChessResults')?.textContent.includes('TNR 123456'));
  assert.equal(await page.evaluate(async () =>
    (await (await window.cpDesktopWebEngine('/tiebreak-checker/status')).json()).version), '1.12.66');
  await page.locator('#btnGenerateGacrux').click();
  await page.locator('#firstRoundColorModal button').filter({ hasText: 'White' }).click({ timeout: 10000 });
  await page.waitForFunction(() => getCurrentTournament().pairings.liveBoards['1']?.length === 2, undefined, { timeout: 35000 });
  await page.locator('#appMessageOk').click({ timeout: 10000 });

  await page.locator('#pairings aside.result-palette .result-main-action:not([disabled])').first().waitFor({ timeout: 10000 });
  await page.locator('#livePairingsBody tr[data-board-index]').first().click();
  await page.locator('#pairings aside.result-palette .result-main-action').nth(2).click();
  await page.locator('#livePairingsBody tr[data-board-index]').nth(1).click();
  await page.locator('#pairings aside.result-palette .result-main-action').nth(1).click();
  assert.equal(await page.evaluate(() => getCurrentTournament().pairings.liveBoards['1'][0].result), '0 - 1');
  assert.equal(await page.evaluate(() => getCurrentTournament().pairings.liveBoards['1'][1].result), '½ - ½');
  await page.locator('#appMessageOk').click({ timeout: 10000 });

  // Keyboard tab navigation check
  await page.locator('#tabMain').focus();
  await page.keyboard.press('ArrowRight');
  await page.locator('#registration.active').waitFor();

  // Responsive matrix across narrow phones, tablets and desktop on all 7 tabs
  const viewports = [
    { width: 360, height: 740 },
    { width: 390, height: 844 },
    { width: 430, height: 932 },
    { width: 768, height: 1024 },
    { width: 1024, height: 768 },
    { width: 1280, height: 800 },
    { width: 1440, height: 920 }
  ];
  const allTabs = [
    ['tabMain', 'main'],
    ['tabRegistration', 'registration'],
    ['tabPairings', 'pairings'],
    ['tabStandings', 'standings'],
    ['tabSchedule', 'schedule'],
    ['tabChessResults', 'chessresults'],
    ['tabExport', 'exportPage']
  ];
  for (const vp of viewports) {
    await page.setViewportSize(vp);
    for (const [tabId, pageId] of allTabs) {
      await page.locator(`#${tabId}`).click();
      await page.waitForTimeout(40);
      const overflow = await page.evaluate((pid) => {
        const docOverflowX = document.documentElement.scrollWidth - document.documentElement.clientWidth;
        const pg = document.getElementById(pid);
        return { docOverflowX, pageOverflowX: pg.scrollWidth - pg.clientWidth };
      }, pageId);
      assert.ok(overflow.docOverflowX <= 2, `${vp.width}px ${pageId} docOverflowX=${overflow.docOverflowX}`);
      assert.ok(overflow.pageOverflowX <= 4, `${vp.width}px ${pageId} pageOverflowX=${overflow.pageOverflowX}`);
      const phone = vp.width <= 768;
      if (pageId === 'standings') {
        const toggle = page.locator('#cpStandingsExpandBtn');
        const table = page.locator('#cpStandingsTableFrame');
        const search = page.locator('#standingsPlayerSearch');
        const prizes = page.locator('#specialPrizeAgeChoices').locator('xpath=ancestor::div[contains(@class,"groupbox")][1]');
        const normalHeight = await table.evaluate(el => el.getBoundingClientRect().height);
        const initialRows = await table.locator('tbody').innerText();
        const initialSearch = await search.inputValue();
        const prizeVisibility = await prizes.isVisible();
        await toggle.click();
        assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
        assert.equal(await toggle.innerText(), 'Restore view');
        assert.equal(await prizes.isVisible(), false);
        assert.equal(await table.locator('tbody').innerText(), initialRows);
        assert.equal(await search.inputValue(), initialSearch);
        assert.equal(await page.locator('#standings > .cp-ws-command-strip .cp-ws-export-segmented').isVisible(), true);
        const expandedHeight = await table.evaluate(el => el.getBoundingClientRect().height);
        assert.ok(expandedHeight >= normalHeight + 32, `Expanded standings did not grow at ${vp.width}px: ${normalHeight} -> ${expandedHeight}`);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth <= 2));
        if (phone) assert.ok(await toggle.evaluate(el => el.getBoundingClientRect().height >= 44));
        await toggle.click();
        assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
        assert.equal(await prizes.isVisible(), prizeVisibility);
        assert.equal(await table.locator('tbody').innerText(), initialRows);
        const restoredHeight = await table.evaluate(el => el.getBoundingClientRect().height);
        assert.ok(Math.abs(restoredHeight - normalHeight) <= 2, `Standings restore height differs at ${vp.width}px: ${normalHeight} -> ${restoredHeight}`);
      }
      const polish = await page.evaluate(() => getComputedStyle(document.getElementById('appWindow')).getPropertyValue('--cp-mobile-ui-polish').trim());
      assert.equal(polish, phone ? '1' : '', `${vp.width}px mobile styling must not leak into desktop`);
      if (phone) {
        const tabHeight = await page.locator(`#${tabId}`).evaluate(el => el.getBoundingClientRect().height);
        assert.ok(tabHeight >= 44, `${vp.width}px ${tabId} touch target is too small: ${tabHeight}`);
        const navigation = await page.evaluate(() => {
          const tabBar = document.querySelector('#appWindow > .tabs');
          const rect = tabBar.getBoundingClientRect();
          const tabs = Array.from(tabBar.querySelectorAll('[data-cp-phone-tab]'));
          return { count: tabs.length, visible: tabs.every(tab => {
            const b = tab.getBoundingClientRect();
            return b.width > 0 && b.height >= 44 && b.left >= rect.left - 1 && b.right <= rect.right + 1 &&
              b.top >= rect.top - 1 && b.bottom <= rect.bottom + 1;
          }), bottom: rect.bottom, contentBottom: document.querySelector('#appWindow > .content').getBoundingClientRect().bottom };
        });
        assert.equal(navigation.count, 7);
        assert.ok(navigation.visible && navigation.bottom >= navigation.contentBottom, 'Phone destinations must all be visible below content: ' + JSON.stringify(navigation));
        // Check actual rendered labels, not just the outer tab hitboxes.
        // The desktop theme's active ::after underline previously clipped the phone label.
        const tabLabels = await page.locator('#appWindow > .tabs > .tab[data-cp-phone-tab]').evaluateAll(tabs => tabs.map(tab => {
          const label = tab.querySelector('.cp-tab-phone-label');
          const original = tab.querySelector('.cp-tab-desktop-label');
          const box = tab.getBoundingClientRect();
          const rect = label?.getBoundingClientRect();
          const range = document.createRange();
          if (label) range.selectNodeContents(label);
          const text = label ? range.getBoundingClientRect() : null;
          return {
            id: tab.id, active: tab.classList.contains('active'),
            label: label?.textContent,
            expected: tab.dataset.cpPhoneTab,
            contained: Boolean(rect && text && text.width > 0 && text.height > 0 &&
              text.left >= box.left + 1 && text.right <= box.right - 1 &&
              text.top >= box.top + 1 && text.bottom <= box.bottom - 1),
            centered: Boolean(text && Math.abs((text.top + text.bottom) / 2 - (box.top + box.bottom) / 2) <= 3),
            oldHidden: original && getComputedStyle(original).display === 'none',
            underlineDisabled: getComputedStyle(tab, '::after').display === 'none',
            color: label && getComputedStyle(label).color,
            background: getComputedStyle(tab).backgroundColor
          };
        }));
        assert.equal(tabLabels.filter(item => item.active).length, 1);
        assert.ok(tabLabels.every(item => item.label === item.expected && item.contained && item.centered && item.oldHidden && item.underlineDisabled),
          'Phone navigation label clipping at ' + vp.width + 'px: ' + JSON.stringify(tabLabels));
        const activeLabel = tabLabels.find(item => item.active);
        assert.equal(activeLabel.id, tabId);
        assert.equal(activeLabel.color, 'rgb(255, 255, 255)');
        assert.equal(activeLabel.background, 'rgb(15, 61, 145)');

        if (pageId === 'pairings') {
          const heights = await page.locator('#pairings aside.result-palette .result-main-action').evaluateAll(nodes =>
            nodes.filter(el => el.getClientRects().length).map(el => el.getBoundingClientRect().height));
          assert.ok(heights.length >= 3 && heights.every(h => h >= 52), 'Primary mobile score targets must be at least 52px');
          const view = page.locator('#cpPhonePairingView');
          const rows = page.locator('#livePairingsBody tr[data-board-index]:visible');
          assert.ok(await view.isVisible(), 'Phone pairing view switch must be available');
          assert.ok(await rows.count() > 0, 'Mobile pairing fixture needs at least one visible board');
          const row = rows.first();
          const before = await row.textContent();
          const card = await row.evaluate(el => {
            const rect = el.getBoundingClientRect();
            const white = el.querySelector('.white-player-cell').getBoundingClientRect();
            const black = el.querySelector('.black-player-cell').getBoundingClientRect();
            const result = el.querySelector('.result-display').getBoundingClientRect();
            const table = el.closest('table');
            const wrap = table.closest('.live-pairing-table-wrap');
            return { display: getComputedStyle(el).display,
              inside: [white,black,result].every(r => r.left >= rect.left - 1 && r.right <= rect.right + 1),
              resultHeight: result.height, overflow: wrap.scrollWidth - wrap.clientWidth };
          });
          assert.equal(card.display, 'grid', 'Phone should start in card view');
          assert.ok(card.inside && card.resultHeight >= 44 && card.overflow <= 2, `Phone board content clipped at ${vp.width}px: ${JSON.stringify(card)}`);
          await view.click();
          assert.equal(await view.getAttribute('aria-pressed'), 'true');
          assert.notEqual(await row.evaluate(el => getComputedStyle(el).display), 'grid');
          assert.equal(await row.textContent(), before, 'Switching views must preserve the board data');
          await view.click();
          assert.equal(await view.getAttribute('aria-pressed'), 'false');
          assert.equal(await row.evaluate(el => getComputedStyle(el).display), 'grid');
          assert.equal(await row.textContent(), before);
          const nav = page.locator('#cpPhoneBoardNavigation');
          assert.ok(await nav.isVisible(), 'Board navigation must remain available when extras are collapsed');
          assert.ok(await page.locator('#pairingsFilterMissing').isVisible(), 'Missing filter must remain accessible');
          const steps = nav.locator('button');
          assert.ok((await steps.evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().height))).every(h => h >= 44));
          if (await rows.count() > 1) {
            await row.click();
            assert.ok(await steps.first().isDisabled(), 'Previous must stop at first visible board');
            await steps.last().click();
            assert.ok(await rows.nth(1).evaluate(el => el.classList.contains('live-selected')), 'Next must select second visible board');
            await steps.first().click();
            assert.ok(await row.evaluate(el => el.classList.contains('live-selected')), 'Previous must restore first visible board');
            assert.equal(await row.textContent(), before, 'Navigation must not change result or player data');
            const position = page.locator('#cpPhoneBoardPosition');
            assert.equal(await position.textContent(), '1 / ' + await rows.count());
            await steps.last().click();
            assert.equal(await position.textContent(), '2 / ' + await rows.count());
            await steps.first().click();
            const search = page.locator('#pairingsPlayerSearch');
            await search.fill('Alpha One');
            await page.waitForFunction(() => document.getElementById('cpPhoneBoardPosition')?.textContent === '1 / 1');
            assert.equal(await rows.count(), 1);
            assert.ok(await steps.first().isDisabled() && await steps.last().isDisabled(), 'One filtered board must disable both steps');
            await search.fill('ZZZ-nonexistent-mobile-fixture');
            await page.waitForFunction(() => document.getElementById('cpPhoneBoardPosition')?.textContent === '0 / 0');
            assert.equal(await rows.count(), 0);
            assert.ok(await steps.first().isDisabled() && await steps.last().isDisabled(), 'Empty search must disable navigation');
            await search.fill('');
            await page.waitForFunction(() => document.querySelectorAll('#livePairingsBody tr[data-board-index]:not([hidden]):not(.cp-search-hidden)').length === 2);
            assert.equal(await rows.count(), 2);
            if (vp.width === 390) {
              const manager = page.locator('#nextRoundManager');
              const disclosure = page.locator('#toggleNextRoundPlayersBtn');
              const wasCollapsed = await manager.evaluate(el => el.classList.contains('cp-ws-nr-collapsed'));
              if (wasCollapsed) await disclosure.click();
              const toggle = page.locator('#cpPhoneNextRoundView');
              await toggle.waitFor({state:'visible'});
              const statusRows = page.locator('#nextRoundPlayersBody tr.cp-phone-data-row:visible');
              assert.ok(await statusRows.count() > 0);
              const statusRow = statusRows.first();
              const values = await statusRow.locator('input,select').evaluateAll(fields => fields.map(field => field.value));
              assert.equal(await statusRow.evaluate(el => getComputedStyle(el).display), 'grid');
              await toggle.click();
              assert.notEqual(await statusRow.evaluate(el => getComputedStyle(el).display), 'grid');
              await toggle.click();
              assert.deepEqual(await statusRow.locator('input,select').evaluateAll(fields => fields.map(field => field.value)), values);
              const nextSearch = page.locator('#nextRoundSearch');
              await nextSearch.fill('ZZZ-nonexistent-status-fixture');
              assert.equal(await statusRows.count(), 0, 'Phone status cards must respect existing search filters');
              await nextSearch.fill('');
              assert.ok(await statusRows.count() > 0);
              if (wasCollapsed) await disclosure.click();
            }

          }


        }
        if (pageId === 'registration') {
          const heights = await page.locator('#registration .cp-reg-mobile-pane-btn').evaluateAll(nodes =>
            nodes.filter(el => el.getClientRects().length).map(el => el.getBoundingClientRect().height));
          assert.ok(heights.length >= 2 && heights.every(h => h >= 44), 'Mobile player pane controls must be at least 44px');
          const layout = await page.evaluate(() => {
            const ids = ['#btnAutoUpdateFide', '#btnUpdateRegisteredFromFide', '#btnToggleRatingTools', '.cp-reg-import-players'];
            return ids.map(sel => {
              const el = document.querySelector('#registration ' + sel);
              if (!el || !el.getClientRects().length) return null;
              const rect = el.getBoundingClientRect();
              const range = document.createRange();
              range.selectNodeContents(el);
              const text = [...range.getClientRects()].filter(r => r.width && r.height);
              return {
                id: el.id || el.className,
                x: rect.x, y: rect.y, width: rect.width, height: rect.height,
                contained: text.length > 0 && text.every(r =>
                  r.left >= rect.left - 1 && r.right <= rect.right + 1 &&
                  r.top >= rect.top - 1 && r.bottom <= rect.bottom + 1)
              };
            });
          });
          assert.ok(layout.every(b => b && b.height >= 44 && b.contained), `${vp.width}px registration controls clip text or have small touch targets: ${JSON.stringify(layout)}`);
          const [download, review, library, importButton] = layout;
          assert.ok(Math.abs(download.y - review.y) <= 1 && Math.abs(download.height - review.height) <= 1 && Math.abs(download.width - review.width) <= 1,
            `${vp.width}px FIDE action buttons are not aligned`);
          assert.ok(Math.abs(library.x - importButton.x) <= 1 && Math.abs(library.width - importButton.width) <= 1,
            `${vp.width}px registration full-width controls do not share gutters`);

        }
      }
      // Cross-page mobile cards use the original rows and input nodes.
      const phoneTables = {
        registration: ['registeredBody', 'cpPhonePlayersView'],
        standings: ['finalStandingsBody', 'cpPhoneStandingsView'],
        schedule: ['scheduleBody', 'cpPhoneScheduleView']
      };
      if (phoneTables[pageId]) {
        const [bodyId, toggleId] = phoneTables[pageId];
        const toggle = page.locator('#' + toggleId);
        if (phone && pageId === 'registration') {
          await page.locator('[data-reg-pane="starting"]').click();
        }
        if (phone) {
          assert.ok(await toggle.isVisible(), pageId + ' card/table switch must be visible');
          assert.ok(await toggle.evaluate(el => el.getBoundingClientRect().height >= 44));
          const rows = page.locator('#' + bodyId + ' tr.cp-phone-data-row:visible');
          assert.ok(await rows.count() > 0, pageId + ' requires card fixture rows');
          const row = rows.first();
          const before = await row.evaluate(el => ({
            text: el.textContent, fields: Array.from(el.querySelectorAll('input,select,textarea')).map(field => field.value)
          }));
          const geometry = await row.evaluate(el => {
            const rect = el.getBoundingClientRect();
            const frame = el.closest('.table-frame');
            return { display: getComputedStyle(el).display,
              contained: Array.from(el.cells).every(cell => {
                const r = cell.getBoundingClientRect();
                return r.left >= rect.left - 1 && r.right <= rect.right + 1;
              }),
              overflow: frame.scrollWidth - frame.clientWidth };
          });
          assert.equal(geometry.display, 'grid', pageId + ' must start in card view');
          if (pageId !== 'schedule') {
            const action = row.locator('.cp-phone-row-action');
            assert.ok(await action.isVisible(), pageId + ' needs explicit touch action');
            assert.ok(await action.evaluate(el => el.getBoundingClientRect().height >= 44));
            const actionFitsCell = await action.evaluate(el => {
              const actionRect = el.getBoundingClientRect();
              const cellRect = el.closest('td').getBoundingClientRect();
              return actionRect.top >= cellRect.top - 1 && actionRect.bottom <= cellRect.bottom + 1 &&
                actionRect.left >= cellRect.left - 1 && actionRect.right <= cellRect.right + 1;
            });
            assert.ok(actionFitsCell, pageId + ' action must fit entirely inside its card cell at ' + vp.width + 'px');

            if (vp.width === 390) {
              await action.click();
              const modal = page.locator(pageId === 'registration' ? '#editPlayerModal' : '#standingsPlayerHistoryModal');
              await modal.waitFor({state:'visible'});
              await page.evaluate(pid => pid === 'registration' ? closeEditPlayerModal() : closeStandingsPlayerHistory(), pageId);
              await modal.waitFor({state:'hidden'});
            }
          }
          assert.ok(geometry.contained && geometry.overflow <= 2, pageId + ' phone card horizontal overflow: ' + JSON.stringify(geometry));
          await toggle.click();
          assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
          assert.notEqual(await row.evaluate(el => getComputedStyle(el).display), 'grid');
          await toggle.click();
          assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
          assert.deepEqual(await row.evaluate(el => ({
            text: el.textContent, fields: Array.from(el.querySelectorAll('input,select,textarea')).map(field => field.value)
          })), before, pageId + ' view switches must not modify data');
        } else {
          assert.equal(await toggle.isVisible(), false, pageId + ' card toggle must not leak into desktop');
        }
      }
      if (pageId === 'registration') await snap(page, `registration-visual-${vp.width}`);
    }
  }

  await page.setViewportSize({ width: 1440, height: 920 });
  await page.locator('#tabMain').click();
  const webAutoSave = page.getByRole('switch', { name: 'AutoSave & Sync' });
  assert.equal(await webAutoSave.isChecked(), true);
  await page.locator('.autosave-switch').click();
  await page.waitForFunction(() => !document.querySelector('#autosaveToggle').checked);
  const browserCity = () => page.evaluate(() => {
    const stored = JSON.parse(window.cpWebStorage.getItem('ChessPublisherProfessionalData'));
    return stored.tournaments[stored.currentTournament].settings.city;
  });
  const cloudRow = () => [...rows.values()][0];
  const cloudCity = () => cloudRow()?.snapshot?.data?.tournaments?.['Browser workflow test']?.settings?.city;
  const previouslySavedCity = await browserCity();
  const previousRevision = cloudRow().tournament.revision;
  await page.locator('#city').fill('Paused Web edit');
  await page.locator('#city').press('Tab');
  await page.waitForFunction(() => getCurrentTournament().settings.city === 'Paused Web edit');
  await page.waitForTimeout(1500);
  assert.equal(await browserCity(), previouslySavedCity);
  assert.equal(cloudRow().tournament.revision, previousRevision);
  await page.locator('#manualSaveButton').click();
  await page.waitForFunction(() => {
    const stored = JSON.parse(window.cpWebStorage.getItem('ChessPublisherProfessionalData'));
    return stored.tournaments[stored.currentTournament].settings.city === 'Paused Web edit';
  });
  assert.equal(cloudRow().tournament.revision, previousRevision);
  await page.locator('#city').fill('Resumed automatic edit');
  await page.locator('#city').press('Tab');
  assert.equal(await browserCity(), 'Paused Web edit');
  assert.equal(await page.locator('#cpWebHeaderSyncBtn').count(), 0, 'Main Web must not expose a manual SYNC button.');
  assert.equal(await page.getByRole('button', { name: 'Sync now', exact: true }).count(), 0);
  await page.locator('.autosave-switch').click();
  assert.equal(await webAutoSave.isChecked(), true);
  await page.waitForFunction(() => {
    const stored = JSON.parse(window.cpWebStorage.getItem('ChessPublisherProfessionalData'));
    return stored.tournaments[stored.currentTournament].settings.city === 'Resumed automatic edit';
  });
  for (let i = 0; i < 100 && cloudCity() !== 'Resumed automatic edit'; i++) await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(cloudCity(), 'Resumed automatic edit', 'Resuming automatic saving must publish the latest local edit.');

  await page.locator('#tabPairings').click();
  await page.locator('#cpWebCloudSaveStatus').filter({ hasText: 'Saved to private Cloud' }).waitFor({ timeout: 10000 });
  assert.equal(await page.locator('#pairingsChessResultsPublishBtn').count(), 0);
  await page.locator('.desktop-status-controls #cpWebHeaderChessResultsBtn').waitFor({ state: 'visible', timeout: 10000 });

  // Concurrent autosave and automatic Cloud observation
  failNextUpload = true;
  await page.evaluate(() => {
    getCurrentTournament().pairings.liveBoards['1'][0].result = '1 - 0';
    saveData();
  });
  await waitForCloudSave();
  assert.equal(failedUploads, 1);

  putDelayMs = 400;
  await page.evaluate(() => {
    getCurrentTournament().pairings.liveBoards['1'][0].result = '½ - ½';
    saveData();
  });
  for (let i = 0; i < 100 && savedResult() !== '½ - ½'; i++) await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(savedResult(), '½ - ½', 'Automatic upload must complete without a manual button.');
  await page.locator('#cpWebCloudSaveStatus').filter({ hasText: 'Saved to private Cloud' }).waitFor({ timeout: 10000 });
  putDelayMs = 0;
  assert.equal(conflictResponses, 0);

  // Simulate the canonical Cloud revision created by a guest result submission.
  // The actual guest transport is independently covered in companion-web-entry-smoke.
  const inboundRow = cloudRow();
  const inboundRevision = inboundRow.tournament.revision + 1;
  inboundRow.snapshot = structuredClone(inboundRow.snapshot);
  inboundRow.snapshot.data.tournaments['Browser workflow test'].pairings.liveBoards['1'][0].result = '0 - 1';
  inboundRow.tournament = { ...inboundRow.tournament, revision: inboundRevision, updatedAt: new Date().toISOString() };
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.bringToFront();
  try {
    await page.waitForFunction(() => getCurrentTournament().pairings.liveBoards['1'][0].result === '0 - 1', null, { timeout: 20000 });
  } catch (error) {
    console.error('Automatic receive diagnostics', await page.evaluate(async () => ({
      visibility: document.visibilityState,
      focused: document.activeElement?.outerHTML?.slice(0, 160),
      online: navigator.onLine,
      enabled: window.cpWebAutoSaveSyncEnabled(),
      busy: window.__cpOnlineCloudBusy,
      status: window.cpCloudGetStatus?.(),
      badge: document.getElementById('cpWebCloudSaveStatus')?.textContent,
      base: getCurrentTournament()?.cloud?.baseRevision,
      remote: getCurrentTournament()?.cloud?.remoteRevision,
      localFingerprint: await window.ChessPublisherCloudSyncInternals.tournamentContentHash(data.currentTournament, getCurrentTournament()),
      baseFingerprint: window.ChessPublisherCloudSyncInternals.storedBaseFingerprint(getCurrentTournament().cloud),
      probe: await window.cpWebProbeRemoteRevision?.().catch(e => ({ error: e.message }))
    })));
    console.error('Remote revision', inboundRow.tournament.revision, 'Recent browser messages', inboundDiagnostics.slice(-25), 'Page errors', errors);
    throw error;
  }
  await page.waitForFunction(() => {
    const stored = JSON.parse(window.cpWebStorage.getItem('ChessPublisherProfessionalData'));
    return stored.tournaments[stored.currentTournament].pairings.liveBoards['1'][0].result === '0 - 1';
  });
  assert.equal(savedResult(), '0 - 1', 'Incoming guest score must not be overwritten by stale local data.');
  assert.equal(inboundRow.tournament.revision, inboundRevision, 'Receiving an already authoritative score must not create another Cloud revision.');

  // Chief arbiter and guest change independent boards on the same base.
  // Simulate guest revision before the chief's local autosave can upload.
  (inboundRow.history ||= new Map()).set(inboundRevision, structuredClone(inboundRow.snapshot));
  inboundRow.snapshot = structuredClone(inboundRow.snapshot);
  inboundRow.snapshot.data.tournaments['Browser workflow test'].pairings.liveBoards['1'][0].result = '1 - 0';
  inboundRow.tournament = { ...inboundRow.tournament, revision: inboundRevision + 1, updatedAt: new Date().toISOString() };
  inboundRow.history.set(inboundRevision + 1, structuredClone(inboundRow.snapshot));
  await page.evaluate(() => {
    getCurrentTournament().pairings.liveBoards['1'][1].result = '0 - 1';
    saveData();
  });
  await page.waitForFunction(() => {
    const boards = getCurrentTournament().pairings.liveBoards['1'];
    return boards[0].result === '1 - 0' && boards[1].result === '0 - 1';
  }, null, { timeout: 25000 });
  for (let i = 0; i < 100 && (savedResult() !== '1 - 0' ||
    inboundRow.snapshot.data.tournaments['Browser workflow test'].pairings.liveBoards['1'][1].result !== '0 - 1'); i++) {
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.equal(savedResult(), '1 - 0');
  assert.equal(inboundRow.snapshot.data.tournaments['Browser workflow test'].pairings.liveBoards['1'][1].result, '0 - 1');
  assert.equal(await page.locator('#cloudConflictResolverDialog').count(), 0, 'Independent scores must merge without a conflict screen.');

  // A real same-board collision must never silently overwrite either score
  // or automatically open the interrupting Desktop conflict dialog.
  const cloudBadge = page.locator('#cpWebCloudSaveStatus');
  await cloudBadge.filter({ hasText: 'Saved to private Cloud' }).waitFor({ state: 'attached', timeout: 15000 });
  const collisionBase = inboundRow.tournament.revision;
  inboundRow.history.set(collisionBase, structuredClone(inboundRow.snapshot));
  inboundRow.snapshot = structuredClone(inboundRow.snapshot);
  inboundRow.snapshot.data.tournaments['Browser workflow test'].pairings.liveBoards['1'][0].result = '½ - ½';
  inboundRow.tournament = { ...inboundRow.tournament, revision: collisionBase + 1, updatedAt: new Date().toISOString() };
  inboundRow.history.set(collisionBase + 1, structuredClone(inboundRow.snapshot));
  await page.evaluate(() => {
    getCurrentTournament().pairings.liveBoards['1'][0].result = '0 - 1';
    saveData();
  });
  await page.waitForFunction(revision => window.cpCloudGetStatus()?.state === 'CONFLICT' && window.cpCloudGetStatus()?.remoteRevision === revision, collisionBase + 1, { timeout: 25000 });
  assert.equal(await page.evaluate(() => getCurrentTournament().pairings.liveBoards['1'][0].result), '0 - 1');
  assert.equal(savedResult(), '½ - ½');
  assert.equal(inboundRow.tournament.revision, collisionBase + 1);
  assert.equal(await page.locator('#cloudConflictResolverDialog').count(), 0, 'Real collisions should be reported without a background modal.');
  // A local arbiter correction to the same score must permit convergence.
  await page.evaluate(() => {
    getCurrentTournament().pairings.liveBoards['1'][0].result = '½ - ½';
    saveData();
  });
  await page.waitForFunction(revision => getCurrentTournament().cloud.baseRevision >= revision, collisionBase + 1, { timeout: 25000 });
  assert.equal(savedResult(), '½ - ½');
  assert.equal(await page.locator('#cloudConflictResolverDialog').count(), 0);
  const hiddenCloudBadge = page.locator('#cpWebCloudSaveStatus[hidden]');
  await hiddenCloudBadge.waitFor({ state: 'attached' });
  assert.equal(await cloudBadge.isVisible(), false, 'A converged conflict should leave no banner.');

  // A new collision brings the banner back. Only the arbiter's confirmed
  // choice may change the score, and the banner hides after Cloud accepts it.
  // Use outbound autosave for this conflict so inbound polling does not race
  // the dialog's deliberately interrupted local checkpoint.
  await page.evaluate(() => {
    window.cpSmokeProbeRemoteRevision = window.cpWebProbeRemoteRevision;
    window.cpWebProbeRemoteRevision = undefined;
  });
  const reviewRevision = inboundRow.tournament.revision + 1;
  inboundRow.snapshot = structuredClone(inboundRow.snapshot);
  inboundRow.snapshot.data.tournaments['Browser workflow test'].pairings.liveBoards['1'][0].result = '1 - 0';
  inboundRow.tournament = { ...inboundRow.tournament, revision: reviewRevision, updatedAt: new Date().toISOString() };
  inboundRow.history.set(reviewRevision, structuredClone(inboundRow.snapshot));
  await page.evaluate(() => {
    getCurrentTournament().pairings.liveBoards['1'][0].result = '0 - 1';
    saveData();
  });
  const conflictBadge = page.locator('#cpWebCloudSaveStatus[data-cp-cloud-state="conflict"]');
  const resolver = page.locator('#cloudConflictResolverDialog');
  await conflictBadge.click({ timeout: 25000 });
  await resolver.getByRole('button', { name: 'Cancel' }).click();
  await resolver.waitFor({ state: 'detached' });
  assert.equal(await conflictBadge.isVisible(), true);
  assert.equal(await page.evaluate(() => getCurrentTournament().pairings.liveBoards['1'][0].result), '0 - 1');
  assert.equal(savedResult(), '1 - 0');
  assert.equal(inboundRow.tournament.revision, reviewRevision);

  await conflictBadge.click();
  const confirmResolution = resolver.getByRole('button', { name: 'Save merged version locally' });
  assert.equal(await confirmResolution.isDisabled(), true);
  const scoreChoice = resolver.locator('.cloud-field-conflict').filter({ hasText: /liveBoards/ });
  await scoreChoice.getByRole('button', { name: 'Keep Cloud' }).click();
  // Model an editor completing its save after the review captured its local copy.
  const reviewCity = 'Saved while reviewing a Cloud conflict';
  await page.evaluate(async city => {
    setVal('city', city);
    saveAll();
    await fileSaveTournament(true);
  }, reviewCity);
  const staleReview = Promise.race([
    page.waitForEvent('dialog').then(async dialog => {
      const message = dialog.message();
      await dialog.accept();
      return message;
    }),
    resolver.waitFor({ state: 'detached' }).then(() => '')
  ]);
  await confirmResolution.click();
  const staleReviewMessage = await staleReview;
  assert.equal(await page.evaluate(() => getCurrentTournament().settings.city), reviewCity, 'Conflict review must preserve an edit saved after the dialog opened.');
  assert.match(staleReviewMessage, /changed while you were reviewing/);
  await resolver.getByRole('button', { name: 'Cancel' }).click();
  // Drain the fixture edit before taking the next review snapshot. Its outbound
  // save may replace the stale conflict while the dialog is being reopened.
  await page.evaluate(async () => {
    await cpFlushPersistence();
    await window.cpWebFlushAutosave();
    await window.cpWebWaitAutosaveIdle();
  });
  assert.equal(savedResult(), "1 - 0");
  assert.equal(inboundRow.tournament.revision, reviewRevision);
  await conflictBadge.click();
  await scoreChoice.getByRole('button', { name: 'Keep Cloud' }).click();
  const resolutionBase = await page.evaluate(() => getCurrentTournament().cloud.baseRevision);
  await page.evaluate(() => {
    window.cpSmokeFileSave = window.fileSaveTournament;
    window.fileSaveTournament = async () => false;
  });
  const failedCheckpoint = page.waitForEvent('dialog').then(async dialog => {
    const message = dialog.message();
    await dialog.accept();
    return message;
  });
  await confirmResolution.click();
  assert.match(await failedCheckpoint, /could not be saved locally/);
  await page.waitForFunction(() => !document.querySelector('#cloudConflictResolverDialog [data-action="save"]').disabled);
  await page.evaluate(() => {
    window.fileSaveTournament = window.cpSmokeFileSave;
    delete window.cpSmokeFileSave;
  });
  assert.equal(await conflictBadge.isVisible(), true);
  assert.deepEqual(await page.evaluate(() => {
    const tournament = getCurrentTournament();
    return [tournament.pairings.liveBoards['1'][0].result, tournament.cloud.baseRevision];
  }), ['0 - 1', resolutionBase]);

  await scoreChoice.getByRole('button', { name: 'Keep Desktop' }).click();
  failNextUpload = true;
  await confirmResolution.click();
  await resolver.waitFor({ state: 'detached' });
  await cloudBadge.filter({ hasText: 'Saved locally · Cloud save pending' }).waitFor();
  assert.equal(savedResult(), '1 - 0', 'The failed upload leaves the Cloud score intact.');
  await hiddenCloudBadge.waitFor({ state: 'attached', timeout: 20000 });
  assert.equal(await cloudBadge.isVisible(), false);
  assert.equal(await page.evaluate(() => getCurrentTournament().pairings.liveBoards['1'][0].result), '0 - 1');
  assert.equal(savedResult(), '0 - 1');
  assert.equal(inboundRow.tournament.revision, reviewRevision + 1);
  await page.evaluate(() => {
    window.cpWebProbeRemoteRevision = window.cpSmokeProbeRemoteRevision;
    delete window.cpSmokeProbeRemoteRevision;
  });

  // Public Hub and Chess-Results now share the publishing tab.
  await page.locator('#tabChessResults').click();
  assert.equal(await page.locator('#chessresults #cpWsPublicHubCard').count(),1);
  assert.equal(await page.locator('#exportPage #cpWsPublicHubCard').count(),0);
  assert.ok(await page.locator('#crXmlPublishButton').isVisible());
  await page.locator('#cpWsHubPublishBtn').click();
  await page.locator('#cpWsHubStatusPill').filter({ hasText: /Published/ }).waitFor({ timeout: 10000 });
  assert.equal(await page.locator('#cpWsHubPublishBtn').textContent(), 'Update Hub');
  assert.ok(await page.locator('#cpWsHubOpenBtn').isEnabled());
  await page.locator('#cpWsPublicHubCard summary').click();
  await page.locator('#cpWsPublicHubCard tbody').getByText('Browser workflow test', {exact:true}).waitFor();
  await page.locator('#cpWsPublicHubCard summary').click();


  await page.locator('#cpArbiterCompanionBtn').click();
  await page.locator('#cpArbiterAccessModal').waitFor({ state: 'visible' });
  await page.locator('#cpArbiterAccessModal .cp-modal-close').click();
  await page.locator('#cpDesktopWebUserBtn').click();
  await page.locator('#cpUserMenuArbiterAccessBtn').click();
  await page.locator('#cpArbiterAccessModal').waitFor({ state: 'visible' });
  await page.locator('#cpArbiterAccessModal button').filter({ hasText: 'Create Guest Link & QR' }).click();
  await page.locator('#cpArbiterQrWrap svg').waitFor({ state: 'visible' });
  assert.match(await page.locator('#cpArbiterGuestUrlInput').inputValue(), /\?arbiter=arb_/);
  await page.locator('#cpArbiterAccessModal button').filter({ hasText: 'Revoke Access' }).click();
  await page.locator('#cpArbiterAccessModal .cp-modal-close').click();

  // Sign out
  await page.locator('#cpDesktopWebUserBtn').click();
  await page.locator('#cpDesktopWebSignOut').click();
  await page.getByRole('heading', { name: 'Chess-Publisher Web' }).waitFor();
  assert.deepEqual(await page.evaluate(() => Object.keys(sessionStorage).filter(key => key.startsWith('cp.desktop-web.'))), []);
  assert.deepEqual(errors, []);

  // Second Google account isolation
  const secondCtx = await browser.newContext();
  const secondPage = await secondCtx.newPage();
  activeAuthUser = userB;
  await installCloudFixture(secondPage, userB);
  await seedGoogleCookieSession(secondPage, userB);
  await secondPage.goto(new URL('workspace.html', url).href);
  await secondPage.locator('#firstTournamentName').waitFor();
  await secondPage.locator('#firstTournamentName').fill('Org B Event');
  await secondPage.locator('#cpNewTournamentCreateBtn').click();
  await secondPage.locator('#main.active').waitFor();
  assert.equal(await secondPage.evaluate(() => Object.keys(data?.tournaments || {}).includes('Browser workflow test')), false);

  // A registration can finish while a Cloud pull is checking its fingerprints.
  // Hold that exact point so the race is independent of browser timing.
  const secondId = await secondPage.evaluate(async () => {
    window.cpWebProbeRemoteRevision = undefined;
    normalizeData();
    refreshEverything();
    await fileSaveTournament(true);
    await window.cpWebFlushAutosave();
    return getCurrentTournament().cloud.cloudTournamentId;
  });
  const secondRow = rows.get(secondId);
  const registrationBase = secondRow.tournament.revision;
  const remoteCity = 'Cloud roster race fixture';
  secondRow.snapshot = structuredClone(secondRow.snapshot);
  secondRow.snapshot.data.tournaments['Org B Event'].settings.city = remoteCity;
  secondRow.tournament = { ...secondRow.tournament, revision: registrationBase + 1, updatedAt: new Date().toISOString() };
  secondRow.history.set(registrationBase + 1, structuredClone(secondRow.snapshot));

  await secondPage.locator('#tabRegistration').click();
  const secondManual = secondPage.locator('.cp-reg-manual-collapse-btn');
  if (await secondManual.getAttribute('aria-expanded') === 'false') await secondManual.click();
  await secondPage.evaluate(city => {
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    crypto.subtle.digest = async (algorithm, bytes) => {
      if (new TextDecoder().decode(bytes).includes(city)) {
        crypto.subtle.digest = digest;
        await new Promise(resolve => { window.releaseRosterPull = resolve; });
      }
      return digest(algorithm, bytes);
    };
    window.rosterPull = window.cpWebRunCloudExclusive(() => window.cpCloudPullCloudToDesktop())
      .then(result => ({ result }), error => ({ error: error.message }));
  }, remoteCity);
  await secondPage.waitForFunction(() => !!window.releaseRosterPull);
  await secondPage.locator('#manualName').fill('Registered During Sync');
  await secondPage.locator('#manualAddPlayerBtn').click();
  await secondPage.waitForFunction(() => getCurrentTournament().players.some(player => player.name === 'Registered During Sync'));
  assert.deepEqual(await secondPage.evaluate(async () => {
    await cpFlushPersistence();
    return readCurrentLocalSnapshot().data.tournaments['Org B Event'].players.map(player => player.name);
  }), ['Registered During Sync'], 'The player must reach browser storage before the Cloud pull resumes.');
  const interruptedPull = await secondPage.evaluate(async () => {
    window.releaseRosterPull();
    return window.rosterPull;
  });
  assert.deepEqual(await secondPage.evaluate(() => getCurrentTournament().players.map(player => player.name)),
    ['Registered During Sync'], 'A Cloud pull must preserve a player saved after its initial local fingerprint.');
  assert.match(interruptedPull.error, /changed during Cloud sync/);
  assert.equal(await secondPage.evaluate(() => getCurrentTournament().cloud.baseRevision), registrationBase);
  assert.equal(secondRow.tournament.revision, registrationBase + 1);

  await secondPage.evaluate(() => window.cpWebRunCloudExclusive(() => window.cpCloudSyncCurrent({ quietConflict: true })));
  assert.equal(secondRow.snapshot.data.tournaments['Org B Event'].settings.city, remoteCity);
  assert.deepEqual(secondRow.snapshot.data.tournaments['Org B Event'].players.map(player => player.name), ['Registered During Sync']);

  const mergedRevision = secondRow.tournament.revision;
  const revisedCity = 'Cloud roster retry fixture';
  secondRow.snapshot = structuredClone(secondRow.snapshot);
  secondRow.snapshot.data.tournaments['Org B Event'].settings.city = revisedCity;
  secondRow.tournament = { ...secondRow.tournament, revision: mergedRevision + 1, updatedAt: new Date().toISOString() };
  secondRow.history.set(mergedRevision + 1, structuredClone(secondRow.snapshot));
  const failedPull = await secondPage.evaluate(async () => {
    const save = window.writePersistentState;
    window.writePersistentState = async () => false;
    try {
      await window.cpWebRunCloudExclusive(() => window.cpCloudPullCloudToDesktop());
    } catch (error) {
      return error.message;
    } finally {
      window.writePersistentState = save;
    }
  });
  assert.match(failedPull, /could not be saved locally/);
  assert.deepEqual(await secondPage.evaluate(() => {
    const tournament = getCurrentTournament();
    return [tournament.cloud.baseRevision, tournament.settings.city];
  }), [mergedRevision, remoteCity], 'A failed browser checkpoint must roll back a pull and its sync base.');

  const retriedPull = await secondPage.evaluate(() => window.cpWebRunCloudExclusive(() => window.cpCloudPullCloudToDesktop()));
  assert.equal(retriedPull.revision, mergedRevision + 1);
  await secondPage.reload();
  await secondPage.waitForFunction(city => getCurrentTournament()?.settings.city === city, revisedCity);
  assert.deepEqual(await secondPage.evaluate(() => getCurrentTournament().players.map(player => player.name)), ['Registered During Sync']);

  // An old IndexedDB checkpoint can finish after the browser has made a newer
  // synchronous recovery copy at unload. Its completion must leave that copy intact.
  const recoveredCity = 'Newer browser recovery copy';
  await secondPage.evaluate(async () => {
    window.cpWebProbeRemoteRevision = undefined;
    await cpFlushPersistence();
    const write = window.idbWriteSnapshot;
    window.idbWriteSnapshot = async snapshot => {
      window.idbWriteSnapshot = write;
      await write(snapshot);
      await new Promise(resolve => { window.releaseOldCheckpoint = resolve; });
    };
    window.oldCheckpoint = writePersistentState(false, true);
  });
  await secondPage.waitForFunction(() => !!window.releaseOldCheckpoint);
  const recoveryCity = await secondPage.evaluate(async city => {
    const obsoleteSave = writePersistentState(false, true);
    setVal('city', city);
    window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    clearTimeout(autosaveTimer);
    const readCity = () => readCurrentLocalSnapshot().data.tournaments['Org B Event'].settings.city;
    const before = readCity();
    window.releaseOldCheckpoint();
    await window.oldCheckpoint;
    const oldSaveSucceeded = await obsoleteSave;
    return { before, after: readCity(), oldSaveSucceeded };
  }, recoveredCity);
  assert.deepEqual(recoveryCity, { before: recoveredCity, after: recoveredCity, oldSaveSucceeded: false },
    'A late save must preserve the newer unload backup, and a skipped forced save cannot report success.');

  // An HTTP success with ok:false does not prove that the private roster was
  // saved. Keep the Cloud base and retry the durable local registration.
  const unconfirmedBase = secondRow.tournament.revision;
  secondRow.unconfirmedWrites = 1;
  const newRegistration = 'Awaiting Cloud Confirmation';
  await secondPage.locator('#tabRegistration').click();
  if (await secondManual.getAttribute('aria-expanded') === 'false') await secondManual.click();
  await secondPage.locator('#manualName').fill(newRegistration);
  await secondPage.locator('#manualAddPlayerBtn').click();
  await secondPage.waitForFunction(name => getCurrentTournament().players.some(player => player.name === name), newRegistration);
  await secondPage.evaluate(async () => {
    await cpFlushPersistence();
    await window.cpWebFlushAutosave();
  });
  assert.ok(secondRow.unconfirmedWrites > 1, 'The fixture must exercise the unconfirmed upload.');
  const pendingBadge = secondPage.locator('#cpWebCloudSaveStatus[data-cp-cloud-state="pending"]');
  assert.match(await secondPage.locator('#cpWebCloudSaveStatus').textContent(), /Cloud save pending/);
  assert.equal(await secondPage.evaluate(() => getCurrentTournament().cloud.baseRevision), unconfirmedBase);
  assert.deepEqual(secondRow.snapshot.data.tournaments['Org B Event'].players.map(player => player.name), ['Registered During Sync']);

  secondRow.unconfirmedWrites = 0;
  secondRow.loseNextAck = true;
  await secondPage.evaluate(() => window.cpWebFlushAutosave());
  assert.equal(secondRow.tournament.revision, unconfirmedBase + 1, 'The fixture must save the roster before losing its acknowledgement.');
  await secondPage.evaluate(() => window.cpWebFlushAutosave());
  await secondPage.waitForFunction(revision => getCurrentTournament().cloud.baseRevision === revision,
    unconfirmedBase + 1, { timeout: 20000 });
  await pendingBadge.waitFor({ state: 'detached' });
  assert.equal(secondRow.tournament.revision, unconfirmedBase + 1, 'Retry after a lost acknowledgement must adopt the saved revision without writing again.');
  assert.deepEqual(secondRow.snapshot.data.tournaments['Org B Event'].players.map(player => player.name), ['Registered During Sync', newRegistration]);

  // Keep editing after Cloud stores the first save, before its reply is lost.
  const saveCity = city => secondPage.evaluate(city => {
    setVal('city', city);
    return fileSaveTournament(true);
  }, city);
  async function interruptCityUpload(city, editWhileWaiting) {
    const baseRevision = secondRow.tournament.revision;
    const stored = Promise.withResolvers();
    const release = Promise.withResolvers();
    secondRow.interruptNextWrite = { stored: stored.resolve, release: release.promise };
    const request = secondPage.waitForRequest(request => request.method() === 'PUT' &&
      new URL(request.url()).pathname === `/api/v1/cloud/tournaments/${secondId}/snapshot`);
    assert.equal(await saveCity(city), true);
    const upload = secondPage.evaluate(() => window.cpWebFlushAutosave());
    try {
      await Promise.all([request, stored.promise]);
      assert.equal(secondRow.tournament.revision, baseRevision + 1);
      assert.equal(secondRow.snapshot.data.tournaments['Org B Event'].settings.city, city);
      await editWhileWaiting();
    } finally {
      release.resolve();
      await upload;
    }
    await secondPage.evaluate(() => window.cpWebFlushAutosave());
    return baseRevision;
  }

  const interruptedCity = 'City saved before a lost reply';
  const interruptedBase = await interruptCityUpload(interruptedCity, async () => {
    const laterPlayer = 'Registered Before Reply Returned';
    await secondPage.locator('#manualName').fill(laterPlayer);
    await secondPage.locator('#manualAddPlayerBtn').click();
    await secondPage.waitForFunction(name => getCurrentTournament().players.some(player => player.name === name), laterPlayer);
    await secondPage.evaluate(() => {
      clearTimeout(autosaveTimer);
      return cpFlushPersistence();
    });
    assert.equal(secondRow.snapshot.data.tournaments['Org B Event'].players.length, 2);
  });
  assert.equal(secondRow.tournament.revision, interruptedBase + 2, 'The next autosave must use the exact Cloud copy from the interrupted upload as its base.');
  assert.equal(secondRow.snapshot.data.tournaments['Org B Event'].settings.city, interruptedCity);
  assert.deepEqual(secondRow.snapshot.data.tournaments['Org B Event'].players.map(player => player.name),
    ['Registered During Sync', newRegistration, 'Registered Before Reply Returned']);
  assert.equal(await secondPage.locator('#cpWebCloudSaveStatus').getAttribute('data-cp-cloud-state'), 'ok');

  const confirmedTournament = structuredClone(secondRow.snapshot.data.tournaments['Org B Event']);
  const revertBase = await interruptCityUpload('Temporary city', async () => {
    assert.equal(await secondPage.evaluate(async confirmed => {
      const tournament = getCurrentTournament(), core = window.ChessPublisherCloudSyncInternals;
      const restored = core.tournamentContentForFingerprint(confirmed);
      for (const key of Object.keys(core.tournamentContentForFingerprint(tournament))) {
        if (!Object.hasOwn(restored, key)) delete tournament[key];
      }
      Object.assign(tournament, restored);
      setVal('city', restored.settings.city);
      saveData();
      clearTimeout(autosaveTimer);
      if (!await writePersistentState(false, true)) return false;
      const hash = await core.tournamentContentHash(data.currentTournament, tournament);
      return core.storedBaseFingerprint(tournament.cloud) === hash;
    }, confirmedTournament), true, 'The edit must return to the last confirmed content while a different upload is unconfirmed.');
  });
  assert.equal(secondRow.tournament.revision, revertBase + 2, 'An intentional revert must sync after an interrupted upload changes Cloud.');
  assert.equal(secondRow.snapshot.data.tournaments['Org B Event'].settings.city, interruptedCity);

  // A different snapshot at the expected revision remains a real conflict.
  const externalBase = secondRow.tournament.revision;
  secondRow.unconfirmedWrites = 1;
  await secondPage.evaluate(async () => {
    setVal('city', 'Pending browser edit');
    await fileSaveTournament(true);
    await window.cpWebFlushAutosave();
  });
  assert.ok(secondRow.unconfirmedWrites > 1);
  secondRow.unconfirmedWrites = 0;
  secondRow.snapshot = structuredClone(secondRow.snapshot);
  secondRow.snapshot.data.tournaments['Org B Event'].settings.city = 'Cloud edit from another device';
  secondRow.tournament = { ...secondRow.tournament, revision: externalBase + 1, updatedAt: new Date().toISOString() };
  secondRow.history.set(externalBase + 1, structuredClone(secondRow.snapshot));
  await secondPage.evaluate(() => window.cpWebFlushAutosave());
  assert.equal(await secondPage.locator('#cpWebCloudSaveStatus').getAttribute('data-cp-cloud-state'), 'conflict');
  assert.equal(await secondPage.evaluate(() => getCurrentTournament().settings.city), 'Pending browser edit');
  assert.equal(secondRow.snapshot.data.tournaments['Org B Event'].settings.city, 'Cloud edit from another device');
  assert.equal(secondRow.tournament.revision, externalBase + 1);
  await secondCtx.close();

  // Two independent browser stores on the same organizer account. The first
  // device supplies a newer complete snapshot with the older default fields omitted.
  async function openRefreshDevice(id, { mobile = false } = {}) {
    const newPage = await browser.newPage(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : {});
    await installCloudFixture(newPage, userB);
    await seedGoogleCookieSession(newPage, userB);
    await newPage.goto(new URL(id ? `workspace.html?cloudTournamentId=${id}` : 'workspace.html', url).href);
    return newPage;
  }
  async function addRefreshPlayer(target, name, { flush = true } = {}) {
    await target.locator('#tabRegistration').click();
    const disclosure = target.locator('.cp-reg-manual-collapse-btn');
    if (await disclosure.getAttribute('aria-expanded') === 'false') await disclosure.click();
    await target.locator('#manualName').fill(name);
    await target.locator('#manualAddPlayerBtn').click();
    await target.waitForFunction(name => getCurrentTournament().players.some(player => player.name === name), name);
    if (flush) await target.evaluate(async () => { await cpFlushPersistence(); await window.cpWebFlushAutosave(); });
  }
  const writer = await openRefreshDevice();
  await writer.locator('#firstTournamentName').fill('Two Device Refresh');
  await writer.locator('#cpNewTournamentCreateBtn').click();
  await writer.locator('#main.active').waitFor();
  await addRefreshPlayer(writer, 'First Fixture Player');
  const refreshId = await writer.evaluate(() => getCurrentTournament().cloud.cloudTournamentId);
  const sharedRow = rows.get(refreshId);
  const reader = await openRefreshDevice(refreshId);
  await reader.waitForFunction(() => getCurrentTournament()?.players.some(player => player.name === 'First Fixture Player'));
  assert.equal(await writer.locator('#autosaveToggle').isChecked(), true);
  assert.equal(await reader.locator('#autosaveToggle').isChecked(), true);

  // Isolate inbound polling from outbound autosave. The latter can verify a
  // startup checkpoint with a full snapshot even when its revision stays put.
  const idleRevision = sharedRow.tournament.revision;
  await reader.bringToFront();
  const readsFor = suffix => request => request.method() === 'GET' &&
    new URL(request.url()).pathname === `/api/v1/cloud/tournaments/${refreshId}${suffix}`;
  const isMetadataResponse = response => readsFor('')(response.request()) && response.ok();
  const queueAutosave = await reader.evaluateHandle(() => window.cpWebQueueAutosave);
  let idleSnapshotReads = 0;
  const countSnapshotReads = request => { if (readsFor('/snapshot')(request)) idleSnapshotReads++; };
  try {
    await reader.evaluate(async () => {
      window.cpWebQueueAutosave = undefined;
      await cpFlushPersistence();
    });
    await reader.waitForFunction(revision => getCurrentTournament()?.cloud?.baseRevision === revision &&
      !window.__cpOnlineCloudBusy, idleRevision);
    await reader.evaluate(() => window.cpWebFlushAutosave());
    await reader.waitForResponse(isMetadataResponse);
    reader.on('request', countSnapshotReads);
    await reader.waitForResponse(isMetadataResponse);
    await reader.waitForResponse(isMetadataResponse);
  } finally {
    reader.off('request', countSnapshotReads);
    await reader.evaluate(queue => { window.cpWebQueueAutosave = queue; }, queueAutosave);
    await queueAutosave.dispose();
  }
  assert.equal(sharedRow.tournament.revision, idleRevision, 'The fixture must remain at the same Cloud revision.');
  assert.equal(idleSnapshotReads, 0, 'An unchanged revision should not require a snapshot read.');

  // An offline change is saved locally, then uploaded automatically when the
  // connection returns. An already open device keeps its player search intact.
  const offlineCity = 'City saved while offline';
  const priorLiveRevision = sharedRow.tournament.revision;
  await writer.context().setOffline(true);
  await writer.locator('#tabMain').click();
  await writer.locator('#city').fill(offlineCity);
  await writer.waitForFunction(city => getCurrentTournament()?.settings.city === city, offlineCity);
  assert.equal(await writer.evaluate(() => document.activeElement?.id), 'city', 'Typing must autosave without leaving the field.');
  await writer.locator('#cpWebCloudSaveStatus[data-cp-cloud-state="offline"]').waitFor({ state: 'attached' });
  assert.equal(sharedRow.tournament.revision, priorLiveRevision);
  await reader.bringToFront();
  await reader.locator('#tabRegistration').click();
  const currentSearch = reader.locator('#fideSearch');
  await currentSearch.fill('Keep the current player search');
  await writer.context().setOffline(false);
  await reader.waitForFunction(city => getCurrentTournament()?.settings.city === city,
    offlineCity, { timeout: 10000 });
  assert.equal(await currentSearch.inputValue(), 'Keep the current player search');
  assert.equal(await reader.evaluate(() => document.activeElement?.id), 'fideSearch');
  assert.equal(sharedRow.tournament.revision, priorLiveRevision + 1);

  await currentSearch.clear();
  await currentSearch.blur();

  const manualForm = reader.locator('.cp-reg-manual-collapse-btn[aria-expanded="false"]');
  if (await manualForm.count()) await manualForm.click();
  const registrationDraft = reader.locator('#manualName');
  await registrationDraft.fill('Unsubmitted registration');
  await registrationDraft.evaluate(input => input.setSelectionRange(2, 8));

  // Hold the local write that saves a confirmed Cloud revision, then add a
  // player and let both the registration checkpoint and the debounce capture.
  await writer.evaluate(revision => {
    const write = idbWriteSnapshot;
    window.idbWriteSnapshot = async snapshot => {
      if (snapshot.data.tournaments['Two Device Refresh'].cloud.baseRevision === revision) {
        window.idbWriteSnapshot = write;
        await new Promise(resolve => { window.releaseRevisionCheckpoint = resolve; });
      }
      return write(snapshot);
    };
  }, sharedRow.tournament.revision + 1);
  const firstDuringSave = 'Player Cloud Confirmed First';
  const secondDuringSave = 'Player Added During Checkpoint';
  await addRefreshPlayer(writer, firstDuringSave, { flush: false });
  await writer.evaluate(async () => {
    await cpFlushPersistence();
    window.revisionUpload = window.cpWebFlushAutosave();
  });
  await writer.waitForFunction(() => !!window.releaseRevisionCheckpoint);
  const pendingSequence = await writer.evaluate(() => window.cpPersistenceStatus().queued);
  try {
    await addRefreshPlayer(writer, secondDuringSave, { flush: false });
    await writer.waitForFunction(sequence => window.cpPersistenceStatus().queued >= sequence + 2, pendingSequence);
  } finally {
    await writer.evaluate(() => window.releaseRevisionCheckpoint());
  }
  await writer.evaluate(async () => {
    await window.revisionUpload;
    await cpFlushPersistence();
    await window.cpWebFlushAutosave();
  });
  assert.equal(await writer.locator('#appMessageModal').isVisible(), false, 'The same edit captured by autosave must not invalidate its registration checkpoint.');
  assert.deepEqual(sharedRow.snapshot.data.tournaments['Two Device Refresh'].players.map(player => player.name),
    ['First Fixture Player', firstDuringSave, secondDuringSave], 'A registration during a slow sync checkpoint must reach Cloud.');
  await reader.locator('#registeredBody').getByText(secondDuringSave, { exact: true }).waitFor({ timeout: 5000 });
  assert.deepEqual(await registrationDraft.evaluate(input => [
    document.activeElement === input, input.value, input.selectionStart, input.selectionEnd
  ]), [true, 'Unsubmitted registration', 2, 8]);
  console.log(`Open registration roster updated in ${Date.now() - Date.parse(sharedRow.tournament.updatedAt)}ms after Cloud confirmation, preserving the draft and caret.`);
  // Keep the second device on its original revision until the page reloads.
  await reader.evaluate(() => { window.cpWebProbeRemoteRevision = undefined; window.cpWebQueueAutosave = undefined; });
  await writer.evaluate(() => { window.cpWebProbeRemoteRevision = undefined; window.cpWebQueueAutosave = undefined; });
  await addRefreshPlayer(writer, 'Second Fixture Player');
  const olderSnapshot = await writer.evaluate(() => window.ChessPublisherCloudSyncInternals.cloudScopedSnapshot(data.currentTournament, getCurrentTournament()));
  const olderTournament = olderSnapshot.data.tournaments['Two Device Refresh'];
  olderTournament.players[0].pairingNumber = 2;
  olderTournament.players[1].pairingNumber = 1;
  olderTournament.players[2].pairingNumber = 3;
  delete olderTournament.players[3].pairingNumber;
  delete olderTournament.playerKeySchema;
  delete olderTournament.pairings.showScheduleOnPrint;
  delete olderTournament.pairings.engine.rankCorrectionNeedsResort;
  const refreshedRevision = advanceCloudFixture(sharedRow, olderSnapshot);
  const refreshConflicts = [];
  reader.on('console', message => { if (/changed both on this PC/.test(message.text())) refreshConflicts.push(message.text()); });
  const reloadSnapshotEndpoint = endpoint => endpoint.pathname === `/api/v1/cloud/tournaments/${refreshId}/snapshot`;
  let reloadSnapshotReads = 0;
  let receivingReloadRevision = false;
  await reader.exposeFunction('trackReloadRevision', receiving => { receivingReloadRevision = receiving; });
  // Count reads in the automatic receive pass. A startup save may do its own
  // preflight against Cloud and is covered by the separate no-upload assertion.
  await reader.addInitScript(() => {
    if (sessionStorage.getItem('cp-smoke-reload') !== '1') return;
    sessionStorage.removeItem('cp-smoke-reload');
    Object.defineProperty(window, 'cpWebReceiveRemoteRevision', {
      configurable: true,
      set(receive) {
        Object.defineProperty(window, 'cpWebReceiveRemoteRevision', {
          configurable: true, writable: true,
          async value(...args) {
            await window.trackReloadRevision(true);
            try { return await receive(...args); }
            finally { await window.trackReloadRevision(false); }
          }
        });
      }
    });
  });
  await reader.evaluate(() => sessionStorage.setItem('cp-smoke-reload', '1'));
  const delayReloadSnapshot = async route => {
    if (route.request().method() === 'GET') {
      if (receivingReloadRevision) reloadSnapshotReads++;
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    await route.fallback();
  };
  await reader.route(reloadSnapshotEndpoint, delayReloadSnapshot);
  const reloadStarted = performance.now();
  await reader.reload();
  await reader.bringToFront();
  await reader.waitForFunction(revision => {
    const tournament = window.getCurrentTournament?.();
    return tournament?.cloud?.baseRevision === revision && tournament.players.some(player => player.name === 'Second Fixture Player');
  }, refreshedRevision, { timeout: 20000 });
  await reader.locator('#registeredBody').getByText('Second Fixture Player', { exact: true }).waitFor({ state: 'attached' });
  console.log(`Cached tournament reload received the new registration in ${Math.round(performance.now() - reloadStarted)}ms with ${reloadSnapshotReads} snapshot GET(s), each delayed by 150ms.`);
  await reader.unroute(reloadSnapshotEndpoint, delayReloadSnapshot);
  assert.equal(reloadSnapshotReads, 1, 'Refreshing an older roster must reuse the confirmed snapshot throughout automatic reconciliation.');
  assert.deepEqual(await reader.evaluate(() => getCurrentTournament().players.map(player => player.pairingNumber)),
    [2, 1, 3, 4], 'Filling a missing pairing number during pull must preserve all existing assignments.');
  await reader.waitForFunction(() => !window.__cpOnlineCloudBusy);
  await reader.evaluate(() => window.cpWebFlushAutosave());
  assert.equal(sharedRow.tournament.revision, refreshedRevision, 'Refreshing a second device must not upload its browser defaults.');
  assert.equal(sharedRow.snapshot.data.tournaments['Two Device Refresh'].players.length, 4);
  assert.deepEqual(refreshConflicts, [], 'Browser defaults must not cause a Cloud conflict on reload.');

  const liveSnapshot = structuredClone(sharedRow.snapshot);
  liveSnapshot.data.tournaments['Two Device Refresh'].settings.city = 'Cloud update while open';
  const liveRevision = advanceCloudFixture(sharedRow, liveSnapshot);
  await reader.waitForFunction(revision => getCurrentTournament().cloud.baseRevision === revision,
    liveRevision, { timeout: 20000 });
  await reader.waitForFunction(() => !window.__cpOnlineCloudBusy);
  await reader.evaluate(() => window.cpWebFlushAutosave());
  assert.equal(await reader.evaluate(() => getCurrentTournament().settings.city), 'Cloud update while open');
  assert.equal(sharedRow.tournament.revision, liveRevision);
  assert.deepEqual(refreshConflicts, []);

  // A deliberate pull is available even with automatic synchronization off.
  await reader.locator('.autosave-switch').click();
  await reader.waitForFunction(() => !window.cpWebAutoSaveSyncEnabled());
  const reloadSnapshot = structuredClone(sharedRow.snapshot);
  const reloadTournament = reloadSnapshot.data.tournaments['Two Device Refresh'];
  reloadTournament.players.push({ ...reloadTournament.players[0],
    name: 'Cloud Registered While Paused', localKey: 'local:cloud-paused-player', pairingNumber: 5 });
  const pausedReloadRevision = advanceCloudFixture(sharedRow, reloadSnapshot);
  await reader.reload();
  await reader.waitForFunction(revision => getCurrentTournament()?.cloud?.baseRevision === revision &&
    getCurrentTournament().players.some(player => player.name === 'Cloud Registered While Paused'),
    pausedReloadRevision, { timeout: 12000 });
  assert.equal(await reader.evaluate(() => window.cpWebAutoSaveSyncEnabled()), false);
  assert.equal(sharedRow.tournament.revision, pausedReloadRevision, 'A paused browser reload must pull without uploading.');

  // A restored tab can be backgrounded before its first Cloud request returns.
  await reader.evaluate(() => { window.cpWebProbeRemoteRevision = undefined; });
  const resumedSnapshot = structuredClone(sharedRow.snapshot);
  resumedSnapshot.data.tournaments['Two Device Refresh'].settings.city = 'Cloud update during browser restore';
  const resumedRevision = advanceCloudFixture(sharedRow, resumedSnapshot);
  const revisionEndpoint = endpoint => endpoint.pathname === `/api/v1/cloud/tournaments/${refreshId}`;
  const releaseProbe = Promise.withResolvers();
  let holdProbe = true;
  const pauseStartupProbe = async route => {
    if (holdProbe && route.request().method() === 'GET') {
      holdProbe = false;
      await releaseProbe.promise;
    }
    return route.fallback();
  };
  await reader.route(revisionEndpoint, pauseStartupProbe);
  try {
    await Promise.all([
      reader.waitForRequest(request => request.method() === 'GET' && revisionEndpoint(new URL(request.url()))),
      reader.reload()
    ]);
    await reader.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    releaseProbe.resolve();
    await reader.waitForFunction(() => !window.__cpOnlineCloudBusy);
    assert.equal(await reader.evaluate(() => getCurrentTournament()?.cloud?.baseRevision), pausedReloadRevision);
  } finally {
    releaseProbe.resolve();
    await reader.unroute(revisionEndpoint, pauseStartupProbe);
    await reader.evaluate(() => {
      delete document.visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));
    });
  }
  await reader.waitForFunction(revision => getCurrentTournament()?.cloud?.baseRevision === revision &&
    document.getElementById('city')?.value === 'Cloud update during browser restore', resumedRevision, { timeout: 6000 });
  await reader.waitForFunction(() => !window.__cpOnlineCloudBusy);
  assert.equal(sharedRow.tournament.revision, resumedRevision, 'Returning to a paused tab must pull without uploading.');

  await reader.context().setOffline(true);
  await reader.waitForFunction(() => !navigator.onLine);
  const reconnectSnapshot = structuredClone(sharedRow.snapshot);
  reconnectSnapshot.data.tournaments['Two Device Refresh'].settings.city = 'Cloud update during disconnect';
  const reconnectRevision = advanceCloudFixture(sharedRow, reconnectSnapshot);
  await reader.context().setOffline(false);
  await reader.waitForFunction(revision => getCurrentTournament()?.cloud?.baseRevision === revision &&
    document.getElementById('city')?.value === 'Cloud update during disconnect', reconnectRevision, { timeout: 6000 });
  await reader.waitForFunction(() => !window.__cpOnlineCloudBusy);
  assert.equal(sharedRow.tournament.revision, reconnectRevision, 'Reconnecting a paused tab must pull without uploading.');
  console.log('Restored and reconnected Web tabs caught up to Cloud with uploads paused.');

  // An open browser still receives changes while uploads are paused and an
  // unchanged setup field has focus. Save from an independent mobile session.
  const mobileWriter = await openRefreshDevice(refreshId, { mobile: true });
  await mobileWriter.waitForFunction(revision => window.getCurrentTournament?.()?.cloud?.baseRevision === revision, reconnectRevision);
  await mobileWriter.waitForFunction(() => !window.__cpOnlineCloudBusy);
  await reader.bringToFront();
  await reader.locator('#tabMain').click();
  const city = reader.locator('#city');
  await city.focus();
  await city.evaluate(input => input.setSelectionRange(2, 7));
  let unexpectedUploads = 0;
  const recordReaderUpload = request => {
    if (request.method() === 'PUT' && new URL(request.url()).pathname === `/api/v1/cloud/tournaments/${refreshId}/snapshot`) {
      unexpectedUploads++;
    }
  };
  const mobileRegistration = 'Registered on the mobile session';
  reader.on('request', recordReaderUpload);
  try {
    await addRefreshPlayer(mobileWriter, mobileRegistration);
    await reader.waitForFunction(name => getCurrentTournament()?.players.some(player => player.name === name), mobileRegistration, { timeout: 8000 });
    await reader.waitForFunction(() => !window.__cpOnlineCloudBusy);
  } finally { reader.off('request', recordReaderUpload); }
  assert.deepEqual(await city.evaluate(input => [document.activeElement === input, input.value, input.selectionStart, input.selectionEnd]),
    [true, 'Cloud update during disconnect', 2, 7]);
  assert.equal(await reader.evaluate(() => window.cpWebAutoSaveSyncEnabled()), false);
  assert.equal(unexpectedUploads, 0, 'A paused receiver may only read the mobile registration.');
  const firstMobileRegistration = [...sharedRow.history.values()]
    .map(snapshot => snapshot.data.tournaments['Two Device Refresh'].players)
    .find(players => players.some(player => player.name === mobileRegistration));
  const mobileNumbers = await mobileWriter.evaluate(() => getCurrentTournament().players.map(player => player.pairingNumber));
  assert.deepEqual(firstMobileRegistration?.map(player => player.pairingNumber), mobileNumbers,
    'The first registration revision must already include the final Starting List numbers.');

  await mobileWriter.bringToFront();
  await mobileWriter.locator('[data-reg-pane="starting"]').click();
  const phoneDraft = mobileWriter.locator('#manualName');
  await phoneDraft.fill('Unsubmitted mobile draft');
  // Verify separate, sequential registrations. Allow any mobile checkpoint
  // to finish and let the paused desktop session confirm that revision before editing.
  await mobileWriter.evaluate(async () => { await cpFlushPersistence(); await window.cpWebFlushAutosave(); });
  await reader.waitForFunction(revision => getCurrentTournament()?.cloud?.baseRevision === revision && !window.__cpOnlineCloudBusy,
    sharedRow.tournament.revision);
  await reader.locator('.autosave-switch').click();
  await reader.waitForFunction(() => window.cpWebAutoSaveSyncEnabled());
  const desktopRegistration = 'Registered on the desktop session';
  await addRefreshPlayer(reader, desktopRegistration);
  await mobileWriter.locator('#registeredBody').getByText(desktopRegistration, { exact: true }).waitFor({ timeout: 8000 });
  assert.equal(await phoneDraft.inputValue(), 'Unsubmitted mobile draft');
  await mobileWriter.close();
  await reader.locator('#tabMain').click();
  await reader.locator('.autosave-switch').click();
  await reader.waitForFunction(() => !window.cpWebAutoSaveSyncEnabled());
  console.log('Desktop and mobile browser sessions exchanged registrations without reopening and kept the receiver’s draft intact.');

  const nextSnapshot = structuredClone(sharedRow.snapshot);
  nextSnapshot.data.tournaments['Two Device Refresh'].settings.city = 'Cloud update while paused';
  const manualRevision = advanceCloudFixture(sharedRow, nextSnapshot);
  await reader.locator('#cpDesktopWebUserBtn').click();
  await reader.getByRole('button', { name: 'Pull Changes', exact: true }).click();
  await reader.waitForFunction(revision => getCurrentTournament().cloud.baseRevision === revision, manualRevision);
  assert.equal(await reader.evaluate(() => getCurrentTournament().settings.city), 'Cloud update while paused');
  assert.equal(sharedRow.tournament.revision, manualRevision);

  await city.fill('Unsynced local city');
  assert.equal(await reader.evaluate(() => window.cpWebHasFocusedTournamentEdit()), true, 'An actual edit must still defer incoming redraws.');
  await city.blur();
  await reader.evaluate(async () => {
    saveAll();
    const stored = () => JSON.parse(window.cpWebStorage.getItem('ChessPublisherProfessionalData'));
    const savedCity = stored().tournaments[data.currentTournament].settings.city;
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    try { document.dispatchEvent(new Event('visibilitychange')); }
    finally { delete document.visibilityState; }
    const leaving = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leaving);
    if (!leaving.defaultPrevented || stored().tournaments[data.currentTournament].settings.city !== savedCity) {
      throw new Error('Pausing autosave must preserve the previous checkpoint when the page is hidden or closed.');
    }
    await fileSaveTournament(true);
  });
  const conflictSnapshot = structuredClone(sharedRow.snapshot);
  conflictSnapshot.data.tournaments['Two Device Refresh'].settings.city = 'Different Cloud city';
  const differentRevision = advanceCloudFixture(sharedRow, conflictSnapshot);
  await reader.reload();
  await reader.locator('#cpWebCloudSaveStatus[data-cp-cloud-state="conflict"]').waitFor({ state: 'attached' });
  assert.equal(await reader.evaluate(() => getCurrentTournament().settings.city), 'Unsynced local city');
  assert.equal(sharedRow.tournament.revision, differentRevision, 'Reload must leave valid edits from another session available for review.');
  await reader.locator('#cpDesktopWebUserBtn').click();
  await reader.getByRole('button', { name: 'Pull Changes', exact: true }).click();
  await reader.locator('#cloudConflictResolverDialog').waitFor();
  assert.equal(await reader.evaluate(() => getCurrentTournament().settings.city), 'Unsynced local city');
  assert.equal(sharedRow.snapshot.data.tournaments['Two Device Refresh'].settings.city, 'Different Cloud city');
  assert.equal(sharedRow.tournament.revision, differentRevision);
  await writer.close();
  await reader.close();

  const publisher = await openRefreshDevice();
  await publisher.locator('#firstTournamentName').fill('Publish Cloud Checkpoint');
  await publisher.locator('#cpNewTournamentCreateBtn').click();
  await publisher.locator('#main.active').waitFor();
  await addRefreshPlayer(publisher, 'First Published Player');
  const publishId = await publisher.evaluate(() => getCurrentTournament().cloud.cloudTournamentId);
  const publishRow = rows.get(publishId);
  const activePublishReader = await openRefreshDevice(publishId);
  await activePublishReader.waitForFunction(() => getCurrentTournament()?.players.length === 1);
  await activePublishReader.locator('#createScreen').waitFor({ state: 'hidden' });
  await publisher.locator('.autosave-switch').click();
  await publisher.waitForFunction(() => !window.cpWebAutoSaveSyncEnabled());
  await addRefreshPlayer(publisher, 'Second Published Player', { flush: false });
  const publishRequests = [];
  let rejectPublicationReceipt = false;
  const savedPublication = () => publishRow.snapshot.data.tournaments['Publish Cloud Checkpoint'];
  await publisher.exposeFunction('recordPublicationRequest', request => {
    publishRequests.push({
      ...request,
      cloudPlayers: savedPublication().players.map(player => player.name),
      cloudTnr: savedPublication().chessResults.key
    });
    if (rejectPublicationReceipt && request.path.endsWith('/publish')) publishRow.unconfirmedWrites = 1;
  });
  await publisher.evaluate(async () => {
    setVal('city', 'Publish fixture city');
    setVal('startDate', '2026-12-13T10:00');
    setVal('endDate', '2026-12-13T17:00');
    setVal('tournamentType', 'test');
    await fileSaveTournament(true);
    window.chessResultsLocalJson = async (path, body) => {
      const xml = body.xml && new DOMParser().parseFromString(body.xml, 'application/xml');
      const xmlPlayers = xml ? [...xml.querySelectorAll('players player')].map(player => player.getAttribute('lastname')) : [];
      await window.recordPublicationRequest({ path, key: body.key, xmlPlayers });
      return path.endsWith('/create') ? {key:'123456789'} : {ok:true};
    };
  });
  assert.equal(savedPublication().players.length, 1);
  publishRow.unconfirmedWrites = 1;
  await publisher.evaluate(() => publishChessResultsTournament());
  assert.deepEqual(publishRequests, [],
    'Private Cloud must confirm the complete roster before the first Chess-Results request.');
  assert.ok(publishRow.unconfirmedWrites > 1, 'Publishing must attempt a Cloud checkpoint even with AutoSave & Sync off.');
  assert.equal(savedPublication().players.length, 1);

  publishRow.unconfirmedWrites = 0;
  await publisher.locator('#tabMain').click();
  await publisher.locator('#cpWebHeaderChessResultsBtn').click();
  await publisher.waitForFunction(() => !chessResultsPublishBusy && getCurrentTournament().chessResults.publishCount === 1);
  const expectedPlayers = ['First Published Player', 'Second Published Player'];
  assert.deepEqual(publishRequests.map(call => call.path), ['/chessresults/create', '/chessresults/publish']);
  assert.deepEqual(publishRequests[0].cloudPlayers, expectedPlayers, 'Cloud must have both players before GETKEY.');
  assert.equal(publishRequests[1].cloudTnr, '123456789', 'Cloud must hold the permanent key before posting XML.');
  assert.deepEqual(publishRequests[1].cloudPlayers, publishRequests[1].xmlPlayers, 'The same roster must reach private and public services.');
  assert.equal(savedPublication().chessResults.publishCount, 1);
  assert.ok(savedPublication().chessResults.lastUpload);
  const publishedRevision = publishRow.tournament.revision;

  await activePublishReader.bringToFront();
  await activePublishReader.waitForFunction(revision => {
    const tournament = getCurrentTournament();
    return tournament?.cloud?.baseRevision === revision && tournament.players.length === 2 &&
      tournament.chessResults.key === '123456789' && tournament.chessResults.publishCount === 1;
  }, publishedRevision, { timeout: 20000 });
  const newPublishReader = await openRefreshDevice(publishId);
  await newPublishReader.waitForFunction(revision => {
    const tournament = getCurrentTournament();
    return tournament?.cloud?.baseRevision === revision && tournament.players.length === 2 &&
      tournament.chessResults.key === '123456789' && tournament.chessResults.publishCount === 1;
  }, publishedRevision);
  await newPublishReader.locator('#createScreen').waitFor({ state: 'hidden' });
  await newPublishReader.close();
  await activePublishReader.close();

  rejectPublicationReceipt = true;
  await publisher.evaluate(() => publishChessResultsTournament());
  assert.equal(publishRequests.length, 3, 'Updating the same tournament must reuse its key.');
  assert.equal(publishRequests[2].path, '/chessresults/publish');
  assert.equal(savedPublication().chessResults.publishCount, 1, 'The refused post-publication checkpoint must leave the previous receipt in Cloud.');
  assert.equal(await publisher.evaluate(() => getCurrentTournament().chessResults.publishCount), 2);
  assert.match(await publisher.locator('#crXmlActionMessage').textContent(), /accepted the upload.*waiting for private Cloud sync/);
  publishRow.unconfirmedWrites = 0;
  await publisher.locator('.autosave-switch').click();
  await publisher.waitForFunction(() => window.cpWebAutoSaveSyncEnabled());
  for (let attempt = 0; attempt < 75 && savedPublication().chessResults.publishCount !== 2; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.equal(savedPublication().chessResults.publishCount, 2, 'The saved receipt must sync on a later retry.');
  assert.equal(publishRequests.length, 3, 'Retrying private Cloud must not upload to Chess-Results a second time.');
  rejectPublicationReceipt = false;

  await publisher.locator('.autosave-switch').click();
  await publisher.waitForFunction(() => !window.cpWebAutoSaveSyncEnabled() && !window.__cpOnlineCloudBusy);
  const savedClientId = savedPublication().chessResults.clientId;
  await publisher.evaluate(async () => {
    const t = getCurrentTournament();
    t.chessResults.key = '';
    t.players[0].fideId = '3000181';
    evaluateRegisteredFideUpdate(t, { byId: new Map([['3000181', { rapid: 1825, rapidAvailable: true }]]) },
      { type: 'rapid', rating: true, startingListRating: true }, true);
    await publishChessResultsTournament();
  });
  assert.equal(publishRequests.length, 4, 'A rating change with the TNR saved only in Tournament Setup must not allocate another TNR.');
  assert.equal(publishRequests[3].path, '/chessresults/publish');
  assert.equal(publishRequests[3].key, '123456789');
  assert.equal(savedPublication().players[0].rating, 1825);
  assert.equal(savedPublication().chessResults.key, '123456789');

  const paletteBeforeReset = await publisher.evaluate(() => {
    const t = getCurrentTournament();
    t.pairings.liveBoards['1'] = [{ board: 1, whiteKey: playerKey(t.players[0], 0), blackKey: playerKey(t.players[1], 1), result: '1 - 0' }];
    t.pairings.round = '1';
    setVal('pairingsRound', '1');
    selectedLiveBoardIndex = 0;
    renderLivePairings(true);
    return {
      players: document.getElementById('resultPalettePlayers').textContent,
      expected: t.players[0].name + '  —  ' + t.players[1].name,
      result: document.getElementById('resultPaletteCurrent').textContent
    };
  });
  assert.equal(paletteBeforeReset.players, paletteBeforeReset.expected, 'The fixture must display both players before reset.');
  assert.equal(paletteBeforeReset.result, '1 - 0');
  await publisher.evaluate(() => { window.resetFixtureRounds = resetTournamentRounds(); });
  await publisher.locator('#appMessageModal').filter({ hasText: 'RESET TOURNAMENT' }).waitFor();
  await publisher.locator('#appMessageOk').click();
  await publisher.evaluate(() => window.resetFixtureRounds);
  const emptyPalette = await publisher.evaluate(() => {
    const bg = getLanguage() === 'bg';
    const current = document.getElementById('resultPaletteCurrent');
    return {
      players: document.getElementById('resultPalettePlayers').textContent,
      board: document.getElementById('resultPaletteBoard').textContent,
      current: current.textContent,
      currentClass: current.className,
      swapDisabled: document.getElementById('swapBoardColorsBtn').disabled,
      selected: selectedLiveBoardIndex,
      rows: document.querySelectorAll('#livePairingsBody tr').length,
      expectedPlayers: bg ? 'Изберете дъска' : 'Select a board',
      expectedBoard: bg ? 'Въвеждане на резултат' : 'Result entry',
      expectedCurrent: bg ? 'Няма' : 'Not entered'
    };
  });
  assert.equal(emptyPalette.players, emptyPalette.expectedPlayers, 'Reset must remove old player names.');
  assert.equal(emptyPalette.board, emptyPalette.expectedBoard);
  assert.equal(emptyPalette.current, emptyPalette.expectedCurrent);
  assert.equal(emptyPalette.currentClass, 'result-current-empty');
  assert.equal(emptyPalette.swapDisabled, true);
  assert.equal(emptyPalette.selected, 0);
  assert.equal(emptyPalette.rows, 0);
  assert.deepEqual(await publisher.evaluate(() => {
    const t = getCurrentTournament();
    return [getExistingPairingRounds(), t.chessResults.key, t.chessResults.clientId, t.settings.tnr];
  }), [[], '123456789', savedClientId, '123456789'], 'Resetting the rounds keeps the original publication identity.');
  await publisher.evaluate(() => publishChessResultsTournament());
  assert.equal(publishRequests.length, 5, await publisher.locator('#crXmlActionMessage').textContent());
  assert.equal(publishRequests[4].path, '/chessresults/publish');
  assert.equal(publishRequests[4].key, '123456789');

  // With autosave enabled, the accepted public receipt must be durably
  // queued without waiting for a second foreground Cloud checkpoint.
  await publisher.locator('.autosave-switch').click();
  await publisher.waitForFunction(() => window.cpWebAutoSaveSyncEnabled());
  await publisher.evaluate(async () => { await cpFlushPersistence(); await window.cpWebFlushAutosave(); });
  const priorReceiptCount = savedPublication().chessResults.publishCount;
  await publisher.evaluate(async () => {
    const checkpoint = window.cpWebSyncPublicationCheckpoint;
    window.cpPublicationCheckpointCalls = 0;
    window.cpWebSyncPublicationCheckpoint = async (...args) => {
      window.cpPublicationCheckpointCalls++;
      return checkpoint(...args);
    };
    await publishChessResultsTournament();
    window.cpWebSyncPublicationCheckpoint = checkpoint;
  });
  assert.equal(await publisher.evaluate(() => window.cpPublicationCheckpointCalls), 1,
    'An existing TNR with autosave enabled needs only the pre-upload foreground checkpoint.');
  assert.equal(publishRequests.length, 6);
  assert.match(await publisher.locator('#crXmlActionMessage').textContent(), /Published to Chess-Results.*Cloud receipt pending/);
  assert.equal(await publisher.evaluate(() => getCurrentTournament().chessResults.publishCount), priorReceiptCount + 1);
  await publisher.evaluate(async () => { await cpFlushPersistence(); await window.cpWebFlushAutosave(); });
  assert.equal(savedPublication().chessResults.publishCount, priorReceiptCount + 1, 'The accepted receipt must reach private Cloud.');
  assert.equal(publishRequests.length, 6, 'The receipt autosave must never repeat the XML upload.');
  await publisher.locator('.autosave-switch').click();
  await publisher.waitForFunction(() => !window.cpWebAutoSaveSyncEnabled() && !window.__cpOnlineCloudBusy);

  await publisher.evaluate(async () => {
    setVal('tnr', '987654321');
    await publishChessResultsTournament();
  });
  assert.equal(publishRequests.length, 6, 'Conflicting TNRs must stop before contacting Chess-Results.');
  assert.match(await publisher.locator('#crXmlActionMessage').textContent(), /TNR.*disagree/);
  await publisher.evaluate(async () => {
    const t = getCurrentTournament();
    Object.assign(t.chessResults, { key: '', createdAt: '', lastUpload: '', publishCount: 0, freshTnrRequired: true });
    t.chessResults.activityLog.push({ type: 'warn', message: 'Reset Tournament detached local Chess-Results TNR 123456789.' });
    t.settings.tnr = '';
    setVal('tnr', '');
    setVal('pairingsTnr', '');
    await publishChessResultsTournament();
  });
  assert.equal(publishRequests.length, 6, 'A former round reset with a missing link must require recovery of the original TNR.');
  assert.match(await publisher.locator('#crXmlActionMessage').textContent(), /already had a Chess-Results link/);
  await publisher.close();

  // The pinned loader clears old presence bookkeeping on paired events.
  // A device opening that event must still accept a late player from Cloud.
  activeAuthUser = userA;
  const pairedSnapshot = structuredClone(inboundRow.snapshot);
  const pairedTournament = pairedSnapshot.data.tournaments['Browser workflow test'];
  pairedTournament.pairings.engine.registrationSyncedAt = '2026-12-01T10:00:00.000Z';
  pairedTournament.pairings.engine.registrationSyncedSignature = pairedTournament.players
    .map(player => `${player.localKey}::${player.attendance}::1`).sort().join('||');
  const pairedRevision = advanceCloudFixture(inboundRow, pairedSnapshot);
  const lateReader = await browser.newPage();
  await installCloudFixture(lateReader, userA);
  await seedGoogleCookieSession(lateReader, userA);
  await lateReader.goto(new URL(`workspace.html?cloudTournamentId=${inboundRow.tournament.id}`, url).href);
  await lateReader.waitForFunction(revision => getCurrentTournament()?.cloud?.baseRevision === revision && !window.__cpOnlineCloudBusy, pairedRevision);
  await lateReader.evaluate(() => { window.cpWebProbeRemoteRevision = undefined; });
  const withLateEntry = structuredClone(inboundRow.snapshot);
  const updatedRoster = withLateEntry.data.tournaments['Browser workflow test'];
  updatedRoster.pairings.engine.needsResort = true;
  const lateEntry = { ...updatedRoster.players[0], name: 'Cloud Late Entry', localKey: 'local:cloud-late-entry', joinedFromRound: 2 };
  delete lateEntry.pairingNumber;
  updatedRoster.players.push(lateEntry);
  const lateRevision = advanceCloudFixture(inboundRow, withLateEntry);
  await lateReader.reload();
  await lateReader.bringToFront();
  await lateReader.waitForFunction(revision => getCurrentTournament()?.cloud?.baseRevision === revision &&
    getCurrentTournament().players.some(player => player.name === 'Cloud Late Entry'), lateRevision, { timeout: 20000 });
  const receivedRoster = await lateReader.evaluate(() => ({
    numbers: getCurrentTournament().players.map(player => player.pairingNumber),
    boards: getCurrentTournament().pairings.liveBoards['1']
  }));
  assert.deepEqual(receivedRoster.numbers, [...pairedTournament.players.map(player => player.pairingNumber), updatedRoster.players.length]);
  assert.deepEqual(receivedRoster.boards, pairedTournament.pairings.liveBoards['1']);
  await lateReader.close();

  console.log('Full Google-only Web workspace smoke suite passed.');
  }
} finally {
  await browser.close();
}
