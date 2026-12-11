import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { mkdirSync, readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createInitialEmptyTournament } from '../../src/data/initialData.ts';

const [modules, executablePath] = process.argv.slice(2);
const { chromium } = createRequire(`${modules}/package.json`)('playwright-core');
const browser = await chromium.launch({ executablePath });
const previewDir = process.env.CP_ARBITER_PREVIEW_DIR;
if (previewDir) mkdirSync(previewDir, { recursive: true });
const web = 'https://chess-publisher.org';
const companion = 'https://web.chess-publisher.org';
const api = 'https://api.chess-publisher.org';
const token = 'ci-legacy-organizer';
const arbiterCode = 'fixture-arbiter-invitation';
const arbiterToken = 'fixture-arbiter-session';
const arbiterSession = { id: 'arbiter-1', name: 'Guest Arbiter' };
const user = { id: 'user-1', organizerId: 'organizer-1', name: 'Test organizer' };
const tournament = { id: 'cloud.example', name: 'Spring Open', localKey: 'test-local', revision: 1 };
const secondUser = { id: 'user-2', organizerId: 'organizer-2', name: 'Second organizer' };
const secondTournament = { id: 'cloud.second', name: 'Autumn Open', localKey: 'test-local', revision: 1 };
const fidePlayer = {
  fideId: 29998888, name: 'Longlastnamewithmanyletters, Alexandra', federation: 'BUL',
  ratingStandard: 1900, ratingRapid: 1800, ratingBlitz: 1700
};
const portalSource = 'deploy/public-site/desktop-web';
const snapshot = { data: { currentTournament: tournament.name, tournaments: {
  [tournament.name]: { ...createInitialEmptyTournament(tournament.name), cloud: { internalId: tournament.localKey } }
} } };

async function configure(context, googleClientId = Promise.resolve('fixture')) {
  let googleSession;
  let logoutFailure;
  let latestArbiterRound = 0;
  let arbiterWhiteName = 'White Player';
  let arbiterRevisionChanges = 0;
  let arbiterReadUnavailable = false;
  let arbiterSessionRejected = false;
  let arbiterConditionalReads = 0;
  let arbiterFullReads = 0;
  let arbiterWriteFailure;
  let arbiterWriteReply;
  const arbiterResults = new Map();
  const arbiterWriteRaces = new Map();
  const arbiterWhiteKeys = new Map();
  const arbiterRoundSizes = new Map();
  const finalizedArbiterRounds = {};
  const savedTournaments = new Map();
  const calls = [];
  await context.route('**/*', route => route.abort());
  await context.route(`${web}/**`, route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({ contentType: 'text/html', body:
      '<header class="site-header"><nav class="nav-shell"></nav></header><script src="/site-auth.js"></script>' });
    if (path === '/site-auth.js') return route.fulfill({ path: 'deploy/public-site/site-auth.js' });
    // This fixture uses the real sign-in page and workspace host. The desktop
    // tournament shell is exercised separately by the public-site browser smoke.
    if (path === '/app/workspace.html') return route.fulfill({ contentType: 'text/html', body:
      '<script src="./auto-save-sync.js"></script><script src="./host.js"></script>' +
      '<nav id="classicMenuBar"></nav><output id="workspace-status"></output>' +
      '<label><input type="checkbox" role="switch" id="autosaveToggle">AutoSave &amp; Sync</label><script src="./autosave.js"></script>' +
      '<script>function setStatus(message) { document.querySelector("#workspace-status").textContent = message; }</script>' });
    if (path === '/app/auto-save-sync.js') return route.fulfill({ path: 'src/cloud/autoSaveSyncStore.js' });
    const files = { '/app/': 'login.html', '/app/login.mjs': 'login.mjs', '/app/login.css': 'login.css', '/app/host.js': 'host.js', '/app/autosave.js': 'autosave.js' };
    return files[path] ? route.fulfill({ path: resolve(portalSource, files[path]) }) : route.abort();
  });
  await context.route(`${companion}/**`, route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === '/') return route.fulfill({ path: 'dist/index.html' });
    if (path === '/api/fide/status') return route.fulfill({ json: { listVersion: 'fixture', recordCount: 160000 } });
    if (path === '/api/fide/search' && url.searchParams.get('q') === String(fidePlayer.fideId)) {
      return route.fulfill({ json: { players: [fidePlayer] } });
    }
    if (/^\/(assets|icons)\/[\w.-]+$/.test(path) || path === '/hub-useful-links-organizer.js') {
      return route.fulfill({ path: resolve('dist', path.slice(1)) });
    }
    return route.abort();
  });
  await context.route('https://accounts.google.com/gsi/client', route => route.fulfill({
    contentType: 'text/javascript',
    body: `window.google = { accounts: { id: {
      initialize(options) { this.callback = options.callback; },
      renderButton(el) {
        const button = document.createElement('button');
        button.textContent = 'Google fixture sign-in';
        button.onclick = () => this.callback({ credential: 'fixture-google-credential' });
        el.append(button);
        const second = document.createElement('button');
        second.textContent = 'Second Google fixture account';
        second.onclick = () => this.callback({ credential: 'fixture-second-credential' });
        el.append(second);
      }
    } } };`
  }));
  await context.route(`${api}/**`, async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const { origin, authorization: bearer, 'x-expected-organizer': expectedOrganizer } = await request.allHeaders();
    const headers = {
      'access-control-allow-origin': origin || web,
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'GET, OPTIONS, POST, PUT',
      'access-control-allow-headers': 'Authorization, Content-Type, X-Expected-Organizer, X-Expected-Revision'
    };
    const reply = (json, status = 200) => route.fulfill({ headers, json, status });
    if (request.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 });
    calls.push({ path, origin, bearer, expectedOrganizer, method: request.method(), body: request.postData() });
    if (path === '/api/v1/fide/search') {
      const q = new URL(request.url()).searchParams.get('q');
      return reply({ ok: true, players: q === String(fidePlayer.fideId) ? [fidePlayer] : [] });
    }
    if (expectedOrganizer && expectedOrganizer !== googleSession?.organizerId) {
      return reply({ ok: false, error: 'organizer_session_changed' }, 401);
    }
    if (path === '/api/auth/me') return reply({ ok: true, authenticated: Boolean(googleSession), user: googleSession || null });
    if (path === '/api/auth/config') return reply({ googleClientId: await googleClientId });
    if (path === '/api/auth/google' && (origin === web || origin === companion)) {
      googleSession = request.postDataJSON().credential === 'fixture-second-credential' ? secondUser : user;
      return reply({ ok: true, user: googleSession });
    }
    if (path === '/api/auth/logout') {
      if (logoutFailure) {
        const { json, status } = logoutFailure;
        logoutFailure = undefined;
        return reply(json, status);
      }
      googleSession = undefined;
      return reply({ ok: true });
    }
    if (path === '/api/v1/arbiter/join') {
      const { accessCode, name, deviceId } = request.postDataJSON();
      if (accessCode !== arbiterCode || name !== arbiterSession.name || !deviceId || bearer) {
        return reply({ ok: false, message: 'Invalid fixture invitation.' }, 400);
      }
      return reply({ ok: true, sessionToken: arbiterToken, session: arbiterSession, tournament });
    }
    if (path === '/api/v1/arbiter/tournament' && bearer === `Bearer ${arbiterToken}`) {
      if (arbiterSessionRejected) return reply({ ok: false, message: 'Fixture session expired' }, 401);
      if (arbiterReadUnavailable) return reply({ ok: false, message: 'Fixture temporarily unavailable' }, 503);
      const params = new URL(request.url()).searchParams;
      const revision = latestArbiterRound + 1 + arbiterRevisionChanges;
      if (params.get('knownTournamentId') === tournament.id && params.get('knownRevision') === String(revision)) {
        arbiterConditionalReads++;
        return reply({ ok: true, session: arbiterSession, unchanged: true, tournament: { id: tournament.id, revision } });
      }
      arbiterFullReads++;
      return reply({ ok: true, session: arbiterSession, tournament: {
        ...tournament, revision, round: String(latestArbiterRound), players: [
          { localKey: 'white', pairingNumber: 1, name: arbiterWhiteName },
          { localKey: 'black', pairingNumber: 2, name: 'Black Player' },
          { localKey: 'long', pairingNumber: 3, name: 'Alexandra Longlastnamewithmanyletters' },
          { localKey: 'replacement', pairingNumber: 4, name: 'Replacement Player' }
        ], pairings: { liveBoards: Object.fromEntries(Array.from({ length: latestArbiterRound }, (_, index) => {
          const round = index + 1;
          const boards = Array.from({ length: arbiterRoundSizes.get(round) }, (_, boardIndex) => {
            const board = boardIndex + 1;
            return {
              board,
              whiteKey: arbiterWhiteKeys.get(`${round}:${board}`) ?? (board === 2 ? 'long' : round % 2 ? 'white' : 'black'),
              blackKey: round % 2 ? 'black' : 'white',
              result: arbiterResults.get(`${round}:${board}`) || '-'
            };
          });
          return [round, boards];
        })), finalizedRounds: finalizedArbiterRounds }
      } });
    }
    if (path === '/api/v1/arbiter/results' && bearer === `Bearer ${arbiterToken}`) {
      const result = request.postDataJSON();
      const key = `${result.round}:${result.board}`;
      if (arbiterWriteFailure === key) {
        arbiterWriteFailure = undefined;
        arbiterReadUnavailable = true;
        return reply({ ok: false, message: 'Fixture temporarily unavailable' }, 503);
      }
      if (arbiterWriteRaces.has(key)) {
        arbiterResults.set(key, arbiterWriteRaces.get(key));
        arbiterWriteRaces.delete(key);
        arbiterRevisionChanges += 1;
      }
      const currentRevision = latestArbiterRound + 1 + arbiterRevisionChanges;
      if (result.baseRevision !== currentRevision) {
        return reply({ ok: false, error: 'cloud_revision_conflict', currentRevision }, 409);
      }
      const submission = { id: 'result-1', tournamentId: tournament.id, ...result };
      const confirmation = { ok: true, revision: currentRevision + 1, submission };
      const replacementReply = arbiterWriteReply?.board === result.board ? arbiterWriteReply : undefined;
      if (!replacementReply || replacementReply.save) {
        arbiterResults.set(key, result.result);
        arbiterRevisionChanges += 1;
      }
      if (!replacementReply) return reply(confirmation);
      arbiterWriteReply = undefined;
      arbiterReadUnavailable = true;
      return reply(replacementReply.respond(confirmation));
    }
    if (!googleSession && bearer !== `Bearer ${token}`) return reply({ error: 'unauthorized' }, 401);
    const organizer = googleSession || user;
    const initial = organizer === secondUser ? secondTournament : tournament;
    const record = savedTournaments.get(initial.id) || { tournament: initial, snapshot };
    const owned = record.tournament;
    if (path.endsWith('/workspace')) return reply({ ok: true, organizer: { id: organizer.organizerId, displayName: organizer.name } });
    if (path.endsWith('/archived')) return reply({ ok: true, tournaments: [] });
    if (path.endsWith('/tournaments')) return reply({ ok: true, tournaments: [owned] });
    if (path.startsWith('/api/v1/cloud/tournaments/') && !path.split('/').includes(owned.id)) {
      return reply({ ok: false, error: 'not_found' }, 404);
    }
    if (path.endsWith('/snapshot')) {
      if (request.method() === 'PUT') {
        const update = request.postDataJSON();
        if (update.baseRevision !== owned.revision) return reply({ ok: false, error: 'cloud_revision_conflict' }, 409);
        const revised = { ...owned, revision: owned.revision + 1 };
        savedTournaments.set(owned.id, { tournament: revised, snapshot: update.snapshot });
        return reply({ ok: true, tournament: revised, revision: revised.revision });
      }
      return reply({ ok: true, ...record });
    }
    return reply({ ok: true, tournament: owned });
  });
  return {
    calls,
    failNextLogout: (json, status) => { logoutFailure = { json, status }; },
    renameArbiterWhite: name => { arbiterWhiteName = name; arbiterRevisionChanges += 1; },
    arbiterReadCounts: () => ({ conditional: arbiterConditionalReads, full: arbiterFullReads }),
    replaceArbiterWhite: (round, board, playerKey) => {
      arbiterWhiteKeys.set(`${round}:${board}`, playerKey);
      arbiterRevisionChanges += 1;
    },
    recordArbiterResult: (round, board, result) => {
      arbiterResults.set(`${round}:${board}`, result);
      arbiterRevisionChanges += 1;
    },
    interleaveArbiterResult: (round, board, result) => {
      arbiterWriteRaces.set(`${round}:${board}`, result);
    },
    failArbiterWrite: (round, board) => { arbiterWriteFailure = `${round}:${board}`; },
    replaceArbiterWriteReply: (board, save, respond) => { arbiterWriteReply = { board, save, respond }; },
    finalizeArbiterRound: round => {
      finalizedArbiterRounds[round] = true;
      arbiterRevisionChanges += 1;
    },
    setArbiterReadUnavailable: value => { arbiterReadUnavailable = value; },
    setArbiterSessionRejected: value => { arbiterSessionRejected = value; },
    publishArbiterRound: (boardCount = 1) => {
      latestArbiterRound += 1;
      arbiterRoundSizes.set(latestArbiterRound, boardCount);
    }
  };
}

// Execute the shipped Desktop download adapter using a result actually emitted
// by the built Companion browser. The queue and storage are isolated fixtures.
async function verifyDesktopDelivery(submitted) {
  const id = tournament.id;
  const name = tournament.name;
  const entry = { ...submitted, id: 'guest-result-1', tournamentId: id,
    updatedAt: '2026-12-03T00:00:00Z' };
  const makeFixture = ({ saveFails = false, wrongPairing = false } = {}) => {
    const event = { cloud: { cloudTournamentId: id }, pairings: {
      liveBoards: { [String(entry.round)]: [{ board: entry.board,
        whiteKey: wrongPairing ? 'different-player' : entry.whiteKey,
        blackKey: entry.blackKey, result: '-' }] }, finalizedRounds: {}
    } };
    let pending = [structuredClone(entry)];
    let persisted, remote;
    const steps = [];
    const window = {
      setInterval: () => 1, setTimeout: () => 1, clearInterval: () => {},
      cpNativeHubSecretGet: async () => token,
      cpCloudPullChanges: async () => { steps.push('pull'); return { ok: true }; },
      cpCloudSyncCurrent: async () => {
        steps.push('sync'); remote = structuredClone(persisted); return { ok: true };
      }
    };
    const fetch = async (url, init) => {
      const path = new URL(url).pathname;
      assert.equal(init.headers.Authorization, 'Bearer ' + token);
      assert.ok(path.startsWith('/api/v1/cloud/tournaments/' + encodeURIComponent(id) + '/'));
      if (path.endsWith('/arbiter-results/ack')) {
        steps.push('ack');
        assert.equal(remote.pairings.liveBoards[String(entry.round)][0].result, entry.result);
        assert.deepEqual(JSON.parse(init.body).submissions, [{ id: entry.id, updatedAt: entry.updatedAt }]);
        pending = []; return new Response(JSON.stringify({ acknowledged: 1 }));
      }
      if (path.endsWith('/arbiter-results')) {
        steps.push('queue'); return new Response(JSON.stringify({ results: pending }));
      }
      if (path.endsWith('/snapshot')) {
        steps.push('verify'); return new Response(JSON.stringify({ snapshot: { data: {
          currentTournament: name, tournaments: { [name]: remote }
        } } }));
      }
      throw new Error('Unexpected Desktop API path: ' + path);
    };
    runInNewContext(readFileSync('production-web/webview/ArbiterResultsDownloadAdapter.js', 'utf8'), {
      window, document: { getElementById: () => null }, fetch,
      location: { hostname: 'desktop.fixture' }, data: { currentTournament: name },
      getCurrentTournament: () => event, saveData: () => {},
      fileSaveTournament: async () => {
        steps.push('save'); if (saveFails) return false;
        persisted = structuredClone(event); return true;
      }
    });
    return { window, steps, pending: () => pending, persisted: () => persisted };
  };
  const success = makeFixture();
  const result = await success.window.cpCloudDownloadArbiterResults();
  assert.equal(result.downloaded, 1);
  assert.equal(result.acknowledged, 1);
  assert.equal(success.pending().length, 0);
  assert.equal(success.persisted().pairings.liveBoards[String(entry.round)][0].result, entry.result);
  assert.deepEqual(success.steps, ['pull', 'queue', 'save', 'sync', 'verify', 'ack', 'queue']);
  const failed = makeFixture({ saveFails: true });
  await assert.rejects(() => failed.window.cpCloudDownloadArbiterResults(), /could not be committed/);
  assert.equal(failed.pending().length, 1);
  assert.deepEqual(failed.steps, ['pull', 'queue', 'save']);
  const stale = makeFixture({ wrongPairing: true });
  const blocked = await stale.window.cpCloudDownloadArbiterResults();
  assert.equal(blocked.downloaded, 0);
  assert.equal(stale.pending().length, 1);
  assert.deepEqual(stale.steps, ['pull', 'queue']);
  console.log('COMPANION_BROWSER_TO_DESKTOP_DOWNLOAD_FIXTURE=PASS');
}

async function checkTournament(page, calls) {
  try {
    await page.locator('.companion-topbar').getByText(tournament.name).waitFor({ timeout: 10000 });
  } catch (error) {
    const body = await page.locator('body').innerText().catch(() => '');
    throw new Error(`Companion tournament did not open at ${page.url()}
${body}
${calls.map(call => [call.path, call.origin]).join('\n')}`, { cause: error });
  }
}

async function checkWidth(page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
}

async function checkTouchOrganizerEditing(page, draftKey) {
  const nav = page.getByRole('navigation', { name: 'Mobile tournament navigation' });
  const jump = page.getByRole('navigation', { name: 'Tournament setup sections' });
  const checkTarget = async locator => {
    const bounds = await locator.boundingBox();
    assert.ok(bounds?.height >= 44 && bounds.width >= 44, `Small touch target: ${await locator.getAttribute('class')} ${JSON.stringify(bounds)}`);
  };
  await page.setViewportSize({ width: 320, height: 480 });
  await checkWidth(page);
  const jumpBounds = await jump.boundingBox();
  const navBounds = await nav.boundingBox();
  assert.ok(jumpBounds.y + jumpBounds.height < navBounds.y, 'Setup shortcuts should fit above mobile navigation.');
  await checkTarget(jump.getByRole('link', { name: 'Place & dates' }));
  await jump.getByRole('link', { name: 'Place & dates' }).tap();
  const location = page.locator('#companion-setup-dates');
  await page.waitForFunction(() => {
    const section = document.querySelector('#companion-setup-dates').getBoundingClientRect();
    return section.top >= document.querySelector('.companion-topbar').getBoundingClientRect().bottom && section.top < 130;
  });
  await checkTarget(location.getByLabel('City'));
  assert.equal(await location.getByLabel('City').evaluate(el => getComputedStyle(el).fontSize), '16px');
  await location.getByLabel('City').fill('Krumovgrad');
  await nav.getByRole('button', { name: 'Setup' }).tap();
  await jump.getByRole('link', { name: 'Officials & contact' }).tap();
  await page.getByLabel('Chief arbiter').fill('Test Arbiter');
  await nav.getByRole('button', { name: 'Setup' }).tap();
  await jump.getByRole('link', { name: 'Public information' }).tap();
  await page.getByRole('button', { name: '+ Add link' }).tap();
  await page.getByLabel('Link name').last().fill('Venue map');
  await page.getByLabel('URL', { exact: true }).last().fill('https://example.com/map');
  await nav.getByRole('button', { name: 'Players' }).tap();
  const search = page.getByRole('textbox', { name: 'Name or FIDE ID' });
  const prefix = String(fidePlayer.fideId).slice(0, -1);
  const delayedSearch = url =>
    ((url.origin === companion && url.pathname === '/api/fide/search') ||
      (url.origin === api && url.pathname === '/api/v1/fide/search')) &&
    url.searchParams.get('q') === prefix;
  const { promise: prefixReady, resolve: markPrefixReady } = Promise.withResolvers();
  const { promise: prefixReply, resolve: releasePrefix } = Promise.withResolvers();
  await page.route(delayedSearch, async route => {
    markPrefixReady();
    await prefixReply;
    await route.fulfill({
      headers: { 'access-control-allow-origin': companion, 'access-control-allow-credentials': 'true' },
      json: { players: [{ ...fidePlayer, fideId: Number(prefix), name: 'Older prefix response' }] }
    }).catch(() => {});
  });
  await search.fill(prefix);
  await prefixReady;
  const oldSettled = Promise.race([
    page.waitForResponse(response => delayedSearch(new URL(response.url()))).then(r => r.finished().catch(() => {})),
    page.waitForEvent('requestfailed', req => delayedSearch(new URL(req.url()))).catch(() => {})
  ]);
  await search.fill(String(fidePlayer.fideId));
  const add = page.getByRole('button', { name: 'Add', exact: true });
  await add.waitFor();
  releasePrefix();
  await oldSettled;
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await page.getByText('Older prefix response').count(), 0);
  await checkTarget(add);
  await add.tap();
  await page.getByRole('status').filter({ hasText: `${fidePlayer.name} registered` }).waitFor();
  const manual = page.getByRole('button', { name: 'Manual player' });
  await checkTarget(manual);
  await manual.tap();
  await page.getByLabel('First name').fill('Iva');
  await page.getByLabel('Last name').fill('Test');
  const register = page.getByRole('button', { name: 'Register player' });
  await checkTarget(register);
  await register.tap();
  await page.getByRole('status').filter({ hasText: 'Test, Iva registered' }).waitFor();

  const fideRow = page.locator('.companion-roster-row').filter({ hasText: fidePlayer.name });
  const edit = fideRow.getByRole('button', { name: `Edit ${fidePlayer.name}` });
  const remove = fideRow.getByRole('button', { name: `Remove ${fidePlayer.name}` });
  for (const width of [320, 390, 640, 768, 820]) {
    await page.setViewportSize({ width, height: 480 });
    await checkWidth(page);
    assert.ok(await page.locator('.companion-roster-list').evaluate(el => el.scrollWidth <= el.clientWidth));
    await checkTarget(edit);
    await checkTarget(remove);
  }
  await page.setViewportSize({ width: 320, height: 340 });
  page.once('dialog', confirmation => confirmation.dismiss());
  await remove.tap();
  assert.ok(await edit.isVisible());
  await edit.tap();
  const dialog = page.getByRole('dialog', { name: 'Edit registered player' });
  await dialog.waitFor();
  assert.ok(await dialog.evaluate(el => el.matches(':modal') && el.scrollHeight > el.clientHeight));
  const save = dialog.getByRole('button', { name: 'Save changes' });
  const isInViewport = el => {
    const { top, bottom } = el.getBoundingClientRect();
    return top >= 0 && bottom <= window.innerHeight;
  };
  assert.ok(await save.evaluate(isInViewport));
  assert.equal(await dialog.getByLabel('FIDE ID').inputValue(), String(fidePlayer.fideId));
  await dialog.getByLabel('Federation').fill('B');
  await checkTarget(save);
  await save.tap();
  const validation = dialog.getByRole('alert').filter({ hasText: 'Federation must be a valid 3-letter FIDE code.' });
  await validation.waitFor();
  assert.ok(await validation.evaluate(isInViewport));
  await dialog.getByLabel('Federation').fill('BUL');
  await dialog.getByLabel('Name').fill('Edited FIDE player');
  await save.tap();
  await dialog.waitFor({ state: 'hidden' });
  const edited = page.getByRole('button', { name: 'Edit Edited FIDE player' });
  assert.ok(await edited.evaluate(el => el === document.activeElement));
  await edited.tap();
  await dialog.getByLabel('Name').fill('Canceled edit');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).tap();
  await dialog.waitFor({ state: 'hidden' });
  assert.ok(await edited.isVisible());
  await nav.getByRole('button', { name: 'Setup' }).tap();
  assert.equal(await page.getByLabel('City').inputValue(), 'Krumovgrad');
  assert.equal(await page.getByLabel('Chief arbiter').inputValue(), 'Test Arbiter');
  const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), draftKey);
  assert.equal(saved.settings.city, 'Krumovgrad');
  assert.equal(saved.settings.chiefArbiter, 'Test Arbiter');
  assert.deepEqual(saved.regulations.usefulLinks.at(-1), { label: 'Venue map', url: 'https://example.com/map' });
  assert.equal(saved.players.find(player => player.fideId === String(fidePlayer.fideId))?.name, 'Edited FIDE player');
  assert.equal(saved.players.some(player => player.name === 'Test, Iva'), true);
}

async function checkTouchResultEntry() {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block'
  });
  try {
    const { calls, publishArbiterRound } = await configure(context);
    publishArbiterRound(8);
    const page = await context.newPage();
    await page.goto(`${companion}/?arbiter=${arbiterCode}`);
    await page.getByRole('textbox', { name: 'Arbiter name' }).fill(arbiterSession.name);
    await page.getByRole('button', { name: 'Join tournament' }).tap();

    const board = number => page.locator('.arbiter-board-card').filter({
      has: page.getByText(`Board ${number}`, { exact: true })
    });
    const score = (number, result) => board(number).getByRole('button', { name: result, exact: true });
    const firstResult = score(1, '1 - 0');
    const firstBoardNumber = board(1).getByText('Board 1', { exact: true });
    const search = page.getByRole('searchbox');
    const sync = page.getByRole('button', { name: /Send results/ });
    const filters = page.getByRole('group', { name: 'Filter pairings by result status' });
    const missing = filters.getByRole('button', { name: /^Missing/ });
    const submitted = () => calls.filter(call => call.path === '/api/v1/arbiter/results').map(call => JSON.parse(call.body));
    await firstResult.waitFor();
    assert.equal(await page.getByRole('button', { name: /SYNC/i }).count(), 0);
    assert.ok(await sync.isDisabled());

    for (const [width, height] of [[320, 568], [390, 844], [667, 375], [768, 1024], [1024, 768], [1366, 1024]]) {
      await page.setViewportSize({ width, height });
      await checkWidth(page);
      const boardNumberSize = await firstBoardNumber.evaluate(element => parseFloat(getComputedStyle(element).fontSize));
      assert.ok(boardNumberSize >= 18, `${width}px board number must be at least 18px`);
      const targets = await Promise.all([firstResult, board(1).getByRole('button', { name: /Forfeit \/ Clear/ }), search, missing, sync]
        .map(locator => locator.boundingBox()));
      assert.ok(targets.every(target => target && target.width >= 44 && target.height >= 44), `${width}px touch targets`);
      const [resultBox, , , missingBox, syncBox] = targets;
      assert.ok(resultBox.height >= 64, `${width}px score target`);
      assert.ok(missingBox.x + missingBox.width < syncBox.x, `${width}px dock controls overlap`);
      assert.ok(syncBox.y + syncBox.height <= height, `${width}px SYNC goes below the viewport`);
      const [first, second] = await Promise.all([board(1).boundingBox(), board(2).boundingBox()]);
      assert.equal(first.y === second.y, width >= 768, `${width}px board columns`);
      assert.ok(await firstResult.getByText('White wins').isVisible());
      if (previewDir) await page.screenshot({ path: resolve(previewDir, `results-${width}x${height}.png`), fullPage: true });
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await missing.tap();
    await search.fill('longlastname');
    assert.equal(await page.locator('.arbiter-board-card:visible').count(), 1);
    assert.ok(await board(2).isVisible());
    await page.getByRole('button', { name: 'Clear search' }).tap();
    await search.fill('8');
    await search.press('Enter');
    assert.equal(await page.locator('.arbiter-board-card:visible').count(), 1);
    await score(8, '0 - 1').tap();
    await board(8).getByText('Not sent').waitFor();
    assert.equal(await score(8, '0 - 1').getAttribute('aria-pressed'), 'true');
    assert.equal(submitted().length, 0, 'Tapping a score must only stage the result.');
    await page.getByRole('button', { name: 'Clear search' }).tap();
    await firstResult.tap();
    assert.match(await sync.innerText(), /\(2\)/);
    await board(8).scrollIntoViewIfNeeded();
    await sync.tap();
    await page.getByRole('status').getByText(/2 result change\(s\) synchronized/).waitFor();
    await board(8).waitFor({ state: 'hidden' });
    assert.deepEqual(submitted().map(({ board, result }) => [board, result]), [[1, '1 - 0'], [8, '0 - 1']]);

    await filters.getByRole('button', { name: /^All/ }).tap();
    await board(8).getByText('Recorded').waitFor();
    await page.setViewportSize({ width: 667, height: 375 });
    await score(8, '½ - ½').tap();
    const confirmation = page.getByRole('dialog', { name: 'Confirm result change' });
    await confirmation.getByRole('button', { name: 'Cancel' }).tap();
    assert.equal(await score(8, '0 - 1').getAttribute('aria-pressed'), 'true');
    await board(8).getByRole('button', { name: /Forfeit \/ Clear/ }).tap();
    await score(8, '1F - 0F').tap();
    await confirmation.getByRole('button', { name: 'Change result' }).tap();
    await board(8).getByRole('button', { name: /Hide forfeit/ }).tap();
    await score(8, '1F - 0F').waitFor({ state: 'hidden' });
    await sync.tap();
    await page.getByRole('status').getByText(/1 result change\(s\) synchronized/).waitFor();
    assert.equal(submitted().at(-1).result, '1F - 0F');

    await board(8).getByRole('button', { name: /Forfeit \/ Clear/ }).tap();
    await board(8).getByRole('button', { name: 'Clear result' }).tap();
    await confirmation.getByRole('button', { name: 'Change result' }).tap();
    await sync.tap();
    await board(8).getByText('Missing', { exact: true }).waitFor();
    assert.equal(submitted().at(-1).result, '-');
  } finally {
    await context.close();
  }
}

async function verifyArbiterSessionRecovery() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  try {
    const { calls, publishArbiterRound, setArbiterSessionRejected } = await configure(context);
    publishArbiterRound(3);
    const page = await context.newPage();
    await page.goto(`${companion}/?arbiter=${arbiterCode}`);
    const join = async () => {
      await page.getByRole('textbox', { name: 'Arbiter name' }).fill(arbiterSession.name);
      await page.getByRole('button', { name: 'Join tournament' }).click();
    };
    await join();
    const board = page.locator('.arbiter-board-card').filter({ has: page.getByText('Board 1', { exact: true }) });
    const score = board.getByRole('button', { name: '1 - 0', exact: true });
    await score.click();
    const key = `cp.arbiter.session.${arbiterCode.slice(0, 20)}.drafts`;
    await page.waitForFunction(k => Object.keys(JSON.parse(sessionStorage.getItem(k) || '{}')).length === 1, key);
    setArbiterSessionRejected(true);
    await page.getByRole('heading', { name: 'Enter your name' }).waitFor({ timeout: 10000 });
    assert.equal(Object.keys(JSON.parse(await page.evaluate(k => sessionStorage.getItem(k), key) || '{}')).length, 1);
    setArbiterSessionRejected(false);
    await join();
    await score.waitFor();
    assert.equal(await score.getAttribute('aria-pressed'), 'true', 'Rejoining the same invitation must restore an unsent score on the exact pairing.');
    await page.getByRole('button', { name: /Send results/ }).click();
    await page.getByText(/1 result change\(s\) synchronized with Cloud/).waitFor();
    const submissions = calls.filter(call => call.path === '/api/v1/arbiter/results');
    assert.equal(submissions.length, 1);
    assert.equal(JSON.parse(submissions[0].body).result, '1 - 0');
    await page.waitForFunction(k => sessionStorage.getItem(k) === null, key);
  } finally {
    await context.close();
  }
  console.log('COMPANION_SESSION_RECOVERY=PASS');
}

async function verifyConditionalArbiterPolling() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  try {
    const { publishArbiterRound, arbiterReadCounts } = await configure(context);
    publishArbiterRound(3);
    const page = await context.newPage();
    await page.goto(`${companion}/?arbiter=${arbiterCode}`);
    await page.getByRole('textbox', { name: 'Arbiter name' }).fill(arbiterSession.name);
    await page.getByRole('button', { name: 'Join tournament' }).click();
    await page.getByText('Board 1', { exact: true }).waitFor();
    assert.equal(arbiterReadCounts().full, 1, 'Initial join requires a single full snapshot.');
    await page.waitForTimeout(5500);
    assert.ok(arbiterReadCounts().conditional >= 1, 'Unchanged poll must avoid a full snapshot.');
    assert.equal(arbiterReadCounts().full, 1);
    publishArbiterRound(3);
    await page.locator('.arbiter-round-actions option[value="2"]').waitFor({ state: 'attached', timeout: 8000 });
    assert.equal(arbiterReadCounts().full, 2, 'A new revision must fetch the full tournament.');
    await page.getByText('Live updates', { exact: true }).waitFor();
  } finally { await context.close(); }
  console.log('COMPANION_CONDITIONAL_POLLING=PASS');
}

async function checkPairingBoundDrafts() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  try {
    const { calls, publishArbiterRound, replaceArbiterWhite, recordArbiterResult, finalizeArbiterRound } = await configure(context);
    publishArbiterRound(3);
    const page = await context.newPage();
    await page.goto(`${companion}/?arbiter=${arbiterCode}`);
    await page.getByRole('textbox', { name: 'Arbiter name' }).fill(arbiterSession.name);
    await page.getByRole('button', { name: 'Join tournament' }).click();

    const board = number => page.locator('.arbiter-board-card').filter({
      has: page.getByText(`Board ${number}`, { exact: true })
    });
    const score = (number, result) => board(number).getByRole('button', { name: result, exact: true });
    const send = page.getByRole('button', { name: /Send results/ });
    await score(1, '1 - 0').click();
    await score(2, '0 - 1').click();
    assert.match(await send.innerText(), /\(2\)/);

    replaceArbiterWhite(1, 1, 'replacement');
    await board(1).locator('.arbiter-player.white').getByText('Replacement Player').waitFor({ timeout: 8000 });
    assert.equal(await score(1, '1 - 0').getAttribute('aria-pressed'), 'false', 'A draft must never follow a board number to a different pairing.');
    await page.getByText(/Drafts for changed or unavailable pairings were cleared/).waitFor();
    assert.match(await send.innerText(), /\(1\)/);

    await score(1, '½ - ½').click();
    const storageKey = `cp.arbiter.session.${arbiterCode.slice(0, 20)}.drafts`;
    await page.waitForFunction(key => Object.keys(JSON.parse(sessionStorage.getItem(key) || '{}')).length === 2, storageKey);
    await page.evaluate(key => {
      const saved = JSON.parse(sessionStorage.getItem(key));
      sessionStorage.setItem(key, JSON.stringify({ ...saved, '1:3': '1 - 0' }));
    }, storageKey);
    replaceArbiterWhite(1, 1, 'white');
    await page.reload();
    await board(1).locator('.arbiter-player.white').getByText('White Player').waitFor();
    assert.equal(await score(1, '½ - ½').getAttribute('aria-pressed'), 'false', 'Restored drafts also require the original pairing.');
    assert.equal(await score(3, '1 - 0').getAttribute('aria-pressed'), 'false', 'Legacy drafts without player identity must not be sent.');
    assert.equal(await score(2, '0 - 1').getAttribute('aria-pressed'), 'true', 'The unchanged pairing keeps its draft across reload.');
    await send.click();
    await page.getByText(/1 result change\(s\) synchronized with Cloud/).waitFor();
    const submitted = () => calls.filter(call => call.path === '/api/v1/arbiter/results').map(call => JSON.parse(call.body));
    assert.deepEqual(submitted().map(({ board, whiteKey, blackKey, result }) => [board, whiteKey, blackKey, result]), [[2, 'long', 'black', '0 - 1']]);

    await score(3, '½ - ½').click();
    recordArbiterResult(1, 3, '½ - ½');
    publishArbiterRound();
    await page.locator('.arbiter-round-actions option[value="2"]').waitFor({ state: 'attached', timeout: 8000 });
    await page.waitForFunction(() => document.querySelector('.arbiter-round-actions select').value === '2', null, { timeout: 2000 });
    assert.equal(await page.evaluate(key => sessionStorage.getItem(key), storageKey), null);
    assert.equal(submitted().length, 1, 'Matching a recorded result does not write it again.');

    await score(1, '1 - 0').click();
    assert.ok(await send.isEnabled());
    recordArbiterResult(2, 1, '0 - 1');
    finalizeArbiterRound(2);
    await send.click();
    await page.getByText('Round 2 is finalized. No result changes were sent.').waitFor();
    await board(1).getByText('Finalized', { exact: true }).waitFor();
    await board(1).locator('.arbiter-result-value').getByText('0 - 1', { exact: true }).waitFor();
    await page.waitForFunction(key => sessionStorage.getItem(key) === null, storageKey);
    assert.equal(submitted().length, 1, 'Finalization during send preflight must prevent the write.');
    assert.ok(await send.isDisabled());
  } finally {
    await context.close();
  }
  console.log('COMPANION_PAIRING_BOUND_DRAFTS=PASS');
}

async function verifyArbiterConcurrentSubmission() {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const { calls, publishArbiterRound, interleaveArbiterResult, failArbiterWrite, setArbiterReadUnavailable } = await configure(context);
    publishArbiterRound(5);
    const page = await context.newPage();
    await page.goto(`${companion}/?arbiter=${arbiterCode}`);
    await page.getByRole('textbox', { name: 'Arbiter name' }).fill(arbiterSession.name);
    await page.getByRole('button', { name: 'Join tournament' }).click();

    const board = number => page.locator('.arbiter-board-card').filter({
      has: page.getByText(`Board ${number}`, { exact: true })
    });
    const score = (number, result) => board(number).getByRole('button', { name: result, exact: true });
    const send = page.getByRole('button', { name: /Send results/ });
    const attempts = () => calls.filter(call => call.path === '/api/v1/arbiter/results')
      .map(call => JSON.parse(call.body));

    await score(1, '1 - 0').click();
    await score(2, '0 - 1').click();
    interleaveArbiterResult(1, 1, '1 - 0');
    await send.click();
    const outcome = page.locator('.arbiter-message').filter({ hasText: /synchronized with Cloud|confirm before overwriting/ }).first();
    assert.match(await outcome.innerText(), /2 result change\(s\) synchronized with Cloud/);
    assert.deepEqual(attempts().map(({ board, baseRevision }) => [board, baseRevision]), [[1, 2], [2, 3]],
      'A matching concurrent result needs no duplicate write and the next board uses the refreshed revision.');
    await board(1).getByText('Recorded', { exact: true }).waitFor({ state: 'attached' });
    await board(2).getByText('Recorded', { exact: true }).waitFor({ state: 'attached' });
    assert.ok(await send.isDisabled());

    await score(3, '1 - 0').click();
    interleaveArbiterResult(1, 3, '½ - ½');
    await send.click();
    await page.getByRole('status').getByText(/Board 3 result changed.*confirm before overwriting/).waitFor();
    assert.deepEqual(attempts().map(({ board, baseRevision }) => [board, baseRevision]), [[1, 2], [2, 3], [3, 4]]);
    await board(3).getByText('Not sent', { exact: true }).waitFor({ state: 'attached' });
    await send.click();
    const confirmation = page.getByRole('dialog', { name: 'Confirm result change' });
    await confirmation.getByText('½ - ½', { exact: true }).waitFor();
    assert.equal(attempts().length, 3, 'A different concurrent score still requires confirmation.');
    await confirmation.getByRole('button', { name: 'Cancel' }).click();
    await score(3, '½ - ½').click();

    await score(4, '1 - 0').click();
    await score(5, '0 - 1').click();
    failArbiterWrite(1, 5);
    await send.click();
    await page.getByText(/Results partially sent · 1 of 2/).waitFor();
    assert.equal(await board(4).locator('.arbiter-touch-result-status').textContent(), 'Recorded',
      'A confirmed score must stay visible even when the post-send read fails.');
    assert.equal(await board(5).locator('.arbiter-touch-result-status').textContent(), 'Not sent');
    await page.getByText('Reconnecting', { exact: true }).waitFor({ timeout: 2000 });
    setArbiterReadUnavailable(false);
    await send.click();
    await page.getByText(/1 result change\(s\) synchronized with Cloud/).waitFor();
    assert.deepEqual(attempts().slice(3).map(({ board, baseRevision }) => [board, baseRevision]), [[4, 5], [5, 6], [5, 6]],
      'Retry only submits the unsent draft.');
  } finally {
    await context.close();
  }
  console.log('COMPANION_CONCURRENT_RESULT_SUBMISSION=PASS');
}

async function verifyArbiterWriteConfirmation() {
  const scenarios = [
    { name: 'application error', save: false, respond: () => ({ ok: false, message: 'Score was not saved' }) },
    { name: 'empty confirmation', save: false, respond: () => ({ ok: true }) },
    { name: 'wrong pairing', save: false, respond: reply => ({
      ...reply, submission: { ...reply.submission, whiteKey: 'replacement' }
    }) },
    { name: 'wrong score', save: false, respond: reply => ({
      ...reply, submission: { ...reply.submission, result: '0 - 1' }
    }) },
    { name: 'stale revision', save: false, respond: reply => ({ ...reply, revision: reply.revision - 1 }) },
    { name: 'missing confirmation after save', save: true, respond: () => null }
  ];
  for (const { name, save, respond } of scenarios) {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    try {
      const { calls, publishArbiterRound, replaceArbiterWriteReply, setArbiterReadUnavailable } = await configure(context);
      publishArbiterRound(3);
      const page = await context.newPage();
      await page.goto(`${companion}/?arbiter=${arbiterCode}`);
      await page.getByRole('textbox', { name: 'Arbiter name' }).fill(arbiterSession.name);
      await page.getByRole('button', { name: 'Join tournament' }).click();
      const board = number => page.locator('.arbiter-board-card').filter({
        has: page.getByText(`Board ${number}`, { exact: true })
      });
      const send = page.getByRole('button', { name: /Send results/ });
      const attempts = () => calls.filter(call => call.path === '/api/v1/arbiter/results')
        .map(call => JSON.parse(call.body)).map(({ board, baseRevision }) => [board, baseRevision]);

      for (const number of [1, 2, 3]) {
        await board(number).getByRole('button', { name: '1 - 0', exact: true }).click();
      }
      replaceArbiterWriteReply(2, save, respond);
      await send.click();
      await page.getByText('Reconnecting', { exact: true }).waitFor();
      assert.equal(await board(1).locator('.arbiter-touch-result-status').textContent(), 'Recorded', name);
      assert.equal(await board(2).locator('.arbiter-touch-result-status').textContent(), 'Not sent', name);
      assert.equal(await board(3).locator('.arbiter-touch-result-status').textContent(), 'Not sent', name);
      assert.deepEqual(attempts(), [[1, 2], [2, 3]], name);
      await page.getByText(/Results partially sent · 1 of 3.*Cloud did not confirm the score for board 2/).waitFor();

      setArbiterReadUnavailable(false);
      await send.click();
      await board(3).getByText('Recorded', { exact: true }).waitFor({ state: 'attached' });
      await board(2).getByText('Recorded', { exact: true }).waitFor({ state: 'attached' });
      assert.deepEqual(attempts(), save ? [[1, 2], [2, 3], [3, 4]] : [[1, 2], [2, 3], [2, 3], [3, 4]], name);
      assert.ok(await send.isDisabled(), name);
    } finally {
      await context.close();
    }
  }
  console.log('COMPANION_RESULT_WRITE_CONFIRMATION=PASS');
}

async function checkCurrentCloudResultNotices() {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const { calls, publishArbiterRound, recordArbiterResult, replaceArbiterWhite, finalizeArbiterRound } = await configure(context);
    publishArbiterRound(3);
    for (const board of [1, 2, 3]) recordArbiterResult(1, board, '1 - 0');
    const page = await context.newPage();
    await page.goto(`${companion}/?arbiter=${arbiterCode}`);
    await page.getByRole('textbox', { name: 'Arbiter name' }).fill(arbiterSession.name);
    await page.getByRole('button', { name: 'Join tournament' }).click();

    const selection = page.getByRole('dialog', { name: 'Confirm result change' });
    const notice = page.getByRole('dialog', { name: 'Result updated in Cloud' });
    const cloudNow = notice.getByLabel('External result change').getByText('Cloud now', { exact: true }).locator('..').locator('strong');
    const refresh = async revision => {
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await page.locator('.arbiter-topbar').getByText(new RegExp(`Cloud revision ${revision}$`)).waitFor({ timeout: 8000 });
    };

    for (const board of [1, 2, 3]) {
      const card = page.locator('.arbiter-board-card').filter({ has: page.getByText(`Board ${board}`, { exact: true }) });
      await card.getByRole('button', { name: '0 - 1', exact: true }).click();
      await selection.getByRole('button', { name: 'Change result' }).click();
    }

    recordArbiterResult(1, 1, '½ - ½');
    recordArbiterResult(1, 2, '½ - ½');
    recordArbiterResult(1, 3, '½ - ½');
    await refresh(8);
    await notice.getByText(/Board 1 ·/).waitFor();
    assert.equal(await cloudNow.innerText(), '½ - ½');
    await notice.getByRole('button', { name: 'Keep my pending change' }).waitFor();

    recordArbiterResult(1, 1, '-');
    await refresh(9);
    assert.equal(await cloudNow.innerText(), 'No result', 'An open notice must reflect a newer Cloud correction.');
    recordArbiterResult(1, 1, '0 - 1');
    await refresh(10);
    assert.equal(await cloudNow.innerText(), '0 - 1');
    await notice.getByRole('button', { name: 'Acknowledge' }).waitFor({ timeout: 3000 });
    assert.equal(await notice.getByRole('button', { name: 'Use Cloud result' }).count(), 0);
    await notice.getByRole('button', { name: 'Acknowledge' }).click();
    await notice.getByText(/Board 2 ·/).waitFor({ timeout: 3000 });

    replaceArbiterWhite(1, 2, 'replacement');
    await refresh(11);
    await notice.getByText(/Board 3 ·/).waitFor({ timeout: 3000 });
    await notice.getByRole('button', { name: 'Keep my pending change' }).waitFor();
    recordArbiterResult(1, 3, '1 - 0');
    await refresh(12);
    await notice.waitFor({ state: 'hidden', timeout: 3000 });
    assert.ok(await page.getByRole('button', { name: 'Send results (1)' }).isEnabled(), 'Returning to the original score keeps the pending correction.');

    recordArbiterResult(1, 3, '½ - ½');
    await refresh(13);
    await notice.getByText(/Board 3 ·/).waitFor();
    finalizeArbiterRound(1);
    await refresh(14);
    await notice.getByRole('button', { name: 'Acknowledge' }).click({ timeout: 3000 });
    await notice.waitFor({ state: 'hidden', timeout: 3000 });
    assert.ok(await page.getByRole('button', { name: /Send results/ }).isDisabled());
    assert.equal(calls.filter(call => call.path === '/api/v1/arbiter/results').length, 0, 'Reviewing notices must not send scores.');
  } finally {
    await context.close();
  }
  console.log('COMPANION_CURRENT_CLOUD_RESULT_NOTICES=PASS');
}

try {
  await checkCurrentCloudResultNotices();
  await verifyArbiterConcurrentSubmission();
  await verifyArbiterWriteConfirmation();
  const guestContext = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const { calls: guestCalls, publishArbiterRound, renameArbiterWhite, setArbiterReadUnavailable } = await configure(guestContext);
  const guestPage = await guestContext.newPage();
  await guestPage.goto(`${web}/?arbiter=${arbiterCode}&next=https://example.invalid`);
  await guestPage.waitForURL(`${companion}/?arbiter=${arbiterCode}`);
  await guestPage.getByRole('textbox', { name: 'Arbiter name' }).fill(arbiterSession.name);
  await guestPage.getByRole('button', { name: 'Join tournament' }).click();
  await guestPage.getByText('No pairings are available for this round yet.').waitFor();
  const guestRound = guestPage.getByRole('combobox', { name: 'Round' });
  const guestSync = guestPage.getByRole('button', { name: /Send results/ });
  publishArbiterRound();
  assert.equal(await guestPage.getByRole('button', { name: /SYNC/i }).count(), 0);
  assert.ok(await guestSync.isDisabled(), 'No write action when there are no result drafts.');
  await guestPage.waitForFunction(() => document.querySelector('.arbiter-round-actions select').value === '1', null, { timeout: 8000 });
  await guestPage.locator('.arbiter-player.white').getByText('White Player').waitFor();
  setArbiterReadUnavailable(true);
  await guestPage.locator('.arbiter-connection').getByText('Reconnecting').waitFor({ timeout: 8000 });
  assert.ok(await guestPage.locator('.arbiter-player.white').getByText('White Player').isVisible(), 'A temporary read failure must preserve the last known pairing.');
  renameArbiterWhite('Updated White Player');
  setArbiterReadUnavailable(false);
  await guestPage.locator('.arbiter-connection').getByText('Live updates').waitFor({ timeout: 8000 });
  await guestPage.locator('.arbiter-player.white').getByText('Updated White Player').waitFor();
  assert.equal(await guestRound.inputValue(), '1', 'A player update must not change the selected round.');
  assert.equal(guestCalls.filter(call => call.path === '/api/v1/arbiter/results').length, 0, 'Automatic round and player loading must never submit a result.');
  await guestPage.getByRole('button', { name: '1 - 0', exact: true }).click();
  await guestPage.getByRole('button', { name: /Send results/ }).click();
  await guestPage.getByText(/1 result change\(s\) synchronized with Cloud/).waitFor();
  assert.ok(guestCalls.some(call => call.path === '/api/v1/arbiter/results'
    && call.bearer === `Bearer ${arbiterToken}` && JSON.parse(call.body).result === '1 - 0'));
  await verifyDesktopDelivery(JSON.parse(guestCalls.find(call => call.path === '/api/v1/arbiter/results').body));
  await guestPage.reload();
  await guestPage.locator('.arbiter-result-value').filter({ hasText: '1 - 0' }).waitFor();
  publishArbiterRound();
  await guestPage.waitForFunction(() => document.querySelector('.arbiter-round-actions select').value === '2', null, { timeout: 8000 });
  await guestPage.locator('.arbiter-player.white').getByText('Black Player').waitFor();
  await guestPage.getByRole('button', { name: '1 - 0', exact: true }).click();
  publishArbiterRound();
  await guestPage.getByText('Cloud revision 5', { exact: false }).waitFor({ timeout: 8000 });
  assert.equal(await guestRound.inputValue(), '2', 'Keep the current round while a result draft awaits submission.');
  await guestSync.click();
  await guestPage.waitForFunction(() => document.querySelector('.arbiter-round-actions select').value === '3');
  assert.ok(guestCalls.some(call => call.path === '/api/v1/arbiter/results' && JSON.parse(call.body).round === 2));
  await guestRound.selectOption('1');
  publishArbiterRound();
  await guestPage.getByText('Cloud revision 7', { exact: false }).waitFor({ timeout: 8000 });
  assert.equal(await guestRound.inputValue(), '1', 'Keep a deliberately selected previous round.');
  await guestRound.selectOption('4');
  await guestPage.locator('.arbiter-player.white').getByText('Black Player').waitFor();
  assert.equal(guestCalls.filter(call => call.path === '/api/v1/arbiter/join').length, 1);
  assert.ok(guestCalls.every(call => !call.path.startsWith('/api/auth/')));
  await guestPage.setViewportSize({ width: 1440, height: 900 });
  assert.ok((await guestPage.getByRole('button', { name: '1 - 0', exact: true }).boundingBox()).height < 44);
  assert.ok(await guestPage.getByRole('button', { name: '1F - 0F', exact: true }).isVisible());
  await guestContext.close();

  await checkTouchResultEntry();

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const { calls: googleCalls, failNextLogout } = await configure(mobile);
  const page = await mobile.newPage();
  await page.goto(web);
  assert.equal(await page.getByRole('link', { name: 'Sign in' }).getAttribute('href'), '/app/');
  assert.equal(await page.locator('script[src*="accounts.google.com"]').count(), 0);
  await page.goto(`${companion}/?cloudTournamentId=${tournament.id}`);
  await page.getByRole('heading', { name: 'Arbiter Companion' }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Open main ChessPublisher' }).getAttribute('href'), web + '/app/');
  assert.equal(await page.locator('#companion-google-signin').count(), 0);
  assert.equal(await page.locator('.companion-topbar').count(), 0);
  assert.equal(googleCalls.filter(call => call.origin === companion).length, 0);
  await checkWidth(page);
  if (previewDir) await page.screenshot({ path: resolve(previewDir, 'invitation-required.png'), fullPage: true });

  await page.goto(`${web}/app/?cloudTournamentId=${tournament.id}`);
  assert.equal(new URL(page.url()).origin, web, 'Main app must not redirect phones into results-only Companion');
  await page.getByRole('button', { name: 'Google fixture sign-in' }).click();
  const readSession = () => page.evaluate(() => sessionStorage.getItem('cp.desktop-web.session'));
  const activeWorkspace = `${web}/app/workspace.html?cloudTournamentId=${tournament.id}`;
  const accountUrl = `${web}/app/?account=1`;
  const signedOutUrl = `${web}/app/`;
  const logoutMessage = 'Could not sign out. Please try again.';
  const signOut = page.getByRole('button', { name: 'Sign Out', exact: true });

  await page.waitForURL(activeWorkspace);
  assert.equal(new URL(page.url()).pathname, '/app/workspace.html');
  const webAuto = page.getByRole('switch', { name: 'AutoSave & Sync' });
  await webAuto.uncheck();
  assert.equal(await webAuto.isChecked(), false);
  const signedInCompanion = await mobile.newPage();
  await signedInCompanion.goto(`${companion}/?webHandoff=1&cloudTournamentId=${tournament.id}`);
  await signedInCompanion.getByRole('heading', { name: 'Arbiter Companion' }).waitFor();
  assert.equal(await signedInCompanion.locator('.companion-topbar').count(), 0);
  assert.equal(googleCalls.filter(call => call.origin === companion).length, 0,
    'An organizer cookie must not activate Companion tournament management.');
  await signedInCompanion.close();
  const workspaceSession = await readSession();
  assert.equal(JSON.parse(workspaceSession).authMode, 'cookie');
  failNextLogout({ ok: false, error: 'unavailable' }, 503);
  await page.locator('#cpDesktopWebUserBtn').click();
  await page.locator('#cpDesktopWebSignOut').click();
  try {
    await page.locator('#workspace-status').filter({ hasText: logoutMessage }).waitFor({ timeout: 3000 });
  } catch (error) {
    const workspaceStatus = await page.locator('#workspace-status').textContent({ timeout: 1000 }).catch(() => '');
    throw new Error(`Workspace sign-out failure was not shown at ${page.url()}: ${workspaceStatus}`, { cause: error });
  }
  assert.equal(page.url(), activeWorkspace);
  assert.equal(await readSession(), workspaceSession);
  await signOut.click();
  await page.waitForURL(signedOutUrl);
  assert.equal(await readSession(), null);

  await page.goto(accountUrl);
  await page.getByRole('button', { name: 'Google fixture sign-in' }).click();
  await page.waitForURL(`${web}/app/workspace.html`);
  await page.waitForFunction(() => !document.querySelector('#autosaveToggle').checked);
  await page.goto(accountUrl);
  await signOut.waitFor();
  const accountSession = await readSession();
  assert.equal(JSON.parse(accountSession).authMode, 'cookie');
  const otherTab = await mobile.newPage();
  await otherTab.goto(signedOutUrl);
  await otherTab.waitForURL(`${web}/app/workspace.html`);
  await otherTab.evaluate(() => window.cpWebStorage.setItem('test-private-tournament', 'first-account-only'));
  failNextLogout({ ok: false }, 200);
  await signOut.click();
  await page.getByRole('status').filter({ hasText: logoutMessage }).waitFor({ timeout: 3000 });
  assert.equal(page.url(), accountUrl);
  assert.equal(await readSession(), accountSession);
  await signOut.click();
  await Promise.all([page.waitForURL(signedOutUrl), otherTab.waitForURL(signedOutUrl)]);
  assert.equal(await readSession(), null);
  assert.equal(await otherTab.evaluate(() => sessionStorage.getItem('cp.desktop-web.session')), null);
  assert.equal(googleCalls.filter(call => call.path === '/api/auth/logout').length, 4);

  await page.goto(accountUrl);
  await page.getByRole('button', { name: 'Second Google fixture account' }).click();
  await page.waitForURL(`${web}/app/workspace.html`);
  assert.equal(await webAuto.isChecked(), true, 'A different organizer starts with its own default setting.');
  await page.goto(accountUrl);
  await page.getByText(secondUser.name, { exact: true }).waitFor();
  assert.equal(await page.locator('#google-auth-section').isVisible(), false);
  await page.getByRole('link', { name: secondTournament.name }).waitFor();
  assert.equal(await page.getByRole('link', { name: tournament.name }).count(), 0);
  await page.locator('#open-workspace-btn').click();
  await page.waitForURL(`${web}/app/workspace.html`);
  assert.notEqual(JSON.parse(await readSession()).scope, JSON.parse(accountSession).scope);
  assert.equal(await page.evaluate(() => window.cpWebStorage.getItem('test-private-tournament')), null);
  const statusOfFirstTournament = await page.evaluate(async url => (await fetch(url)).status, `${api}/api/v1/cloud/tournaments/${tournament.id}`);
  assert.equal(statusOfFirstTournament, 404);
  await page.evaluate(async url => {
    const request = new Request(url, { method: 'POST', body: 'request-body-fixture' });
    const response = await fetch(request);
    if (!response.ok) throw new Error('Cloud request fixture failed');
  }, `${api}/api/v1/cloud/tournaments`);
  assert.ok(googleCalls.some(call => call.path === '/api/v1/cloud/tournaments' &&
    call.method === 'POST' && call.body === 'request-body-fixture'));
  const rewrittenStatus = await page.evaluate(async () => {
    const request = new Request('https://chess-publisher-hub-api-beta.kyamranbilyal.workers.dev/api/v1/cloud/tournaments', {
      method: 'POST',
      body: 'request-body-fixture'
    });
    return (await fetch(request)).status;
  });
  assert.equal(rewrittenStatus, 200);
  assert.equal(googleCalls.filter(call => call.path === '/api/v1/cloud/tournaments' && call.method === 'POST').length, 2);

  await page.goto(web);
  await page.getByRole('button', { name: secondUser.name }).click();
  failNextLogout({ ok: false }, 200);
  await signOut.click();
  await page.getByRole('status').filter({ hasText: logoutMessage }).waitFor();
  await signOut.click();
  await page.getByRole('link', { name: 'Sign in', exact: true }).waitFor();
  await mobile.close();

  const desktop = await browser.newContext({ viewport: { width: 1440, height: 960 }, serviceWorkers: 'block' });
  const { promise: delayedGoogleConfig, resolve: finishGoogleConfig } = Promise.withResolvers();
  const { calls: tokenCalls } = await configure(desktop, delayedGoogleConfig);
  const portal = await desktop.newPage();
  await portal.goto(`${web}/app/?cloudTournamentId=${tournament.id}`);
  await portal.getByRole('heading', { name: 'Chess-Publisher Web' }).waitFor();
  assert.equal(await portal.getByLabel('Organizer Token').count(), 0);
  finishGoogleConfig(null);
  await portal.getByText('Google Sign-In is temporarily unavailable.', { exact: false }).waitFor();
  const legacyOpener = `${web}/legacy-companion-fixture`;
  await portal.route(legacyOpener, route => route.fulfill({
    contentType: 'text/html',
    body: `<a href="${companion}/?webHandoff=1&amp;cloudTournamentId=${tournament.id}" target="_blank" rel="opener">Arbiter Companion</a>
    <script>
      window.addEventListener('message', event => {
        if (event.origin === '${companion}' && event.data?.type === 'cp:companion-ready') {
          event.source.postMessage({ type: 'cp:web-organizer-token', token: '${token}' }, event.origin);
        }
      });
    </script>`
  }));
  await portal.goto(legacyOpener);
  const [tokenCompanion] = await Promise.all([
    portal.waitForEvent('popup'),
    portal.getByRole('link', { name: 'Arbiter Companion' }).click()
  ]);
  await tokenCompanion.getByRole('heading', { name: 'Arbiter Companion' }).waitFor();
  assert.equal(await tokenCompanion.locator('.companion-topbar').count(), 0);
  assert.equal(await tokenCompanion.getByRole('button', { name: /Publish|Players|Setup/ }).count(), 0);
  assert.equal(tokenCalls.filter(call => call.origin === companion).length, 0,
    'A legacy opener must not grant organizer access to Companion.');
  assert.equal(await tokenCompanion.evaluate(() => window.opener), null);
  await checkWidth(tokenCompanion);

  const oldToken = await desktop.newPage();
  await oldToken.addInitScript(secret => localStorage.setItem('cpstudio.organizerToken.remembered', secret), token);
  await oldToken.goto(companion);
  await oldToken.getByRole('heading', { name: 'Arbiter Companion' }).waitFor();
  assert.equal(await oldToken.evaluate(() => localStorage.getItem('cpstudio.organizerToken.remembered')), null);
  assert.equal(tokenCalls.filter(call => call.origin === companion).length, 0);
  await desktop.close();
  await verifyArbiterSessionRecovery();
  await verifyConditionalArbiterPolling();
  await checkPairingBoundDrafts();
} finally {
  await browser.close();
}

console.log('PASS guest invitation, touch result entry, explicit result submission and corrections, new-round refresh, results-only Companion entry, Web organizer sign-out and retry, account switching and Cloud isolation, blocked legacy organizer handoff.');
