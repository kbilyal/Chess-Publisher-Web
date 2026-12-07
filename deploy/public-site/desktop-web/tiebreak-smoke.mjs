import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

const [url, modules, executablePath] = process.argv.slice(2);
const { chromium } = createRequire(`${modules}/package.json`)('playwright-core');
const browser = await chromium.launch({ executablePath });
const origin = new URL(url).origin;
const user = { id: 'tie-qa', organizerId: 'tie-qa', name: 'Tie-break QA', email: 'tie-qa@example.com' };

const swissOrder = [
  'AOB', 'AOB/F', 'APPO', 'APRO', 'ARO', 'ARO/C1', 'ARO/C2', 'ARO/M1', 'ARO/M2',
  'BH', 'BH/C1', 'BH/C2', 'BH/M1', 'BH/M2', 'BPG', 'BWG', 'DE', 'DE/P',
  'FB', 'FB/C1', 'FB/C2', 'FB/M1', 'FB/M2', 'PS', 'PS/C1', 'PS/C2', 'PTP', 'REP',
  'RTNG', 'RTNG/R', 'SB', 'SB/C1', 'SB/C2', 'STD', 'TPN', 'TPN/R', 'TPR', 'WIN', 'WON'
];
const roundRobinOrder = [
  'DE', 'BPG', 'BWG', 'REP', 'STD', 'SB', 'SB/C1', 'SB/C2', 'RTNG', 'RTNG/R',
  'WIN', 'TPN', 'TPN/R', 'KS', 'KS/L1', 'KS/L2', 'KS/L-1', 'KS/L-2',
  'APPO', 'APRO', 'ARO', 'WON', 'PTP', 'TPR'
];

// Each row comes from the same five-round crosstable. The vectors are in
// pairing-number order. Round 1 includes a scheduled forfeit and player 6 is unrated.
const swissValues = {
  AOB: [12.75, 12.3, 12.2, 12.5, 12, 12.75], 'AOB/F': [12.63, 12.5, 12.3, 12.5, 12.2, 12.63],
  APPO: [1681, 1744, 1759, 1696, 1791, 1681], APRO: [1689, 1749, 1760, 1712, 1785, 1689],
  ARO: [1750, 1700, 1720, 1740, 1760, 1750], 'ARO/C1': [1800, 1775, 1800, 1825, 1850, 1800],
  'ARO/C2': [1850, 1833, 1867, 1900, 1900, 1850], 'ARO/M1': [1750, 1700, 1733, 1767, 1800, 1750],
  'ARO/M2': [0, 1700, 1700, 1800, 1800, 0],
  BH: [11.5, 12.5, 13, 11.5, 14, 11.5], 'BH/C1': [10.5, 11.5, 12, 10.5, 12, 9],
  'BH/C2': [8.5, 9.5, 9.5, 8.5, 9.5, 8], 'BH/M1': [7, 8, 8.5, 7, 8.5, 5.5], 'BH/M2': [2.5, 2.5, 2.5, 2.5, 2.5, 2],
  BPG: [2, 3, 2, 3, 2, 2], BWG: [1, 1, 0, 2, 0, 1], DE: [0, 1, 0, 0, 0, 2], 'DE/P': [0, 1, 0, 0, 0, 2],
  FB: [12, 12, 13, 12, 13.5, 12], 'FB/C1': [10.5, 10.5, 11.5, 10.5, 11.5, 9.5],
  'FB/C2': [8.5, 8.5, 9, 8.5, 9, 8], 'FB/M1': [7.5, 7.5, 8.5, 7.5, 8.5, 6.5], 'FB/M2': [2.5, 2.5, 3, 2.5, 3, 2],
  PS: [11.5, 9, 4.5, 11.5, 3, 5.5], 'PS/C1': [10.5, 8, 4.5, 10.5, 3, 5.5], 'PS/C2': [8.5, 6.5, 4, 8.5, 3, 5.5],
  PTP: [1847, 1699, 1626, 1938, 1462, 1847], REP: [5, 5, 5, 5, 5, 4],
  RTNG: [2000, 1900, 1800, 1700, 1600, 0], 'RTNG/R': [-2000, -1900, -1800, -1700, -1600, 0],
  SB: [7.75, 5.5, 6, 7.25, 2, 4.5], 'SB/C1': [6.75, 4.5, 6, 6.25, 0, 3.5], 'SB/C2': [6.75, 3.5, 4.75, 4.25, 0, 2.5],
  STD: [3.5, 2.5, 2, 3.5, 1, 2.5], TPN: [-1, -2, -3, -4, -5, -6], 'TPN/R': [1, 2, 3, 4, 5, 6],
  TPR: [1845, 1700, 1648, 1889, 1520, 1845], WIN: [3, 2, 1, 3, 1, 2], WON: [2, 2, 1, 3, 1, 2]
};
const roundRobinValues = {
  ...swissValues,
  WON: [3, 2, 1, 3, 1, 2],
  KS: [2.5, 1, 2, 1.5, 0, 1],
  'KS/L1': [0.5, 1, 1, 0.5, 0, 0], 'KS/L2': [0.5, 1, 1, 0.5, 0, 0],
  'KS/L-1': [2.5, 1.5, 2, 2.5, 1, 1.5], 'KS/L-2': [2.5, 1.5, 2, 2.5, 1, 1.5]
};
const rounds = [
  [[1, 6, '1F - 0F'], [2, 5, '1 - 0'], [3, 4, '0 - 1']],
  [[5, 1, '0 - 1'], [6, 4, '0 - 1'], [2, 3, '½ - ½']],
  [[1, 4, '½ - ½'], [5, 3, '1 - 0'], [6, 2, '1 - 0']],
  [[3, 1, '1 - 0'], [4, 2, '0 - 1'], [5, 6, '0 - 1']],
  [[1, 2, '1 - 0'], [3, 6, '½ - ½'], [4, 5, '1 - 0']]
];

try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  // Keep the tournament local to the isolated browser. Fixture requests cover
  // session bootstrap. No test score or configuration is sent to production.
  await page.route('https://**/*', route => {
    const target = new URL(route.request().url());
    if (target.origin === origin) {
      return ['GET', 'HEAD'].includes(route.request().method()) ? route.continue() : route.abort();
    }
    if (target.hostname === 'accounts.google.com') return route.fulfill({ contentType: 'application/javascript', body: '' });
    if (!['api.chess-publisher.org', 'chess-publisher-hub-api-beta.kyamranbilyal.workers.dev'].includes(target.hostname)) {
      return route.abort();
    }
    const headers = {
      'access-control-allow-origin': origin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'GET, OPTIONS',
      'access-control-allow-headers': 'Authorization, Content-Type, X-Client-Version, X-Expected-Revision, X-Expected-Organizer',
    };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (route.request().method() !== 'GET') return route.fulfill({ status: 503, headers, json: { ok: false } });
    return route.fulfill({ headers, json: { ok: true, authenticated: true, user, organizer: { id: user.organizerId },
      tournaments: [], revision: 0, settings: { autoSaveSync: false } } });
  });
  const scope = createHash('sha256').update(user.organizerId).digest('hex');
  await page.addInitScript(({ user, scope }) => {
    sessionStorage.setItem('cp.desktop-web.session', JSON.stringify({ authMode: 'cookie', scope, user }));
  }, { user, scope });
  await page.goto(new URL('workspace.html', url).href);
  await page.locator('#firstTournamentName').fill('Tie-break QA');
  await page.locator('#cpNewTournamentCreateBtn').click();
  await page.locator('#main').waitFor();

  async function installTournament(format, playedRounds) {
    await page.evaluate(({ format, playedRounds }) => {
      const t = getCurrentTournament();
      t.settings.tournamentFormat = format;
      t.settings.pairingSystem = format.includes('Round Robin') ? 'Round Robin - Berger Tables' : 'FIDE Dutch System';
      t.settings.rounds = 5;
      setVal('tournamentFormat', format);
      setVal('pairingSystem', t.settings.pairingSystem);
      setVal('rounds', '5');
      t.regulations.format = format;
      t.regulations.tieBreaks = [];
      t.regulations.tieBreakOptions = {};
      t.regulations.tunxImportedTieBreakNames = [];
      delete t.tieBreakRatingPolicy;
      t.players = [2000, 1900, 1800, 1700, 1600, 0].map((rating, i) => ({
        name: 'Player ' + (i + 1), localKey: 'tie-' + (i + 1), pairingNumber: i + 1, rating, fed: 'FID'
      }));
      t.pairings.liveBoards = Object.fromEntries(playedRounds.map((round, i) => [i + 1, round.map(([white, black, result], board) => ({
        board: board + 1, whiteKey: 'tie-' + white, blackKey: 'tie-' + black, result
      }))]));
      renderTieBreakPriorityManager();
    }, { format, playedRounds });
  }

  const menu = page.locator('#tieBreakAddSelect');
  async function readMenu() {
    return menu.evaluate(select => Array.from(select.options, option => {
      const value = option.value;
      const code = value.match(/\(([A-Z]+(?:[-/][A-Z0-9+-]+)?)\)(?: \[\d+\])?$/)?.[1]?.replace(/^(BH|SB)-/, '$1/');
      return { value, code: code || ({ 84: 'BH', 85: 'SB' })[value.match(/Tie-Break \(2023\) \[(\d+)\]$/)?.[1]] || value,
        group: option.parentElement.label };
    }));
  }

  async function calculate(criteria) {
    return page.evaluate(criteria => {
      const t = getCurrentTournament();
      return Object.fromEntries(Object.entries(criteria).map(([code, tie]) => {
        t.regulations.tieBreaks = [tie];
        const standings = calculateFinalStandings();
        if (standings.tieList[0] !== tie) throw new Error(tie + ' disappeared from the priority list');
        const values = [...standings.players].sort((a, b) => a.id - b.id).map(player => standingTieBreakValue(player, tie) + 0);
        return [code, values];
      }));
    }, criteria);
  }

  const catalogues = {};
  for (const [format, order, expected, checklistCount] of [
    ['Individual Swiss', swissOrder, swissValues, 39], ['Individual Round Robin', roundRobinOrder, roundRobinValues, 18],
  ]) {
    await installTournament(format, rounds);
    const entries = await readMenu();
    assert.deepEqual(entries.map(({ code }) => code), order, format + ' menu order');
    assert.deepEqual(entries.map(({ group }, i) => group === 'TEC verification checklist' && i < checklistCount),
      entries.map((_, i) => i < checklistCount), format + ' checklist grouping');
    const criteria = Object.fromEntries(entries.map(({ code, value }) => [code, value]));
    catalogues[format] = criteria;
    const values = await calculate(criteria);
    for (const code of order) assert.deepEqual(values[code], expected[code], format + ' ' + code);
    console.log(`${format}: ${order.length} menu entries and their standings values verified.`);
  }

  const swiss = catalogues['Individual Swiss'];
  const rr = catalogues['Individual Round Robin'];

  // Send the generated TRF and selected values to the shipping Gacrux
  // worker. The menu matrix above also covers criteria with no exact mapping.
  for (const [mode, format] of [['swiss', 'Individual Swiss'], ['rr', 'Individual Round Robin']]) {
    await installTournament(format, rounds);
    const confirmations = await page.evaluate(async ({ mode, criteria }) => {
      const tournament = getCurrentTournament();
      const checked = {};
      for (const [code, tie] of Object.entries(criteria)) {
        tournament.regulations.tieBreaks = [tie];
        const { descriptors, supportedPairs, unratedRating, unsupported } = window.__cpTieBreakCheckerMapping.plan();
        if (unsupported.length || supportedPairs.length !== 1) continue;
        const { descriptor } = supportedPairs[0];
        const standings = calculateFinalStandings();
        const trf = window.__cpTrfCompliance.build(26, 5, { strict: false, profile: 'itdx' }).text;
        const expected = standings.players.map((player, index) => ({
          startNo: player.id,
          rank: index + 1,
          values: descriptor.startsWith('DE') ? {} : { [descriptor]: standingTieBreakValue(player, tie) },
        }));
        const request = { trf, mode, round: 5, tieBreaks: descriptors, expected, unratedRating };
        const response = await window.cpDesktopWebEngine('/tiebreak-checker/check', { body: JSON.stringify(request) });
        const result = await response.json();
        checked[code] = { descriptor, pass: response.ok && result.check === true, problems: result.mismatches || result.error };
      }
      return checked;
    }, { mode, criteria: catalogues[format] });
    const required = mode === 'swiss'
      ? [['STD', 'STD'], ['FB/C2', 'FB/C2'], ['AOB/F', 'AOB/F'], ['ARO/M1', 'ARO/M1'], ['DE/P', 'DE/P']]
      : [['STD', 'STD'], ['SB/C2', 'SB/C2/P'], ['KS/L1', 'KS/L+1'], ['KS/L2', 'KS/L+2'], ['KS/L-2', 'KS/L-2']];
    for (const [code, descriptor] of required) assert.equal(confirmations[code]?.descriptor, descriptor, mode + ' ' + code);
    assert.equal(Object.keys(confirmations).length, mode === 'swiss' ? 35 : 17);
    for (const [code, result] of Object.entries(confirmations)) {
      assert.equal(result.pass, true, mode + ' Gacrux ' + code + ' ' + JSON.stringify(result.problems));
    }
    console.log(mode + ' Gacrux verification passed for ' + Object.keys(confirmations).length + ' selected mappings.');
  }

  await installTournament('Individual Round Robin', []);
  await menu.selectOption(rr['SB/C2'], { force: true });
  await page.locator('.tie-break-add-btn').click();
  await page.waitForFunction(tie => getTournamentTieBreakPriority()[0] === tie, rr['SB/C2']);
  assert.deepEqual(await page.evaluate(() => getTournamentTieBreakPriority()), [rr['SB/C2']]);
  assert.ok(!(await readMenu()).some(entry => entry.code === 'SB/C2'));
  await page.evaluate(criteria => {
    getCurrentTournament().regulations.tieBreaks = criteria;
    renderTieBreakPriorityManager();
  }, [rr['KS/L2'], rr.DE, rr.STD, rr.WIN, rr.TPN, rr['SB/C2']]);
  assert.equal(await menu.isDisabled(), true);
  assert.deepEqual(await page.evaluate(() => getTournamentTieBreakPriority()), [rr['KS/L2'], rr.DE, rr.STD, rr.WIN, rr.TPN, rr['SB/C2']]);

  const openSettings = async tie => {
    await page.evaluate(tie => {
      getCurrentTournament().regulations.tieBreaks = [tie];
      openTieBreakSettingsModal(0);
    }, tie);
    await page.locator('#tieBreakSettingsModal').waitFor();
  };
  const saveSettings = async () => {
    await page.locator('#tieBreakSettingsSave').click();
    const settings = page.locator('#tieBreakSettingsModal');
    const confirmation = page.locator('#appMessageModal');
    await page.waitForFunction(() => getComputedStyle(document.getElementById('tieBreakSettingsModal')).display === 'none'
      || getComputedStyle(document.getElementById('appMessageModal')).display !== 'none');
    if (await confirmation.isVisible()) {
      assert.match(await confirmation.innerText(), /FIDE Warning Level 4/);
      await page.locator('#appMessageOk').click();
      await confirmation.getByText(/FINAL CONFIRMATION/).waitFor();
      await page.locator('#appMessageOk').click();
    }
    await settings.waitFor({ state: 'hidden' });
  };

  await installTournament('Individual Round Robin', rounds);
  await openSettings(rr['SB/C2']);
  assert.match(await page.locator('#tieBreakSettingsBody').innerText(), /Cut-2/);
  assert.equal(await page.locator('#tbOptCountForfeitsBuchholzRR').isDisabled(), true);
  await page.evaluate(() => closeTieBreakSettingsModal());
  await openSettings(rr.KS);
  await page.locator('#tbOptKoyaLimit').fill('0');
  await saveSettings();
  assert.deepEqual((await calculate({ KS: rr.KS })).KS, swissValues.STD);
  await openSettings(rr.RTNG);
  assert.equal(await page.locator('#cpBeta73RatingPolicyMode').isVisible(), true);
  assert.equal(await page.locator('#tbOptUnratedRating80').count(), 0);
  await page.evaluate(() => closeTieBreakSettingsModal());

  await installTournament('Individual Swiss', rounds);
  await openSettings(swiss['DE/P']);
  assert.equal(await page.locator('#tbOptCountForfeitsDirect').isChecked(), true);
  assert.equal(await page.locator('#tbOptCountForfeitsDirect').isDisabled(), true);
  await page.evaluate(() => closeTieBreakSettingsModal());
  await openSettings(swiss['ARO/M2']);
  assert.match(await page.locator('#tieBreakSettingsBody').innerText(), /Median-2/);
  assert.equal(await page.locator('#tbOptAroDiscardBest').isVisible(), false);
  await page.evaluate(() => closeTieBreakSettingsModal());

  await openSettings(swiss.ARO);
  await page.locator('#tbOptUnratedRating80').fill('0');
  await page.locator('#tieBreakSettingsBody summary').click();
  await page.locator('#tbOptAroDiscardBest').fill('1');
  await page.locator('#tbOptAroDiscardWorst').fill('1');
  await saveSettings();
  assert.equal((await calculate({ ARO: swiss.ARO })).ARO[1], 1750);
  await openSettings(swiss.TPR);
  await page.locator('#tbOptUnratedRating88').fill('2000');
  await saveSettings();
  assert.equal((await calculate({ TPR: swiss.TPR })).TPR[1], 1820);
  const ratingPlan = await page.evaluate(ties => {
    const t = getCurrentTournament();
    t.regulations.tieBreaks = ties;
    setTieBreakOptions(ties[0], { unratedRating: 1500 });
    const plan = window.__cpTieBreakCheckerMapping.plan();
    return { supported: plan.descriptors, unsupported: plan.unsupported.map(item => item.tie) };
  }, [swiss.ARO, swiss.TPR, swiss.BH]);
  assert.deepEqual(ratingPlan, { supported: ['PTS', 'BH'], unsupported: [swiss.ARO, swiss.TPR] });

  for (const [code, index, difference] of [['BH', 5, 1], ['FB', 5, 0.5]]) {
    const tie = swiss[code];
    const before = (await calculate({ [code]: tie }))[code][index];
    await openSettings(tie);
    await page.locator('#tieBreakSettingsBody summary').click();
    await page.locator('#tbOptCountForfeitsBuchholz').check();
    await saveSettings();
    assert.equal((await calculate({ [code]: tie }))[code][index] - before, difference, code + ' counts scheduled forfeits');
  }

  const compatibility = 'Special Gamepoints for white/black [76]';
  await page.evaluate(tie => {
    getCurrentTournament().regulations.tunxImportedTieBreakNames = [tie];
    renderTieBreakPriorityManager();
  }, compatibility);
  assert.equal((await readMenu()).at(-1).value, compatibility);
  await openSettings(compatibility);
  for (const [field, value] of Object.entries({ WhiteWin: 7, BlackWin: 5, WhiteDraw: 3, BlackDraw: 2, Loss: -1 })) {
    await page.locator('#tbOptSgp' + field).fill(String(value));
  }
  await saveSettings();
  assert.equal((await calculate({ SGP: compatibility })).SGP[0], 14);

  await page.evaluate(() => {
    getCurrentTournament().players[0].longEventRatingHistory = [
      { fromRound: 1, toRound: 3, rating: 2100, periodId: 'start' },
      { fromRound: 4, toRound: 5, rating: 2300, periodId: 'finish' }
    ];
  });
  assert.equal((await calculate({ RTNG: swiss.RTNG })).RTNG[0], 2100);
  await openSettings(swiss.RTNG);
  await page.locator('#cpBeta73RatingPolicyMode').selectOption('ROUND_EFFECTIVE');
  await page.locator('#tieBreakSettingsSave').click();
  await page.locator('#appMessageCancel').click();
  assert.equal(await page.evaluate(() => window.cpBeta73.config().mode), 'FIDE_FIRST');
  assert.equal(await page.locator('#tieBreakSettingsModal').isVisible(), true);
  await saveSettings();
  assert.equal((await calculate({ RTNG: swiss.RTNG })).RTNG[0], 2300);
  assert.equal(await page.evaluate(tie => {
    getCurrentTournament().regulations.tieBreaks = [tie];
    return window.__cpTieBreakCheckerMapping.plan().unsupported[0]?.reason;
  }, swiss.TPR), 'The checker input contains one rating per player and cannot verify stored historical rating periods.');
  await openSettings(swiss.RTNG);
  await page.locator('#cpBeta73RatingPolicyMode').selectOption('USER_SELECTED');
  await page.locator('.cpBeta73PlayerSelection').selectOption('start');
  await saveSettings();
  assert.equal((await calculate({ RTNG: swiss.RTNG })).RTNG[0], 2100);

  const encounter = [
    [[1, 2, '0F - 1F'], [3, 4, '½ - ½']],
    [[1, 3, '1 - 0'], [2, 4, '0 - 1']],
  ];
  await installTournament('Individual Swiss', encounter);
  const values = await calculate({ DE: swiss.DE, 'DE/P': swiss['DE/P'], WIN: swiss.WIN, WON: swiss.WON, BPG: swiss.BPG, BWG: swiss.BWG });
  assert.equal(values.DE[1], 0);
  assert.equal(values['DE/P'][1], 2);
  for (const [code, withForfeits, expected] of [['DE', true, 2], ['WIN', false, 0], ['WON', true, 1], ['BPG', true, 1], ['BWG', true, 1]]) {
    await openSettings(swiss[code]);
    const field = code === 'DE' ? '#tbOptCountForfeitsDirect' : '#tbOptCountForfeits68';
    await page.locator(field).setChecked(withForfeits);
    await saveSettings();
    assert.equal((await calculate({ [code]: swiss[code] }))[code][1], expected, code + ' forfeit option');
  }

  const strongerForfeitOpponent = structuredClone(rounds);
  strongerForfeitOpponent[1][1][2] = '1 - 0';
  strongerForfeitOpponent[4][1][2] = '0 - 1';
  await installTournament('Individual Swiss', strongerForfeitOpponent);
  const sbCut2 = swiss['SB/C2'];
  const sbBefore = (await calculate({ SB: sbCut2 })).SB[0];
  await openSettings(sbCut2);
  await page.locator('#tieBreakSettingsBody summary').click();
  await page.locator('#tbOptCountForfeitsBuchholz').check();
  await saveSettings();
  assert.equal((await calculate({ SB: sbCut2 })).SB[0] - sbBefore, 0.5);

  await installTournament('Individual Swiss', [rounds[0]]);
  assert.equal((await calculate({ PS: swiss.PS })).PS[0], 1, 'Progressive score excludes future rounds');
  const pendingFinal = rounds.map((round, i) => i === 4 ? round.map(([w, b]) => [w, b, '']) : round);
  await installTournament('Individual Swiss', pendingFinal);
  assert.deepEqual((await calculate({ FB: swiss.FB })).FB, swissValues.FB, 'Fore Buchholz projects pending final pairings');

  await installTournament('Individual Round Robin', []);
  await page.evaluate(async ties => {
    const t = getCurrentTournament();
    t.regulations.tieBreaks = ties;
    setTieBreakOptions(ties[1], { koyaLimitPercent: 0 });
    if (await cpFlushPersistence() === false) throw new Error('Tie-break checkpoint failed');
  }, [rr['SB/C2'], rr.KS, rr['TPN/R']]);
  await page.reload();
  await page.waitForFunction(() => getCurrentTournament()?.settings?.tournamentFormat === 'Individual Round Robin');
  assert.deepEqual(await page.evaluate(() => {
    const ties = getTournamentTieBreakPriority();
    return { ties, koya: getTieBreakOptions(ties[1]).koyaLimitPercent };
  }), { ties: [rr['SB/C2'], rr.KS, rr['TPN/R']], koya: 0 });
  assert.deepEqual(errors, []);
  console.log('Tie-break add, priority, calculation options, and reload regressions passed.');
} finally {
  await browser.close();
}
