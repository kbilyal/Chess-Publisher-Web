import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const [url, modules, executablePath] = process.argv.slice(2);
const { chromium } = createRequire(`${modules}/package.json`)('playwright-core');
const browser = await chromium.launch({ executablePath });
const page = await browser.newPage();
const origin = new URL(url).origin;
const search = '#fideSearch';
const results = '#fideResults';

try {
  const user = { id: 'usr_fide_ci', email: 'fide-ci@example.com', name: 'FIDE CI', organizerId: 'ci-fide-organizer' };
  await page.addInitScript(({ user: u, scope }) => {
    if (!sessionStorage.getItem('cp.desktop-web.session')) {
      sessionStorage.setItem('cp.desktop-web.session', JSON.stringify({ authMode: 'cookie', scope, user: u }));
    }
  }, { user, scope: 'f'.repeat(64) });
  await page.route('https://accounts.google.com/**', route =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: '' })
  );
  const handleApiRoute = route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = {
      'access-control-allow-origin': origin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
      'access-control-allow-headers': 'Authorization, Content-Type, X-Client-Version, X-Expected-Revision, X-Expected-Organizer'
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (path === '/api/auth/me') {
      return route.fulfill({ json: { ok: true, authenticated: true, user }, headers });
    }
    return route.fulfill({
      json: { ok: true, organizer: { id: 'ci-fide-organizer', displayName: 'FIDE CI' }, tournaments: [] },
      headers
    });
  };
  await page.route('https://api.chess-publisher.org/**', handleApiRoute);
  await page.route('https://chess-publisher-hub-api-beta.kyamranbilyal.workers.dev/**', handleApiRoute);
  const directoryRequests = [];
  await page.route('https://lichess.org/api/fide/player/*', route => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1);
    directoryRequests.push(id);
    return route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { id: 1503014, name: 'Carlsen, Magnus', federation: 'NOR', gender: 'M', year: 1990, title: 'GM', standard: 2819, rapid: 2801, blitz: 2860 },
    });
  });
  await page.goto(new URL('workspace.html', url).href);
  const name = page.getByRole('textbox', { name: 'Tournament name', exact: true });
  await name.fill('FIDE lookup test');
  await name.press('Enter');
  await page.locator('#createScreen').waitFor({ state: 'hidden' });
  await page.locator('#tabRegistration').click();
  assert.equal(await page.evaluate(() => {
    cpBeta98.installSearchIntegration();
    return window.queueFideSearch === cpBeta98R7.queueUnifiedSearch;
  }), true, 'The startup retry must leave the unified renderer in charge.');

  async function type(query) {
    await page.locator(search).fill(query);
  }

  await type('Carlsen');
  await page.locator(results).filter({ hasText: 'No player found' }).waitFor({ state: 'attached' });

  assert.deepEqual(await page.evaluate(async () => {
    const config = cpBeta98R7.readConfig();
    cpBeta98R7.saveConfig({ ...config, directory: false });
    try { return await cpBeta98R7.unifiedSearch('1503014'); }
    finally { cpBeta98R7.saveConfig(config); }
  }), [], 'Respect the setting that excludes the online directory.');
  assert.deepEqual(directoryRequests, []);

  await type('1503014');
  await page.locator(results).filter({ hasText: 'FIDE Standard: 2819' }).waitFor({ state: 'attached' });
  assert.deepEqual(directoryRequests, ['1503014']);
  assert.deepEqual(await page.evaluate(() => cpBeta98R7.unifiedSearch('123456789')), [], 'The directory must return the requested ID.');
  await type('Carlsen');
  await page.locator(results).filter({ hasText: 'No player found' }).waitFor({ state: 'attached' });

  const updated = await page.evaluate(async () => {
    const row = (id, name, rating) =>
      String(id).padEnd(15) + name.padEnd(61) + `NOR M GM ${rating} 0 10 1990`;
    const fillers = Array.from({ length: 5100 }, (_, i) => row(3000000 + i, `Test player ${i}`, 1600));
    const list = rating => ['ID Name', ...fillers, row(1503014, 'Carlsen, Magnus', rating)].join('\n');
    return cpBeta72RatingLists.updateRatingLists({
      manual: false,
      stagedTexts: { std: list(2823), rapid: list(2801), blitz: list(2860) },
    });
  });
  assert.equal(updated, true);
  await page.locator(results).filter({ hasText: 'Carlsen, Magnus' }).waitFor({ state: 'attached' });
  await type('1503014');
  await page.locator(results).filter({ hasText: 'FIDE Standard: 2823' }).waitFor({ state: 'attached' });
  assert.deepEqual(directoryRequests, ['1503014', '123456789'], 'Use the active monthly list when it has the exact ID.');

  const saved = await page.evaluate(async () => {
    const db = await openFideCacheDb();
    const activeKey = 'rating-lists:active-generation:v3';
    const cache = window.cpWebFideCache;
    const read = key => cache.read(db, FIDE_CACHE_STORE, key);
    const active = await read(activeKey);
    // Deliberately fail in the second chunk of a new write after the first was queued.
    const rows = Array.from({ length: 5001 }, () => ({ fideId: '1503014' }));
    rows.at(-1).invalid = () => {};
    let rejected;
    try {
      await cache.write(db, FIDE_CACHE_STORE, 'failed-update', { rows }, {
        key: activeKey,
        pointer: { generationKey: 'failed-update' },
      });
    } catch (error) {
      rejected = error.name;
    }
    const previousFormat = { generationId: 'legacy-test', rows: [{ fideId: '1503014' }] };
    await new Promise((resolve, reject) => {
      const tx = db.transaction(FIDE_CACHE_STORE, 'readwrite');
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
      tx.objectStore(FIDE_CACHE_STORE).put(previousFormat, 'legacy-test');
    });
    return {
      rejected,
      abortedGeneration: await read('failed-update'),
      activeAfterFailure: (await read(activeKey)).generationKey,
      activeBeforeFailure: active.generationKey,
      rows: (await read(active.generationKey)).rows.length,
      legacy: await read('legacy-test'),
    };
  });
  assert.equal(saved.rejected, 'DataCloneError');
  assert.equal(saved.abortedGeneration, null);
  assert.equal(saved.activeAfterFailure, saved.activeBeforeFailure);
  assert.equal(saved.rows, 5101);
  assert.deepEqual(saved.legacy, { generationId: 'legacy-test', rows: [{ fideId: '1503014' }] });

  await page.reload();
  await page.locator('#tabRegistration').click();
  await type('Magnus Carlsen');
  await page.locator(results).filter({ hasText: 'Carlsen, Magnus' }).waitFor({ state: 'attached' });

  // Verify Hub FIDE directory endpoint returns unrated players reliably alongside local monthly rated list
  let mockFideSearchEnabled = true;
  await page.route('https://api.chess-publisher.org/api/v1/fide/search*', route => {
    if (!mockFideSearchEnabled) return route.fallback();
    const u = new URL(route.request().url());
    const q = (u.searchParams.get('q') || '').toLowerCase();
    const all = [
      { fideId: 2935236, name: 'Bilyal, Kyamran', federation: 'BUL', gender: 'm', birth: '1989', ratingStandard: 1743, ratingRapid: 1772, ratingBlitz: 1770 },
      { fideId: 2939924, name: 'Chakar, Bilyal', federation: 'BUL', gender: 'm', birth: '2013', ratingStandard: 0, ratingRapid: 0, ratingBlitz: 0 }
    ];
    const players = q.includes('chakar') ? [all[1]] : q.includes('bilyal') ? all : [];
    return route.fulfill({
      status: 200,
      headers: {
        'access-control-allow-origin': origin,
        'access-control-allow-credentials': 'true'
      },
      json: { ok: true, query: q, count: players.length, players }
    });
  });

  await type('Bilyal Chakar');
  await page.locator(results).filter({ hasText: 'Chakar, Bilyal' }).filter({ hasText: '2939924' }).waitFor({ state: 'attached' });
  await type('Bilyal');
  await page.locator(results).filter({ hasText: 'Chakar, Bilyal' }).filter({ hasText: 'Bilyal, Kyamran' }).waitFor({ state: 'attached' });
  mockFideSearchEnabled = false;

  // Use a verified date-specific fixture where one player has Rapid and the
  // other uses the Effective Rapid fallback to Standard.
  await page.evaluate(async () => {
    const periodKey = '2024-12';
    const ids = ['3000000', '3000001'];
    const db = await openFideCacheDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(FIDE_CACHE_STORE, 'readwrite');
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
      const store = tx.objectStore(FIDE_CACHE_STORE);
      for (const [type, ratings] of [
        ['rapid', { [ids[0]]: 1825, [ids[1]]: 0 }],
        ['std', { [ids[0]]: 1890, [ids[1]]: 1610 }]
      ]) {
        store.put({ version: 1, type, periodKey, queriedIds: ids, ratings }, cpBeta53.cacheKey(type, periodKey));
      }
    });
    const t = getCurrentTournament();
    t.settings.startDate = `${periodKey}-07T10:00`;
    t.settings.endDate = `${periodKey}-08T10:00`;
    t.players = [
      { fideId: ids[0], name: 'Rapid Rating Fixture', rating: 1450, officialRating: 1450, pairingNumber: 2 },
      { fideId: ids[1], name: 'Standard Fallback Fixture', rating: 1500, officialRating: 1500, pairingNumber: 1 }
    ];
    for (const p of t.players) p.ratingListSnapshot = { rapid: p.rating };
    refreshEverything();
    await fileSaveTournament(true);
  });
  const startingRating = name => page.locator('#registeredBody tr').filter({ hasText: name }).locator('td').nth(3);
  const firstPlayer = 'Rapid Rating Fixture';
  const secondPlayer = 'Standard Fallback Fixture';
  const startingNumbers = await page.evaluate(() => getCurrentTournament().players.map(p => p.pairingNumber));
  const report = page.locator('#registeredFideUpdateResult');
  const selection = page.locator('#cpBeta89SubsetRows');
  const preview = async () => {
    await page.locator('#registeredFideUpdateTest').click();
    await report.filter({ hasText: 'Test complete' }).waitFor();
  };
  const apply = async () => {
    await page.locator('#registeredFideUpdateApply').click();
    await page.locator('#appMessageModal').filter({ hasText: 'Update complete' }).waitFor();
    await page.locator('#appMessageOk').click();
  };

  await page.locator('#btnUpdateRegisteredFromFide').click();
  await page.locator('#ratingListReviewBody').filter({ hasText: firstPlayer }).waitFor();
  await page.getByRole('button', { name: 'Apply Selected Updates…' }).click();
  await page.locator('#registeredFideUpdateRapid').check();
  for (const id of ['registeredFideFieldK', 'registeredFideFieldBirth', 'registeredFideFieldSex']) {
    await page.locator(`#${id}`).uncheck();
  }
  await preview();
  assert.equal(await startingRating(firstPlayer).textContent(), '1450', 'Preview must leave the Starting List untouched.');
  await selection.getByRole('checkbox', { name: new RegExp(secondPlayer) }).uncheck();
  await apply();
  assert.equal(await startingRating(firstPlayer).textContent(), '1825', 'Applying Effective Rapid must update the Starting List.');
  assert.equal(await startingRating(secondPlayer).textContent(), '1500', 'Respect the selected set of players.');

  const startingListOption = page.locator('#registeredFideUpdateStartingListRating');
  assert.equal(await startingListOption.isChecked(), true);
  await startingListOption.uncheck();
  await preview();
  await apply();
  assert.equal(await page.evaluate(() => getCurrentTournament().players[1].officialRating), 1610);
  assert.equal(await startingRating(secondPlayer).textContent(), '1500', 'An official-only update keeps the existing Starting List rating.');

  await startingListOption.check();
  await preview();
  await selection.getByText('Starting List Rating: 1500 → 1610').waitFor();
  await apply();
  assert.equal(await startingRating(secondPlayer).textContent(), '1610', 'An already-current Official Rating must not hide a stale Starting List rating.');
  assert.equal(await page.evaluate(() => getPairingEngineConfig().firstRoundRegistrationNeedsResort), true);
  assert.deepEqual(await page.evaluate(() => getCurrentTournament().players.map(p => p.pairingNumber)), startingNumbers);
  await page.locator('#registeredFideUpdateClose').click();
  await page.reload();
  await page.locator('#tabRegistration').click();
  assert.equal(await startingRating(firstPlayer).textContent(), '1825');
  assert.equal(await startingRating(secondPlayer).textContent(), '1610');

  console.log('Web FIDE search, cache activation, rollback, reload, and reviewed Starting List updates passed.');
} finally {
  await browser.close();
}
