import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { referenceEncounter, referenceStandings } from './reference.mjs';
import { runGolden } from './golden.mjs';

const {
  AUDIT_URL = 'http://127.0.0.1:8793/app/',
  AUDIT_PLAYWRIGHT = '.git/audit-browser',
  AUDIT_ARTIFACTS = 'audit-artifacts',
  AUDIT_BROWSER = 'chromium',
  AUDIT_MODE = 'named',
  AUDIT_COUNT = AUDIT_MODE === 'random' ? '1000' : '0',
  AUDIT_SEED = '10000',
  AUDIT_EXECUTABLE,
  AUDIT_NATIVE_GACRUX,
  AUDIT_PYTHON = 'python3'
} = process.env;
const browsers = createRequire(resolve(AUDIT_PLAYWRIGHT, 'package.json'))('playwright');
const origin = new URL(AUDIT_URL).origin;
mkdirSync(AUDIT_ARTIFACTS, { recursive: true });

const named = [
  ['small even', 8, 5], ['small odd', 9, 5], ['youth', 24, 7],
  ['odd rapid', 51, 7], ['standard open', 64, 9], ['medium rapid', 100, 9],
  ['international', 151, 11], ['stress', 250, 11], ['extreme', 500, 13],
  ['identical score', 32, 7, 1], ['high draws', 64, 9, .8],
  ['accelerated', 128, 9, .3, true]
];
const specs = named.map((entry, i) => ({ entry, seed: i + 1 })).filter(({ seed }) =>
  AUDIT_MODE === 'named' || (AUDIT_MODE === 'extreme' && seed === 9) ||
  (AUDIT_MODE === 'supported' && seed !== 9) || (AUDIT_MODE === 'performance' && (seed === 7 || seed === 8)));
if (AUDIT_MODE === 'requested') specs.push({ seed: 30020, entry: ['requested Swiss', 300, 9] });
for (let seed = +AUDIT_SEED; seed < +AUDIT_SEED + +AUDIT_COUNT; seed++) {
  const random = generator(seed);
  specs.push({ seed, entry: ['random', 8 + Math.floor(random() * 15), 3 + Math.floor(random() * 3), random() * .8] });
}

const stats = {
  browser: AUDIT_BROWSER, modes: AUDIT_MODE, seeds: [], completedTournaments: 0,
  games: 0, playerRoundStandings: 0, checks: 0, comparisonsFailed: 0, pendingSnapshots: 0,
  reloadedSnapshots: 0, goldenPassed: 0, goldenFailed: 0, pairingChecks: {}, failures: {}, standingsMs: [], rssBytes: 0
};
const fileTag = `${AUDIT_BROWSER}-${AUDIT_MODE}-${AUDIT_SEED}`;
const browser = await browsers[AUDIT_BROWSER].launch({
  ...(AUDIT_EXECUTABLE ? { executablePath: AUDIT_EXECUTABLE } : {})
});
const context = await browser.newContext({
  viewport: process.env.AUDIT_MOBILE === '1' ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  serviceWorkers: 'block'
});
await context.route('**/*', route => {
  const req = route.request();
  const url = new URL(req.url());
  if (url.origin === origin && ['GET', 'HEAD'].includes(req.method())) return route.continue();
  if (url.hostname === 'accounts.google.com') return route.fulfill({ contentType: 'application/javascript', body: '' });
  if (['api.chess-publisher.org', 'chess-publisher-hub-api-beta.kyamranbilyal.workers.dev'].includes(url.hostname)) {
    const headers = {
      'access-control-allow-origin': origin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'GET, OPTIONS',
      'access-control-allow-headers': req.headers()['access-control-request-headers'] || 'Authorization, Content-Type'
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (req.method() === 'GET') return route.fulfill({ headers, json: {
      ok: true, authenticated: true, user, organizer: { id: user.organizerId },
      tournaments: [], revision: 0, settings: { autoSaveSync: false }
    } });
    return route.fulfill({ status: 503, headers, json: { ok: false } });
  }
  return route.abort();
});
const user = { id: 'tie-audit', organizerId: 'tie-audit', name: 'TEST ONLY', email: 'tie-audit@example.invalid' };
const scope = createHash('sha256').update(user.organizerId).digest('hex');
const page = await context.newPage();
await page.addInitScript(({ user, scope }) => {
  sessionStorage.setItem('cp.desktop-web.session', JSON.stringify({ authMode: 'cookie', scope, user }));
}, { user, scope });

function generator(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function saveEvidence(label, data) {
  writeFileSync(resolve(AUDIT_ARTIFACTS, `${fileTag}-${label}.json`), JSON.stringify(data, null, 2));
}

function recordFailure(kind, fixture) {
  stats.failures[kind] = (stats.failures[kind] || 0) + 1;
  if (stats.failures[kind] === 1) {
    const filename = kind.replace(/[^\w-]/g, '_');
    writeFileSync(resolve(AUDIT_ARTIFACTS, `${fileTag}-${filename}.json`), JSON.stringify(fixture, null, 2));
  }
}

const fieldByCode = {
  BH: 'buchholz', 'BH-C1': 'buchholzCut1', 'BH-C2': 'buchholzCut2',
  'BH-M1': 'buchholzMedian1', 'BH-M2': 'buchholzMedian2', SB: 'sonneborn',
  'SB-C1': 'sonnebornCut1', 'SB-C2': 'cp46SbC2', WIN: 'wins',
  WON: 'gameWins', BPG: 'blackGames', BWG: 'blackWins', PS: 'cp46Ps',
  REP: 'roundsElectedToPlay', ARO: 'aro',
  'PS-C1': 'cp46PsC1', 'PS-C2': 'cp46PsC2', STD: 'cp46Std', AOB: 'averageOpponentsBuchholz',
  'AOB/F': 'cp46AobF', FB: 'cp46Fb', 'FB-C1': 'cp46FbC1', 'FB-C2': 'cp46FbC2',
  'FB-M1': 'cp46FbM1', 'FB-M2': 'cp46FbM2', TPR: 'tpr', PTP: 'ptp', APRO: 'apro', APPO: 'appo'
};
const ratingCriteria = {
  'ARO-C1': 'Average Rating of Opponents Cut-1 (ARO/C1) [80]',
  'ARO-C2': 'Average Rating of Opponents Cut-2 (ARO/C2) [80]',
  'ARO-M1': 'Average Rating of Opponents Median-1 (ARO/M1) [80]',
  'ARO-M2': 'Average Rating of Opponents Median-2 (ARO/M2) [80]',
  RTNG: 'Rating (RTNG) [80]', 'RTNG/R': 'Reverse Rating (RTNG/R) [80]',
  TPN: 'Tournament Pairing Number (TPN) [0]', 'TPN/R': 'Reverse Tournament Pairing Number (TPN/R) [0]'
};

const rankingCriteria = {
  'BH-C1': 'Buchholz Cut-1 (BH-C1) [84]',
  SB: 'Sonneborn-Berger Tie-Break (2023) [85]',
  DE: 'Direct Encounter (DE) [81]',
  WIN: 'Greater number of victories (WIN) [68]'
};

function expectedRanks(rows, history, codes, swiss = true) {
  function split(players, value) {
    const buckets = Map.groupBy(players, value);
    return [...buckets.entries()].sort(([a], [b]) => b - a).map(([, group]) => group);
  }
  const gameUnits = { '1 - 0': 2, '0 - 1': 0, '½ - ½': 1 };
  const games = history.flat().filter(([a, b, result]) => a && b && result in gameUnits)
    .map(([a, b, result]) => [a, b, gameUnits[result]]);
  let groups = split(rows, row => row.score);
  for (const code of codes) {
    groups = groups.flatMap(group => {
      if (group.length < 2) return [group];
      if (code !== 'DE') return split(group, row => row.values[code]);
      if (swiss && group.length > 5) throw new RangeError('Choose a numeric sequence for the large tie group');
      const byId = new Map(group.map(row => [row.id, row]));
      return referenceEncounter([...byId.keys()], games, swiss).map(bucket => bucket.map(id => byId.get(id)));
    });
  }
  let rank = 1;
  return groups.flatMap(group => {
    const currentRank = rank;
    rank += group.length;
    return group.sort((a, b) => a.id - b.id).map(player => [player.id, currentRank]);
  });
}

async function standings(round, players, history, size, seed, stage) {
  const expected = referenceStandings(players, history, size);
  const preferred = round % 2 === 0 ? ['BH-C1', 'SB', 'DE', 'WIN'] : ['SB', 'BH-C1', 'DE', 'WIN'];
  let codes = stage === 'completed' ? preferred : preferred.filter(code => code !== 'DE');
  let ranks;
  try {
    ranks = expectedRanks(expected, history, codes);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    codes = codes.filter(code => code !== 'DE');
    ranks = expectedRanks(expected, history, codes);
  }
  const ties = codes.map(code => rankingCriteria[code]);
  const actual = await page.evaluate(async ({ fields, criteria, ties, restore }) => {
    let restoreMs;
    if (restore) {
      const start = performance.now();
      await idbWriteSnapshot(getPersistentSnapshot());
      if (!loadSnapshotObject(await idbReadSnapshot())) throw new Error('IndexedDB restore failed');
      restoreMs = performance.now() - start;
    }
    getCurrentTournament().regulations.tieBreaks = ties;
    const start = performance.now();
    const standings = calculateFinalStandings();
    const duration = performance.now() - start;
    return { duration, restoreMs, sequence: standings.tieList, rows: standings.players.map(player => ({
      id: player.id, score: player.score, adjusted: player.adjustedScore2026, rank: player.beta69FinalRank,
      contributions: (player.fide2026ElementsStandard || []).map(c =>
        ({ round: c.round, opponent: c.opponentId, bh: c.bh, sb: c.sb, voluntary: c.vur })),
      values: Object.fromEntries([
        ...Object.entries(fields).map(([code, field]) => [code, player[field]]),
        ...Object.entries(criteria).map(([code, criterion]) => [code, standingTieBreakValue(player, criterion)])
      ])
    })) };
  }, { fields: fieldByCode, criteria: ratingCriteria, ties, restore: stage === 'restored' });
  stats.rankingChecks = (stats.rankingChecks || 0) + 1;
  const displayedRanks = actual.rows.map(row => [row.id, row.rank]);
  const byPlaceAndId = ([idA, rankA], [idB, rankB]) => rankA - rankB || idA - idB;
  if (JSON.stringify(ranks) !== JSON.stringify(displayedRanks.sort(byPlaceAndId)) ||
      JSON.stringify(ties) !== JSON.stringify(actual.sequence)) {
    recordFailure('ranking', { title: 'TEST ONLY', seed, round, stage, announcedRounds: size, players, history,
      expectedRanks: ranks, actualRanks: displayedRanks, expectedSequence: ties, actualSequence: actual.sequence });
  }
  const actualById = new Map(actual.rows.map(row => [row.id, row]));
  assert.equal(actualById.size, expected.length, 'Unique players in standings');
  stats.standingsMs.push(actual.duration);
  if (stage === 'completed') stats.playerRoundStandings += expected.length;
  if (stage === 'restored') {
    stats.reloadedSnapshots++;
    (stats.restoreMs ||= []).push(actual.restoreMs);
  }
  if (stage === 'pending') stats.pendingSnapshots++;

  for (const row of expected) {
    const found = actualById.get(row.id);
    for (const [criterion, value] of Object.entries({ score: row.score, adjusted: row.adjusted, ...row.values, contributions: row.contributions })) {
      const current = criterion in row.values ? found.values[criterion] : found[criterion];
      stats.checks++;
      if (JSON.stringify(value) === JSON.stringify(current)) continue;
      stats.comparisonsFailed++;
      recordFailure(criterion, { title: 'TEST ONLY', seed, round, stage, announcedRounds: size, players, history,
        player: row.id, criterion, expected: value, actual: current ?? null, expectedContributions: row.contributions,
        actualContributions: found.contributions,
        regulation: criterion === 'PS' ? '7.5' : criterion === 'REP' ? '7.6' : criterion.startsWith('ARO') ? '10.1/14.1' : '7–9, 14, 16' });
    }
  }
}

async function verifyOutput(expected, label) {
  const actual = await page.evaluate(() => {
    const t = getCurrentTournament();
    const st = calculateFinalStandings();
    const hub = ChessPublisherHubSnapshot.buildSnapshot({
      tournament: t, standings: st, tournamentName: data.currentTournament,
      localTournamentId: 'test-only', clientVersion: 'audit', tieBreakValueFn: standingTieBreakValue
    });
    const text = cpBeta69.buildFixedText(st);
    return {
      ranks: st.players.map(p => [p.id, p.beta69FinalRank]),
      hub: hub.standings.rows.map(row => row.rank),
      txt: text.split('\n').flatMap(line => {
        const match = line.match(/^\s*(\d+)\s+TEST ONLY Player\s+(\d+)/);
        return match ? [[Number(match[2]), Number(match[1])]] : [];
      })
    };
  });
  const sort = rows => rows.slice().sort((a,b) => a[0]-b[0]);
  assert.deepEqual(sort(actual.ranks), sort(expected), label + ' calculation ranks');
  assert.deepEqual(actual.hub, actual.ranks.map(row=>row[1]), label + ' Hub payload ranks');
  assert.deepEqual(sort(actual.txt), sort(expected), label + ' TXT ranks');
  stats.exportChecks = (stats.exportChecks || 0) + 3;
}

async function setup(players, rounds, accelerated) {
  await page.evaluate(({ players, rounds, accelerated }) => {
    const t = getCurrentTournament();
    t.settings.tournamentFormat = 'Individual Swiss';
    t.settings.tournamentType = 'test';
    t.settings.startDate = '2026-03-01';
    t.settings.endDate = '2026-03-01';
    t.settings.pairingSystem = accelerated ? 'FIDE Dutch System - Baku Acceleration' : 'FIDE Dutch System';
    t.settings.rounds = String(rounds);
    t.regulations.tieBreaks = [];
    t.regulations.tieBreakOptions = {};
    t.players = players;
    t.pairings.liveBoards = {};
    t.pairings.standingsLots = Object.fromEntries(players.map(p => [p.localKey, 1 / p.pairingNumber]));
    setVal('tournamentFormat', t.settings.tournamentFormat);
    setVal('pairingSystem', t.settings.pairingSystem);
    setVal('rounds', String(rounds));
  }, { players, rounds, accelerated });
}

async function setRound(round, boards) {
  await page.evaluate(({ round, boards }) => {
    getCurrentTournament().pairings.liveBoards[round] = boards.map(([white, black, result], i) => ({
      board: i + 1, whiteKey: 'audit-' + white, blackKey: black ? 'audit-' + black : '', result
    }));
  }, { round, boards });
}

async function simulate({ entry: [name, count, rounds, draws = .33, accelerated = false], seed }) {
  const random = generator(seed);
  const players = Array.from({ length: count }, () =>
    random() < .08 ? 0 : Math.round(1000 + 1400 * (random() + random() + random()) / 3))
    .sort((a, b) => b - a).map((rating, i) => ({
      name: `TEST ONLY Player ${String(i + 1).padStart(3, '0')}`,
      localKey: 'audit-' + (i + 1), pairingNumber: i + 1, rating, fed: 'FID', attendance: 'present'
    }));
  const history = [];
  const previous = new Set();
  const byes = new Set();
  stats.seeds.push({ seed, name, count, rounds, draws, accelerated });
  await setup(players, rounds, accelerated);

  for (let round = 1; round <= rounds; round++) {
    let pairing;
    if (count > 400 && AUDIT_NATIVE_GACRUX) {
      // The public adapter enforces a 400-player limit. Measure the same
      // pinned Gacrux release natively using the unmodified browser TRF.
      const trf = await page.evaluate(() => buildPairingEngineTRF('w'));
      const input = resolve(AUDIT_ARTIFACTS, `${fileTag}-native.trf`);
      const output = resolve(AUDIT_ARTIFACTS, `${fileTag}-native.txt`);
      rmSync(output, { force: true });
      writeFileSync(input, trf);
      const topColor = /^152 B/m.test(trf) ? 'B' : 'W';
      const result = spawnSync(AUDIT_PYTHON, ['-m', 'gacrux.pairingchecker', '-p', '-m', 'dutch',
        '-i', input, '-o', output, '-f', 'TRF', '-F', 'TXT', '-d', 'T', '-n', String(round),
        '-N', String(rounds), '-t', topColor], {
        env: { ...process.env, PYTHONPATH: resolve(AUDIT_NATIVE_GACRUX) }, encoding: 'utf8', timeout: 180000
      });
      pairing = result.status === 0
        ? { ok: true, output: readFileSync(output, 'utf8').trim(), engine: 'Gacrux 1.11.65 native' }
        : { ok: false, error: result.error?.message || result.stderr || result.stdout };
    } else pairing = await page.evaluate(async ({ round, rounds, accelerated }) => {
      const trf = buildPairingEngineTRF('w');
      const topColor = /^152 B/m.test(trf) ? 'B' : 'W';
      const response = await cpDesktopWebEngine('/pair', { body: JSON.stringify({
        trf: accelerated ? trf.replace(/^192 .+$/m, '192 FIDE_DUTCH_2025_BAKU') : trf,
        round, rounds, topColor
      }) });
      return { ...(await response.json()), topColor };
    }, { round, rounds, accelerated });
    if (!pairing.ok) {
      recordFailure('pairing', { title: 'TEST ONLY', seed, name, round, players, history, pairing });
      return;
    }
    assert.match(pairing.engine, /^Gacrux 1\.11\.65(?: native)?$/);
    if (pairing.engine === 'Gacrux 1.11.65') assert.equal(pairing.checker.ok, true);
    const pairs = pairing.output.split(/\r?\n/).slice(1).map(line => line.split(/\s+/).map(Number));
    assert.deepEqual(pairs.flat().filter(Boolean).sort((a, b) => a - b), players.map(p => p.pairingNumber));
    const boards = pairs.map(([a, b]) => {
      if (!b) {
        assert(!byes.has(a), 'Repeated pairing-allocated bye');
        byes.add(a);
        return [a, b, 'PAB'];
      }
      const key = [a, b].sort((a, b) => a - b).join('/');
      assert(!previous.has(key), 'Repeated opponent in a Swiss tournament');
      previous.add(key);
      return [a, b, '-'];
    });
    history.push(boards);
    await setRound(round, boards);
    await standings(round, players, history, rounds, seed, 'pending');

    for (const board of boards) {
      const [a, b] = board;
      if (!b) continue;
      const diff = (players[a - 1].rating || 1400) - (players[b - 1].rating || 1400);
      const chance = 1 / (1 + 10 ** (-diff / 400));
      board[2] = random() < draws ? '½ - ½' : random() < chance ? '1 - 0' : '0 - 1';
      stats.games++;
    }
    const resultEntryStart = performance.now();
    await setRound(round, boards);
    (stats.resultBatchMs ||= []).push(performance.now() - resultEntryStart);
    await standings(round, players, history, rounds, seed, 'completed');
    await standings(round, players, history, rounds, seed, 'restored');
    if (!accelerated && process.env.AUDIT_SKIP_BBP !== '1') {
      const trf = await page.evaluate(() => buildPairingEngineTRF('w'));
      const file = resolve(AUDIT_ARTIFACTS, `${fileTag}-latest.trf`);
      // BBP 6.0.0 checks the chronological history accumulated through this round.
      writeFileSync(file, trf.replace(/^162 .*\r?\n/m, ''));
      const result = spawnSync(resolve('bin/bbpPairings'), ['--dutch', file, '-c'], { encoding: 'utf8', timeout: count > 64 ? 120000 : 10000 });
      const output = (result.stdout || '') + (result.stderr || '');
      const state = result.status === 0 && !/difference|mismatch|error|invalid|instead|should have/i.test(output) ? 'passed' : 'reported';
      stats.pairingChecks[state] = (stats.pairingChecks[state] || 0) + 1;
      if (state === 'reported') recordFailure('BBP', { title: 'TEST ONLY', seed, round, trf, output, status: result.status, signal: result.signal, error: result.error?.message });
    }
  }
  if (AUDIT_MODE === 'requested') {
    const rows = referenceStandings(players, history, rounds);
    const actual = await page.evaluate(() => calculateFinalStandings().tieList);
    const codes = actual.map(tie => Object.keys(rankingCriteria).find(code => rankingCriteria[code] === tie));
    assert.ok(codes.every(Boolean));
    const ranks = expectedRanks(rows, history, codes);
    await verifyOutput(ranks, 'Swiss');
    saveEvidence('swiss-300-final', { players, history, ranks, reference: rows, seed });
  }
  stats.completedTournaments++;
}

async function simulateRoundRobin20() {
  const count = 20, rounds = 19, seed = 20019;
  const random = generator(seed);
  const players = Array.from({length: count}, (_, i) => ({
    name: 'TEST ONLY Player ' + String(i+1).padStart(3,'0'), localKey: 'audit-'+(i+1),
    pairingNumber: i+1, rating: 2300-i*45, fed:'FID', attendance:'present'
  }));
  await setup(players, rounds, false);
  const schedule = await page.evaluate(() => {
    const t = getCurrentTournament();
    t.settings.tournamentFormat = 'Individual Round Robin';
    t.settings.roundRobinCycles = 1;
    setVal('tournamentFormat', t.settings.tournamentFormat);
    const {schedule} = buildCompleteBergerScheduleForRows(tournamentState().rows, 1, 'w');
    return Object.values(schedule).map(boards => boards.map(b => [
      Number(b.whiteKey.split('-').at(-1)), Number(b.blackKey.split('-').at(-1)), '-'
    ]));
  });
  assert.equal(schedule.length, rounds);
  const seen = new Set(), history = [];
  const colors = new Map(players.map(p=>[p.pairingNumber, [0,0]]));
  const labels = {
    ...rankingCriteria,
    'SB-C1': 'Sonneborn-Berger Cut-1 (SB-C1) [85]',
    'SB-C2': 'Sonneborn-Berger Cut-2 (SB-C2) [85]',
    BPG:'Greater number of games played with Black (BPG) [68]',
    BWG:'Greater number of games won with Black (BWG) [68]',
    REP:'Rounds Elected to Play (REP) [79]', STD:'Standard Points (STD)',
    RTNG:'Rating (RTNG)', 'RTNG/R':'Reverse Rating (RTNG/R)',
    TPN:'Tournament Pairing Number (TPN)', 'TPN/R':'Reverse Tournament Pairing Number (TPN/R)',
    ...Object.fromEntries(['KS','KS/L1','KS/L2','KS/L-1','KS/L-2'].map(code=>[code,
      'Koya System ('+code+')'+(code==='KS'?' [87]':'')]))
  };
  delete labels['BH-C1'];
  const offsets = {'KS':0,'KS/L1':.5,'KS/L2':1,'KS/L-1':-.5,'KS/L-2':-1};
  const fields = Object.fromEntries(Object.entries(fieldByCode).filter(([code]) =>
    ['ARO','TPR','PTP','APRO','APPO','WIN','WON','BPG','BWG','PS','PS-C1','PS-C2'].includes(code)));
  async function check(round, stage) {
    const rows = referenceStandings(players, history, rounds, true);
    for(const row of rows) {
      for(const [code,offset] of Object.entries(offsets)) {
        const eligible = new Set(rows.filter(p=>p.score>=rounds/2+offset).map(p=>p.id));
        row.values[code] = history.flat().reduce((sum,[w,b,res])=>{
          const units = {'1 - 0':2,'0 - 1':0,'½ - ½':1}[res];
          if(units===undefined) return sum;
          return sum+(w===row.id&&eligible.has(b)?units/2:b===row.id&&eligible.has(w)?(2-units)/2:0);
        },0);
      }
    }
    const codes = stage==='completed' || stage==='restored' ? ['DE','SB','KS','WIN'] : ['SB','KS','WIN'];
    const expected = expectedRanks(rows, history, codes, false);
    const actual = await page.evaluate(async ({labels, fields, codes, stage})=>{
      const t=getCurrentTournament();
      if(stage==='restored'){
        await idbWriteSnapshot(getPersistentSnapshot());
        if(!loadSnapshotObject(await idbReadSnapshot())) throw Error('RR restore failed');
      }
      getCurrentTournament().regulations.tieBreaks = codes.map(code=>labels[code]);
      const st=calculateFinalStandings();
      return {sequence:st.tieList, rows:st.players.map(p=>({
        id:p.id, rank:p.beta69FinalRank, score:p.score,
        values:Object.fromEntries([
          ...Object.entries(fields).map(([code,field])=>[code,p[field]]),
          ...Object.entries(labels).filter(([code])=>code!=='DE').map(([code,label])=>[code,standingTieBreakValue(p,label)])
        ])
      }))};
    },{labels,fields,codes,stage});
    const sorted=actual.rows.map(p=>[p.id,p.rank]).sort((a,b)=>a[1]-b[1]||a[0]-b[0]);
    assert.deepEqual(sorted,expected, 'RR rank '+round+' '+stage);
    assert.deepEqual(actual.sequence,codes.map(code=>labels[code]),'RR effective sequence');
    stats.rankingChecks=(stats.rankingChecks||0)+1;
    for(const p of rows){
      const found=actual.rows.find(x=>x.id===p.id);
      for(const [code,value] of Object.entries({score:p.score,...Object.fromEntries(Object.keys(found.values).map(code=>[code,p.values[code]]))})){
        stats.checks++;
        if((code==='score'?found.score:found.values[code])!==value){
          stats.comparisonsFailed++;
          recordFailure('RR-'+code,{round,stage,player:p.id,expected:value,actual:code==='score'?found.score:found.values[code],players,history});
        }
      }
    }
    if(stage==='completed')stats.playerRoundStandings+=count;
    if(stage==='restored')stats.reloadedSnapshots++;
    if(stage==='pending')stats.pendingSnapshots++;
    return {rows, expected};
  }
  stats.seeds.push({seed,name:'requested Round Robin',count,rounds});
  for(const [index,boards] of schedule.entries()){
    assert.equal(boards.length,10);
    assert.equal(new Set(boards.flatMap(b=>b.slice(0,2))).size,count);
    for(const [w,b] of boards){
      const pair=[w,b].sort((a,b)=>a-b).join('/');
      assert.ok(!seen.has(pair));seen.add(pair);
      colors.get(w)[0]++;colors.get(b)[1]++;
    }
    history.push(boards);
    await setRound(index+1,boards);
    await check(index+1,'pending');
    for(const board of boards){
      const [w,b]=board;
      const chance=1/(1+10**((players[b-1].rating-players[w-1].rating)/400));
      board[2]=random()<.35?'½ - ½':random()<chance?'1 - 0':'0 - 1';
      stats.games++;
    }
    await setRound(index+1,boards);
    await check(index+1,'completed');
    const final=await check(index+1,'restored');
    if(index+1===rounds){
      assert.equal(seen.size,190);
      assert.ok([...colors.values()].every(([w,b])=>Math.abs(w-b)===1));
      await verifyOutput(final.expected,'Round Robin');
      saveEvidence('round-robin-20-final',{players,history,seed,ranks:final.expected,reference:final.rows,colors:[...colors]});
    }
  }
  stats.completedTournaments++;
}

try {
  await page.goto(new URL('workspace.html', AUDIT_URL).href);
  await page.locator('#firstTournamentName').fill('TEST ONLY - standings audit');
  await page.locator('#cpNewTournamentCreateBtn').click();
  await page.locator('#main').waitFor();
  if (AUDIT_MODE === 'golden') Object.assign(stats,
    await runGolden(page, { setup, setRound, standings, recordFailure, saveEvidence }));
  for (const spec of specs) {
    try {
      await simulate(spec);
    } catch (error) {
      recordFailure('simulation', { title: 'TEST ONLY', ...spec, error: error.stack || String(error) });
    }
    if (stats.seeds.length % 50 === 0) console.log(`Attempted ${stats.seeds.length} tournaments`);
  }
  if(AUDIT_MODE==='requested'){
    try{await simulateRoundRobin20();}
    catch(error){recordFailure('round-robin-simulation',{error:error.stack||String(error)});}
    if(stats.completedTournaments!==2)recordFailure('requested-incomplete',{completed:stats.completedTournaments});
  }
} finally {
  stats.rssBytes = process.memoryUsage().rss;
  if (AUDIT_BROWSER === 'chromium') {
    const session = await context.newCDPSession(page);
    stats.browserHeap = await session.send('Runtime.getHeapUsage');
    await session.detach();
  }
  await browser.close();
  for (const key of ['standingsMs', 'restoreMs', 'resultBatchMs']) {
    const times = (stats[key] || []).sort((a, b) => a - b);
    stats[key] = { count: times.length, p50: times[Math.floor(times.length * .5)],
      p95: times[Math.floor(times.length * .95)], max: times.at(-1) };
  }
  writeFileSync(resolve(AUDIT_ARTIFACTS, `${fileTag}-report.json`), JSON.stringify(stats, null, 2));
  console.log(JSON.stringify({ ...stats, seeds: stats.seeds.length }, null, 2));
}
if (Object.keys(stats.failures).length) process.exitCode = 1;
