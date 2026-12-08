import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { applyTournamentOperations } from '../../../src/cloud/workspaceMutations.js';

const [url, modules, executablePath] = process.argv.slice(2);
const playwright = createRequire(`${modules}/package.json`)('playwright-core');
const browserName = process.env.CP_SAVE_BROWSER || 'chromium';
assert.ok(['chromium', 'firefox', 'webkit'].includes(browserName));
const browserType = playwright[browserName];
await Promise.all(['.', 'workspace.html'].map(async pagePath => {
  const markup = await (await fetch(new URL(pagePath, url))).text();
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
const desktopProfile = mkdtempSync(join(tmpdir(), 'cp-workspace-profile-'));
const launchDesktop = () => browserType.launchPersistentContext(desktopProfile, {
  executablePath, viewport: { width: 1440, height: 920 }
});
let desktop;
const screenshotDir = process.env.CP_AUDIT_SCREENSHOT_DIR || '';
if (screenshotDir) mkdirSync(screenshotDir, { recursive: true });
async function snap(page, name) {
  if (!screenshotDir) return;
  await page.screenshot({ path: join(screenshotDir, `${name}.png`) });
}

const origin = new URL(url).origin;
const userA = { id: 'usr_smoke_a', email: 'a@example.com', name: 'Smoke Org A', organizerId: 'org_smoke_a' };
const userB = { id: 'usr_smoke_b', email: 'b@example.com', name: 'Smoke Org B', organizerId: 'org_smoke_b' };
const rows = new Map();
const hubRows = new Map();
let activeAuthUser = userA;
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

async function installCloudFixture(page, expectedUser = userA, { authenticated = true, sameOrigin = false } = {}) {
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
      if (!isAuthed) return reply({ ok: true, authenticated: false, user: null });
      return reply({ ok: true, authenticated: true, user: activeAuthUser, organizer: { id: activeAuthUser.organizerId, displayName: activeAuthUser.name } });
    }
    if (path === '/api/auth/logout' && method === 'POST') {
      isAuthed = false;
      return reply({ ok: true });
    }

    const expectedOrg = (await request.allHeaders())['x-expected-organizer'];
    if (expectedOrg !== expectedUser.organizerId) {
      return reply({ ok: false, error: 'session_expired' }, 401);
    }

    if (path === '/api/v1/cloud/workspace') {
      return reply({ ok: true, organizer: { id: expectedUser.organizerId, displayName: expectedUser.name }, storage: { tournamentCount: rows.size, revisionCount: rows.size } });
    }
    if (path === '/api/v1/cloud/settings') {
      return reply({ ok: true, revision: 0, settings: null });
    }
    if (path === '/api/v1/cloud/tournaments') {
      if (method === 'GET') return reply({ ok: true, tournaments: [...rows.values()].filter(r => r.owner === expectedOrg).map(r => r.tournament) });
      if (method === 'POST') {
        const { name, localKey } = request.postDataJSON();
        const existing = [...rows.values()].find(row => row.owner === expectedOrg && row.tournament.localKey === localKey);
        if (existing) return reply({ ok: true, tournament: existing.tournament });
        const id = `cloud_${String(rows.size + 1).padStart(32, '0')}`;
        const tournament = { id, name, localKey, revision: 0, updatedAt: new Date().toISOString() };
        rows.set(id, { owner: expectedOrg, tournament, snapshot: null, revisions: [], history: new Map(), receipts: new Map() });
        return reply({ ok: true, tournament }, 201);
      }
    }

    const mutation = /^\/api\/v1\/cloud\/tournaments\/([^/]+)\/mutations$/.exec(path);
    if (method === 'POST' && mutation) {
      const row = rows.get(mutation[1]);
      if (!row || row.owner !== expectedOrg) return reply({ error: 'not_found' }, 404);
      const body = request.postDataJSON();
      const receipt = row.receipts.get(body.mutationId);
      if (receipt) {
        assert.deepEqual(body, receipt.body);
        return reply({ ok: true, mutationId: body.mutationId, tournamentId: row.tournament.id, revision: receipt.revision });
      }
      if (row.unconfirmedWrites) return reply({ error: 'temporarily_unavailable' }, 503);
      let snapshot = body.initialSnapshot;
      if (!snapshot) {
        const base = row.history.get(body.baseRevision);
        if (!base) return reply({ error: 'invalid_mutation_base' }, 409);
        const result = applyTournamentOperations(tournament(row.snapshot), tournament(base), body.operations);
        if (!result.tournament) return reply({
          error: result.code, path: result.path, message: `Edit could not be applied. Field: ${result.path}`
        }, 409);
        snapshot = structuredClone(row.snapshot);
        const name = result.tournament.name || snapshot.data.currentTournament;
        snapshot.currentTournament = snapshot.data.currentTournament = name;
        snapshot.data.tournaments = { [name]: result.tournament };
      }
      const revision = advanceCloudFixture(row, snapshot);
      row.receipts.set(body.mutationId, { body, revision });
      if (row.loseNextAck) {
        row.loseNextAck = false;
        row.lostAcks = (row.lostAcks || 0) + 1;
        return route.abort();
      }
      return reply({ ok: true, mutationId: body.mutationId, tournamentId: row.tournament.id, revision }, 201);
    }

    const arbiterMatch = /^\/api\/v1\/cloud\/tournaments\/([^/]+)\/arbiter-access$/.exec(path);
    if (arbiterMatch) {
      if (method === 'GET') return reply({ ok: true, grant: arbiterGrant, sessions: [], pendingResults: 0 });
      if (method === 'POST') {
        arbiterGrant = { id: 'arb-grant:smoke', createdAt: new Date().toISOString(), lastUsedAt: null };
        return reply({ ok: true, grant: arbiterGrant, sessions: [], pendingResults: 0, accessUrl: 'https://web.chess-publisher.org/?arbiter=arb_smoke_code_1234567890' });
      }
      if (method === 'DELETE') {
        arbiterGrant = null;
        return reply({ ok: true, revoked: true, tournamentId: arbiterMatch[1] });
      }
    }

    const revMatch = /^\/api\/v1\/cloud\/tournaments\/([^/]+)\/revisions$/.exec(path);
    if (revMatch && method === 'GET') {
      const row = rows.get(revMatch[1]);
      return reply({ ok: true, tournament: row?.tournament, revisions: row?.revisions || [] });
    }

    const historical = /^\/api\/v1\/cloud\/tournaments\/([^/]+)\/revisions\/(\d+)$/.exec(path);
    if (historical && method === 'GET') {
      const row = rows.get(historical[1]);
      const snapshot = row?.history?.get(Number(historical[2]));
      return snapshot ? reply({ ok: true, snapshot, tournament: { ...row.tournament, revision: Number(historical[2]) } }) : reply({ error: 'not_found' }, 404);
    }
    const match = /^\/api\/v1\/cloud\/tournaments\/([^/]+)(?:\/(snapshot))?$/.exec(path);
    if (match) {
      const row = rows.get(match[1]);
      if (!row || row.owner !== expectedOrg || (method === 'GET' && match[2] && !row.snapshot)) return reply({ error: 'not_found' }, 404);
      if (method === 'GET') {
        if (match[2]) {
          row.snapshotReads = (row.snapshotReads || 0) + 1;
          return reply({ ok: true, snapshot: row.snapshot, tournament: row.tournament });
        }
        row.metadataReads = (row.metadataReads || 0) + 1;
        return reply({ ok: true, tournament: row.tournament });
      }
      if (method === 'PUT') throw new Error('The Web client attempted a complete snapshot upload.');
    }

    if (path === '/api/v1/organizer/tournaments') {
      if (method === 'GET') return reply({ ok: true, organizer: { id: expectedUser.organizerId }, tournaments: [...hubRows.values()] });
      if (method === 'POST') {
        const body = request.postDataJSON();
        const rec = { id: 'hub_smoke1', publicSlug: 'smoke-open', publicPageUrl: 'https://chess-publisher.org/tournaments?id=smoke-open', revision: 0, name: body.name, isPublic: true, deleted: false, manageToken: 'mg_smoke_1' };
        hubRows.set(rec.id, rec);
        return reply({ ok: true, tournament: rec }, 201);
      }
    }
    const pubSnap = /^\/api\/v1\/organizer\/tournaments\/([^/]+)\/snapshot$/.exec(path);
    if (pubSnap && method === 'PUT') {
      const rec = hubRows.get(pubSnap[1]);
      if (rec) rec.revision += 1;
      return reply({ ok: true, revision: rec?.revision || 1, checksum: 'sha256-smoke' });
    }
    return reply({ ok: true, settings: null });
  };
  await page.route('https://api.chess-publisher.org/**', handleApiRoute);
  await page.route('https://chess-publisher-hub-api-beta.kyamranbilyal.workers.dev/**', handleApiRoute);
  if (sameOrigin) {
    await page.route(`${origin}/api/**`, handleApiRoute);
    await page.addInitScript(apiOrigin => { window.CP_API_BASE = apiOrigin; }, origin);
  }
}

const tournament = snapshot => snapshot?.data?.tournaments?.[snapshot?.data?.currentTournament];

function advanceCloudFixture(row, snapshot) {
  const revision = row.tournament.revision + 1;
  row.snapshot = snapshot;
  row.tournament = { ...row.tournament, revision, updatedAt: new Date().toISOString() };
  row.history.set(revision, structuredClone(snapshot));
  row.committedAt = performance.now();
  return revision;
}

async function downloadTournamentCopy(page) {
  await page.locator('#fileMenuRoot > .menu-button').click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#fileMenu button[onclick^="fileSaveAsTournament"]').click()
  ]);
  const filename = download.suggestedFilename();
  const allowedNames = browserName === 'webkit'
    ? ['Browser workflow test.json', 'Browser_workflow_test.json']
    : ['Browser workflow test.json'];
  assert.ok(allowedNames.includes(filename), 'Unexpected download filename: ' + filename);
  assert.equal(await download.failure(), null);
  const buffer = readFileSync(await download.path());
  const backup = JSON.parse(buffer);
  assert.equal(backup.currentTournament, 'Browser workflow test');
  assert.equal(backup.telegramGlobal?.token, undefined);
  assert.equal(await page.evaluate(() => cpNativeTournamentFileHandle), null);
  return { filename, buffer, backup };
}

async function crossBrowserSaveOnly() {
  const page = await browser.newPage({ viewport: { width: 1440, height: 920 }, acceptDownloads: true, serviceWorkers: 'block' });
  const browserErrors = [];
  page.on('pageerror', error => browserErrors.push(error.message));
  page.on('requestfailed', request => {
    const target = new URL(request.url());
    if (target.pathname.startsWith('/api/')) browserErrors.push(`${request.method()} ${target.pathname}: ${request.failure()?.errorText}`);
  });
  await page.bringToFront();
  // Match the isolated stage. WebKit's cross-origin fixture requests may reach
  // the real API instead of Playwright's interception, with no organizer cookie.
  await installCloudFixture(page, userA, { sameOrigin: true });
  await seedGoogleCookieSession(page, userA);
  await page.goto(new URL('workspace.html', url).href);
  await page.locator('#firstTournamentName').waitFor();
  await page.locator('#firstTournamentName').fill('Browser workflow test');
  await page.locator('#cpNewTournamentCreateBtn').click();
  await page.locator('#main').waitFor();
  assert.equal(await page.locator('#mainTournamentSelect').inputValue(), 'Browser workflow test');
  await page.waitForFunction(() => getCurrentTournament()?.cloud?.baseRevision > 0).catch(async error => {
    console.error('First Cloud revision was not confirmed', await page.evaluate(() => ({
      online: navigator.onLine, visibility: document.visibilityState,
      status: document.getElementById('cpWebCloudSaveStatus')?.textContent,
      details: document.getElementById('cpWebRecoveryStatus')?.textContent,
      pending: window.cpWebStorage?.keys('workspace-mutation:').length
    })), 'fixture revisions', [...rows.values()].map(row => row.tournament.revision), browserErrors);
    throw error;
  });
  await page.locator('#cpWebCloudSaveStatus').filter({ hasText: 'All changes saved' }).waitFor();
  await page.locator('#tabRegistration').click();
  await page.locator('#registration.active').waitFor();
  const disclosure = page.locator('.cp-reg-manual-collapse-btn');
  await disclosure.waitFor();
  if (await disclosure.getAttribute('aria-expanded') === 'false') await disclosure.click();
  await page.locator('#manualName').waitFor().catch(async error => {
    console.error('Manual registration form state', await disclosure.getAttribute('aria-expanded'),
      await page.locator('#registration').getAttribute('class'));
    throw error;
  });
  const names = ['Alpha One', 'Beta Two', 'Gamma Three', 'Delta Four'];
  for (const name of names) {
    await page.locator('#manualName').fill(name);
    await page.locator('#manualAddPlayerBtn').click();
    await page.waitForFunction(expected => getCurrentTournament().players.some(player => player.name === expected), name);
    await page.evaluate(() => cpFlushPersistence());
  }
  await page.evaluate(() => window.cpWebFlushAutosave());
  assert.equal(await page.evaluate(() => typeof window.showSaveFilePicker), 'undefined');
  const [row] = rows.values();
  assert.deepEqual(tournament(row.snapshot).players.map(player => player.name).sort(), names.toSorted());
  const { filename, buffer, backup } = await downloadTournamentCopy(page);
  assert.equal(tournament(backup).cloud.cloudTournamentId, row.tournament.id);
  assert.deepEqual(tournament(backup).players.map(player => player.name).sort(), names.toSorted());

  await page.reload();
  await page.waitForFunction(() => getCurrentTournament()?.players?.length === 4);
  await page.locator('#tabRegistration').click();
  if (await disclosure.getAttribute('aria-expanded') === 'false') await disclosure.click();
  await page.locator('#manualName').fill('Unsubmitted browser entry');
  const newer = structuredClone(row.snapshot);
  tournament(newer).players.push({ name: 'Cloud later registration', localKey: 'cloud-later-entry', pairingNumber: 5 });
  const revision = advanceCloudFixture(row, newer);
  await page.locator('#registeredBody').getByText('Cloud later registration', { exact: true }).waitFor({ timeout: 5000 });
  assert.deepEqual(await page.locator('#manualName').evaluate(input => [
    document.activeElement === input, input.value
  ]), [true, 'Unsubmitted browser entry']);
  await page.locator('#fileMenuRoot > .menu-button').click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('#fileMenu button[onclick^="fileOpenTournament"]').click()
  ]);
  await chooser.setFiles({ name: filename, mimeType: 'application/json', buffer });
  const recovery = await page.waitForFunction(() => {
    const key = window.cpWebStorage.keys('workspace-import-recovery:').at(-1);
    return key && JSON.parse(window.cpWebStorage.getItem(key));
  });
  assert.deepEqual(await recovery.jsonValue(), backup);
  await page.waitForFunction(expected => getCurrentTournament()?.cloud?.baseRevision === expected &&
    getCurrentTournament().players.some(player => player.name === 'Cloud later registration'), revision);
  await page.evaluate(() => window.cpWebFlushAutosave());
  assert.deepEqual(row.snapshot, newer);
  assert.equal(row.tournament.revision, revision);
  assert.equal(await page.evaluate(() => cpNativeTournamentFileHandle), null);
  await page.close();
  console.log(browserName + ': Open roster refreshes while editing, Save As downloads a backup, and opening that backup retrieves the latest Cloud revision.');
}

async function fullCloudSmoke() {
  // 1. Verify login page has no manual token entry and unauthenticated workspace redirects to ./
  const unauthPage = await browser.newPage();
  await installCloudFixture(unauthPage, userA, { authenticated: false });
  await unauthPage.goto(new URL('workspace.html', url).href);
  await unauthPage.getByRole('heading', { name: 'Chess-Publisher Web' }).waitFor();
  assert.equal(await unauthPage.locator('#legacy-token-details, #organizer-token').count(), 0);
  await unauthPage.close();

  // 2. Boot Google-authenticated workspace
  desktop = await launchDesktop();
  let page = desktop.pages()[0];
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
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
    for (const [menuId, commandCount] of [['fileMenu', 12], ['pairingsMenu', 13]]) {
      const button = page.locator(`#${menuId}Root > .menu-button`);
      await button.click();
      const menu = page.locator(`#${menuId}`);
      await menu.waitFor();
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

  // Verify both explicit export paths without starting a managed file session.
  await page.evaluate(() => {
    window.cpSmokePickerDescriptor = Object.getOwnPropertyDescriptor(window, 'showSaveFilePicker');
    Object.defineProperty(window, 'showSaveFilePicker', { configurable: true, value: undefined });
  });
  try {
    const { backup } = await downloadTournamentCopy(page);
    assert.equal(tournament(backup).players.length, 4);
    await page.evaluate(() => {
      Object.defineProperty(window, 'showSaveFilePicker', { configurable: true, value: async () => ({
        name: 'Browser workflow test.json',
        createWritable: async () => ({
          write: async contents => { window.cpSmokeSavedCopy = JSON.parse(contents); },
          close: async () => {}
        })
      }) });
    });
    await page.locator('#fileMenuRoot > .menu-button').click();
    await page.locator('#fileMenu button[onclick^="fileSaveAsTournament"]').click();
    const savedCopy = await page.waitForFunction(() => !cpTournamentScopedOperationBusy && window.cpSmokeSavedCopy);
    assert.equal(tournament(await savedCopy.jsonValue()).players.length, 4);
    assert.equal(await page.evaluate(() => cpNativeTournamentFileHandle), null);
  } finally {
    await page.evaluate(() => {
      if (window.cpSmokePickerDescriptor) Object.defineProperty(window, 'showSaveFilePicker', window.cpSmokePickerDescriptor);
      else delete window.showSaveFilePicker;
      delete window.cpSmokePickerDescriptor;
      delete window.cpSmokeSavedCopy;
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
  await page.locator('#btnGenerateGacrux').click({ timeout: 8000 }).catch(async error => {
    console.error('Pairing setup state', await page.evaluate(() => ({
      status: document.getElementById('cpWebCloudSaveStatus').textContent,
      draft: document.getElementById('cpWebRecoveryStatus').textContent,
      engine: getCurrentTournament().pairings.engine, players: getCurrentTournament().players.map(player => player.name),
      busy: window.__cpOnlineCloudBusy
    })), errors);
    throw error;
  });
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
      const polish = await page.evaluate(() => getComputedStyle(document.getElementById('appWindow')).getPropertyValue('--cp-mobile-ui-polish').trim());
      assert.equal(polish, phone ? '1' : '', `${vp.width}px mobile styling must not leak into desktop`);
      if (phone) {
        const tabHeight = await page.locator(`#${tabId}`).evaluate(el => el.getBoundingClientRect().height);
        assert.ok(tabHeight >= 44, `${vp.width}px ${tabId} touch target is too small: ${tabHeight}`);
        if (pageId === 'pairings') {
          const heights = await page.locator('#pairings aside.result-palette .result-main-action').evaluateAll(nodes =>
            nodes.filter(el => el.getClientRects().length).map(el => el.getBoundingClientRect().height));
          assert.ok(heights.length >= 3 && heights.every(h => h >= 52), 'Primary mobile score targets must be at least 52px');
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
      if (pageId === 'registration') await snap(page, `registration-visual-${vp.width}`);
    }
  }

  await page.setViewportSize({ width: 1440, height: 920 });
  await page.locator('#tabMain').click();
  assert.equal(await page.locator('#autosaveToggle, #pairingsDownloadWebResultsBtn, #cloudConflictResolverDialog').count(), 0);
  const original = [...rows.values()][0];
  const id = original.tournament.id;
  await page.waitForFunction(() => getCurrentTournament()?.cloud?.baseRevision > 0);
  await page.evaluate(() => window.cpWebFlushAutosave());

  async function openDevice(user = userA, { mobile = false, stale } = {}) {
    const target = await browser.newPage({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 920 }, isMobile: mobile, hasTouch: mobile });
    await installCloudFixture(target, user);
    await seedGoogleCookieSession(target, user);
    if (stale) await target.addInitScript(({ row, scope }) => {
      localStorage.setItem(`cp-desktop-web:${scope}:workspace-confirmed:${row.tournament.id}`, JSON.stringify(row));
      localStorage.setItem(`cp-desktop-web:${scope}:workspace-selected`, row.tournament.id);
    }, { row: stale, scope: sha256Hex(user.organizerId) });
    await target.goto(new URL(`workspace.html?cloudTournamentId=${id}`, url).href);
    if (user === userA) await target.waitForFunction(cloudId => getCurrentTournament()?.cloud?.cloudTournamentId === cloudId, id);
    return target;
  }

  async function register(target, name, flush = true) {
    await target.locator('#tabRegistration').click();
    const disclosure = target.locator('.cp-reg-manual-collapse-btn');
    if (await disclosure.count() && await disclosure.getAttribute('aria-expanded') === 'false') await disclosure.click();
    await target.locator('#manualName').fill(name);
    await target.locator('#manualAddPlayerBtn').click();
    await target.waitForFunction(expected => window.getCurrentTournament?.()?.players?.some(player => player.name === expected), name, { timeout: 12000 }).catch(async error => {
      console.error('Roster did not reach browser', name, await target.evaluate(() => ({
        visible: document.visibilityState,
        focus: document.activeElement?.id,
        revision: window.getCurrentTournament?.()?.cloud?.baseRevision,
        players: window.getCurrentTournament?.()?.players.map(player => player.name),
        recovery: document.getElementById('cpWebRecoveryStatus')?.textContent,
        jobs: window.cpWebStorage?.keys('workspace-mutation:')
      })), tournament(original.snapshot).players.map(player => player.name));
      throw error;
    });
    // These registrations all follow Round 1. The workspace shows the notice
    // only after it has persisted the local checkpoint, which can finish after
    // the player is already visible in the in-memory roster.
    const notice = target.locator('#appMessageModal').filter({ hasText: `${name} was added as a Late Entry` });
    await notice.getByRole('button', { name: 'OK', exact: true }).click({ timeout: 12000 }).catch(async error => {
      console.error('Late entry notice did not appear', name, await target.locator('#appMessageText').textContent());
      throw error;
    });
    await target.evaluate(() => cpFlushPersistence());
    if (flush) await target.evaluate(() => window.cpWebFlushAutosave());
  }

  const outdated = { ...original, snapshot: structuredClone(original.history.get(1)), tournament: { ...original.tournament, revision: 1 } };
  const phone = await openDevice(userA, { mobile: true, stale: outdated });
  const expectPlayer = async (target, name) => {
    await target.bringToFront();
    await target.waitForFunction(expected => window.getCurrentTournament?.()?.players?.some(player => player.name === expected), name, { timeout: 12000 }).catch(async error => {
      console.error('Roster did not reach browser', name, await target.evaluate(() => ({
        path: location.pathname,
        session: !!sessionStorage.getItem('cp.desktop-web.session'),
        visible: document.visibilityState,
        focus: document.activeElement?.id,
        revision: window.getCurrentTournament?.()?.cloud?.baseRevision,
        players: window.getCurrentTournament?.()?.players.map(player => player.name),
        recovery: document.getElementById('cpWebRecoveryStatus')?.textContent,
        jobs: window.cpWebStorage?.keys('workspace-mutation:')
      })), tournament(original.snapshot).players.map(player => player.name));
      throw error;
    });
  };
  await expectPlayer(phone, 'Alpha One');
  const playerIds = tournament(original.snapshot).players.map(player => player.localKey);
  await phone.locator('#tabRegistration').click();
  const phoneForm = phone.locator('.cp-reg-manual-collapse-btn[aria-expanded="false"]');
  if (await phoneForm.count()) await phoneForm.click();
  await phone.locator('#manualName').fill('Unsubmitted phone entry');
  await phone.locator('#manualName').evaluate(input => input.setSelectionRange(3, 10));

  async function expectLiveRegistration(sender, receiver, name, { display = false } = {}) {
    assert.equal(await receiver.evaluate(() => document.visibilityState), 'visible');
    // Keep both devices in their current foreground state. A reload or calling
    // bringToFront on the receiver here would hide a stalled automatic refresh.
    const changed = receiver.waitForFunction(({ name, display }) => display
      ? document.getElementById('registeredBody').textContent.includes(name)
      : getCurrentTournament()?.players.some(player => player.name === name), { name, display }, { timeout: 5000 })
      .then(() => performance.now());
    const [displayed] = await Promise.all([changed, register(sender, name, false)]);
    const elapsed = displayed - original.committedAt;
    assert.ok(elapsed < 2500, `${name} took ${elapsed.toFixed(0)}ms to appear on the receiving device.`);
    console.log(`${name} arrived on the open receiving device ${Math.round(elapsed)}ms after commit.`);
  }

  await expectLiveRegistration(page, phone, 'Desktop Added', { display: true });
  assert.deepEqual(await phone.locator('#manualName').evaluate(input => [
    document.activeElement === input, input.value, input.selectionStart, input.selectionEnd
  ]), [true, 'Unsubmitted phone entry', 3, 10]);

  await page.locator('#tabMain').click();
  await page.locator('#city').fill('Locally edited venue');
  await page.evaluate(() => window.cpWebFlushAutosave());
  await page.locator('#city').evaluate(input => input.setSelectionRange(2, 7));
  await expectLiveRegistration(phone, page, 'Phone Added');
  assert.deepEqual(await page.locator('#city').evaluate(input => [
    document.activeElement === input, input.value, input.selectionStart, input.selectionEnd
  ]), [true, 'Locally edited venue', 2, 7]);

  // Capture both registrations against the same cloud revision, then reconnect.
  await Promise.all([page.context().setOffline(true), phone.context().setOffline(true)]);
  await Promise.all([register(page, 'Concurrent Desktop', false), register(phone, 'Concurrent Phone', false)]);
  await Promise.all([page.context().setOffline(false), phone.context().setOffline(false)]);
  await expectPlayer(page, 'Concurrent Phone');
  await expectPlayer(phone, 'Concurrent Desktop');
  const serverNumbers = tournament(original.snapshot).players.map(player => [player.name, player.pairingNumber]);
  assert.equal(new Set(serverNumbers.map(([, number]) => number)).size, serverNumbers.length, JSON.stringify(serverNumbers));
  assert.deepEqual(tournament(original.snapshot).players.slice(0, playerIds.length).map(player => player.localKey), playerIds);

  function result(target, board, score) {
    return target.evaluate(({ board, score }) => {
      getCurrentTournament().pairings.liveBoards['1'][board].result = score;
      saveData();
    }, { board, score });
  }
  await Promise.all([page.context().setOffline(true), phone.context().setOffline(true)]);
  await Promise.all([result(page, 0, '1 - 0'), result(phone, 1, '0 - 1')]);
  await page.context().setOffline(false);
  await phone.context().setOffline(false);
  await phone.waitForFunction(() => getCurrentTournament().pairings.liveBoards['1'][0].result === '1 - 0');
  await page.waitForFunction(() => getCurrentTournament().pairings.liveBoards['1'][1].result === '0 - 1');

  await Promise.all([page.context().setOffline(true), phone.context().setOffline(true)]);
  await Promise.all([result(page, 0, '½ - ½'), result(phone, 0, '0 - 1')]);
  await page.context().setOffline(false);
  await page.evaluate(() => window.cpWebFlushAutosave());
  await phone.context().setOffline(false);
  await phone.locator('#cpWebRecoveryStatus').filter({ hasText: /saved as a browser recovery draft/ }).waitFor();
  assert.equal(tournament(original.snapshot).pairings.liveBoards['1'][0].result, '½ - ½');
  assert.equal(await phone.locator('#cloudConflictResolverDialog').count(), 0);

  original.loseNextAck = true;
  await register(page, 'Lost Reply', false);
  await page.waitForFunction(() => getCurrentTournament().players.some(player => player.name === 'Lost Reply'));
  await page.locator('#cpWebCloudSaveStatus').filter({ hasText: 'All changes saved' }).waitFor();
  assert.equal(original.lostAcks, 1);
  assert.equal(tournament(original.snapshot).players.filter(player => player.name === 'Lost Reply').length, 1);

  await page.context().setOffline(true);
  await register(page, 'Restart Pending', false);
  await desktop.close();
  desktop = await launchDesktop();
  // Keep the durable browser profile, but start a clean tab. Chromium may
  // restore an older tab and navigate before the test installs its API routes.
  for (const restored of desktop.pages()) await restored.close();
  const reopened = await desktop.newPage();
  reopened.on('pageerror', error => errors.push(error.message));
  await installCloudFixture(reopened, userA);
  await seedGoogleCookieSession(reopened, userA);
  await reopened.goto(new URL(`workspace.html?cloudTournamentId=${id}`, url).href);
  await reopened.bringToFront();
  await expectPlayer(reopened, 'Restart Pending');
  page = reopened;

  const guestCommit = structuredClone(original.snapshot);
  tournament(guestCommit).pairings.liveBoards['1'][1].result = '½ - ½';
  advanceCloudFixture(original, guestCommit);
  await page.bringToFront();
  await page.waitForFunction(() => getCurrentTournament().pairings.liveBoards['1'][1].result === '½ - ½');
  await phone.close();
  assert.equal(await page.evaluate(() => getCurrentTournament().cloud.cloudTournamentId), id);
  console.log('Cloud-first Chromium desktop/mobile contexts passed registration, offline replay, results and receipt checks.');

  // Reload the installed shell with its service worker and keep the recovery
  // journal across activation of a new worker script URL.
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.evaluate(async () => {
    await caches.open('chess-publisher-workspace-obsolete-fixture');
    await navigator.serviceWorker.register('./sw.js?acceptance-update=1', { scope: './', updateViaCache: 'none' });
  });
  await page.waitForFunction(async () => !(await caches.keys()).includes('chess-publisher-workspace-obsolete-fixture'));
  await page.reload();
  await expectPlayer(page, 'Restart Pending');
  assert.equal(await page.evaluate(() => getCurrentTournament().cloud.cloudTournamentId), id);

  // The fake Chess-Results transport is limited to this browser. Check both the
  // private checkpoint before GETKEY and the recorded receipt after upload.
  const sentPublications = [];
  await page.exposeFunction('recordPublicationRequest', request => {
    sentPublications.push({
      ...request,
      cloudPlayers: tournament(original.snapshot).players.length,
      cloudTnr: tournament(original.snapshot).chessResults.key
    });
  });
  await page.locator('#tabMain').click();
  await page.evaluate(() => {
    setVal('city', 'Synthetic publication venue');
    setVal('startDate', '2026-12-13T10:00');
    setVal('endDate', '2026-12-13T17:00');
    setVal('tournamentType', 'test');
    window.chessResultsLocalJson = async (path, body) => {
      const xml = body.xml && new DOMParser().parseFromString(body.xml, 'application/xml');
      await window.recordPublicationRequest({ path, key: body.key, players: xml?.querySelectorAll('players player').length });
      return path.endsWith('/create') ? { key: '123456789' } : { ok: true };
    };
  });
  original.unconfirmedWrites = true;
  await page.evaluate(() => publishChessResultsTournament());
  assert.equal(sentPublications.length, 0, 'Unconfirmed private edits must block publication.');
  original.unconfirmedWrites = false;
  await page.evaluate(() => publishChessResultsTournament());
  assert.deepEqual(sentPublications.map(call => call.path), ['/chessresults/create', '/chessresults/publish'],
    await page.locator('#crXmlActionMessage').textContent());
  assert.equal(sentPublications[1].cloudTnr, '123456789');
  assert.equal(sentPublications[1].players, sentPublications[1].cloudPlayers);
  assert.equal(tournament(original.snapshot).chessResults.publishCount, 1);
  await page.evaluate(() => {
    const current = getCurrentTournament();
    current.chessResults.key = '';
    current.players[0].rating = 1825;
    return publishChessResultsTournament();
  });
  assert.equal(sentPublications.length, 3);
  assert.equal(sentPublications[2].key, '123456789');
  assert.equal(tournament(original.snapshot).players[0].rating, 1825);
  console.log('Installed shell refreshed and intercepted Chess-Results publication retained the confirmed TNR.');

  // Public Hub relocated controls in Other / Export + Guest Arbiter Access modal
  await page.locator('#tabExport').click();
  await page.locator('#cpWsHubPublishBtn').click();
  await page.locator('#cpWsHubStatusPill').filter({ hasText: /Published/ }).waitFor({ timeout: 10000 });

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

  // Recent Tournaments must retrieve the account's latest revision by
  // cloud ID, even when a browser has previously displayed the tournament.
  const secondId = 'cloud_second_synthetic_event';
  const secondName = 'Second synthetic workspace event';
  const secondModel = structuredClone(tournament(original.snapshot));
  secondModel.name = secondName;
  secondModel.cloud = { internalId: 'second-synthetic-id' };
  const secondSnapshot = {
    currentTournament: secondName,
    cloudWorkspace: { internalId: 'second-synthetic-id' },
    data: { currentTournament: secondName, tournaments: { [secondName]: secondModel } }
  };
  rows.set(secondId, {
    owner: userA.organizerId, snapshot: secondSnapshot, revisions: [], history: new Map([[1, secondSnapshot]]),
    tournament: { id: secondId, name: secondName, localKey: 'second-synthetic-id', revision: 1 }
  });
  async function openRecent(name, expectedId) {
    await page.evaluate(() => fileOpenRecent());
    await page.locator('.tournament-file-row').filter({ hasText: name }).dblclick();
    await page.waitForFunction(expected => getCurrentTournament()?.cloud?.cloudTournamentId === expected, expectedId);
  }
  await openRecent(secondName, secondId);
  const updatedFirst = structuredClone(original.snapshot);
  tournament(updatedFirst).settings.city = 'Changed outside this tab';
  const newer = advanceCloudFixture(original, updatedFirst);
  await openRecent(original.tournament.name, id);
  assert.equal(await page.evaluate(() => getCurrentTournament().cloud.baseRevision), newer);
  assert.equal(await page.evaluate(() => getCurrentTournament().settings.city), 'Changed outside this tab');

  await page.evaluate(() => window.cpWebFlushAutosave());
  await page.waitForTimeout(600);
  const reads = [original.snapshotReads, original.metadataReads];
  await page.waitForTimeout(3200);
  assert.equal(original.snapshotReads, reads[0], 'An unchanged workspace needs only revision metadata.');
  assert.ok(original.metadataReads > (reads[1] || 0));

  // A stale full backup with the active cloud identity is only recovery data.
  await page.evaluate(() => window.cpWebFlushAutosave());
  const beforeBackup = structuredClone(original.snapshot);
  const staleBackup = structuredClone(beforeBackup);
  const staleModel = staleBackup.data.tournaments[staleBackup.data.currentTournament];
  staleModel.players = [];
  staleModel.cloud = { cloudTournamentId: id, internalId: original.tournament.localKey };
  await page.locator('#backupInput').setInputFiles({
    name: 'stale-workspace-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(staleBackup))
  });
  const retained = await page.waitForFunction(() => {
    const key = window.cpWebStorage.keys('workspace-import-recovery:').at(-1);
    return key ? JSON.parse(window.cpWebStorage.getItem(key)) : false;
  });
  assert.deepEqual(await retained.jsonValue(), staleBackup);
  await page.evaluate(() => window.cpWebFlushAutosave());
  assert.deepEqual(original.snapshot, beforeBackup);
  assert.equal(await page.evaluate(() => getCurrentTournament().players.length),
    tournament(beforeBackup).players.length);

  // Sign out
  await page.locator('#cpDesktopWebUserBtn').click();
  await page.locator('#cpDesktopWebSignOut').click();
  await page.getByRole('heading', { name: 'Chess-Publisher Web' }).waitFor();
  assert.deepEqual(await page.evaluate(() => Object.keys(sessionStorage).filter(key => key.startsWith('cp.desktop-web.'))), []);
  assert.deepEqual(errors, []);

  // The account-scoped catalog and deep link both enforce ownership.
  activeAuthUser = userB;
  const other = await openDevice(userB);
  await other.locator('#firstTournamentName').waitFor();
  assert.equal(await other.evaluate(() => getCurrentTournament() ?? null), null);
  assert.equal(await other.evaluate(async () => (await window.cpCloudRefreshList()).length), 0);
  await other.close();
  activeAuthUser = userA;
  const signedInAgain = await openDevice();
  await expectPlayer(signedInAgain, 'Restart Pending');
  await signedInAgain.close();
  console.log('Google-session fixtures passed sign-out, sign-in and account isolation.');
}

try {
  if (process.env.CP_SAVE_BROWSER) await crossBrowserSaveOnly();
  else await fullCloudSmoke();
} finally {
  await desktop?.close();
  await browser.close();
  rmSync(desktopProfile, { recursive: true, force: true });
}
