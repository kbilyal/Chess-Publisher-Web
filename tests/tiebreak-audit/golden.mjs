import assert from 'node:assert/strict';
import { referenceEncounter } from './reference.mjs';

export async function runGolden(page, { setup, setRound, standings, recordFailure, saveEvidence }) {
  const roster = count => Array.from({ length: count }, (_, i) => ({
    pairingNumber: i + 1, name: 'TEST ONLY Player ' + (i + 1), localKey: 'audit-' + (i + 1),
    rating: 2000 - i, attendance: 'present', fed: 'FID'
  }));
  let goldenPassed = 0;
  let goldenFailed = 0;
  async function check(name, run) {
    try {
      await run();
      goldenPassed++;
    } catch (error) {
      goldenFailed++;
      recordFailure(name, { title: 'TEST ONLY', error: error.stack || String(error) });
    }
  }
  async function load(players, history) {
    await setup(players, history.length, false);
    for (const [i, round] of history.entries()) await setRound(i + 1, round);
  }

  const article16 = [
    [[1, 2, '1 - 0'], [3, 4, '½ - ½'], [5, 0, 'PAB'], [6, 0, '0 BYE']],
    [[1, 0, '1 BYE'], [2, 3, '1F - 0F'], [4, 0, '½ BYE'], [5, 6, '0 - 1']],
    [[1, 3, '0F - 0F'], [2, 5, '0 - 1'], [4, 6, '½ - ½']],
    [[1, 0, '0 BYE'], [2, 4, '½ - ½'], [3, 0, '0 BYE'], [5, 0, '½ BYE'], [6, 0, '0 BYE']]
  ];
  await check('article-16-golden', async () => {
    const players = roster(6);
    await load(players, article16);
    await standings(4, players, article16, 4, 0, 'completed');
    const actual = await page.evaluate(() => {
      const byId = Object.fromEntries(calculateFinalStandings().players.map(row => [row.id, row]));
      const cases = [[1, 2], [1, 3], [1, 4], [2, 2], [4, 2], [5, 1], [6, 1]];
      return {
        categories: cases.map(([p, r]) => classifyUnplayedRound2026(byId[p], r - 1, 4)),
        scores: [byId[1].score, byId[1].adjustedScore2026],
        contributions: byId[1].fide2026ElementsStandard.map(e => [e.bh, e.sb]),
        cuts: [byId[1].buchholzCut1, byId[1].buchholzCut2, byId[1].sonnebornCut1]
      };
    });
    // Player 1 has 2 actual points. The final zero-point bye contributes a
    // draw only to opponents' tie-breaks. The double forfeit caps the dummy at
    // player 3's adjusted 1. The two BH cuts remove the two VURs in order.
    assert.deepEqual(actual, {
      categories: [1, 4, 5, 2, 3, 1, 3], scores: [2, 2.5],
      contributions: [[1.5, 1.5], [2, 2], [1, 0], [2, 0]], cuts: [5.5, 3.5, 3.5]
    });
  });
  await check('historical August 2024 Article 16.4 dummy scores', async () => {
    await load(roster(6), article16);
    const actual = await page.evaluate(() => {
      const t = getCurrentTournament();
      const p1 = () => calculateFinalStandings().players.find(row => row.id === 1).buchholz;
      t.settings.startDate = '2026-03-01';
      const current = p1();
      t.settings.startDate = '2026-02-28';
      return [current, p1()];
    });
    // Player 1 scored 2. In the 2024 edition the double forfeit has no
    // scheduled-opponent cap, so its BH contribution rises from 1 to 2.
    assert.deepEqual(actual, [6.5, 7.5]);
  });
  await check('sparse withdrawal and published history', async () => {
    const history = [
      [[1, 2, '1 - 0'], [3, 4, '½ - ½']],
      [[1, 3, '1 - 0'], [4, 0, 'PAB']],
      [[1, 4, '1 - 0'], [3, 0, 'PAB']]
    ];
    await load(roster(4), history);
    const actual = await page.evaluate(() => {
      const t = getCurrentTournament();
      t.players.find(p => p.pairingNumber === 2).attendance = 'absent';
      const bh = 'Buchholz Tie-Break (2023) [84]';
      t.regulations.tieBreaks = [bh];
      const pick = rows => rows.find(p => p.id === 1).buchholz;
      return [
        pick(calculateFinalStandings().players),
        pick(window.__cpTrfCompliance.standingsThrough(3).players),
        pick(crStandingsAfterRound(3, [bh]))
      ];
    });
    // Player 2 contributes 1 adjusted point for two rounds after withdrawal.
    // Players 3 and 4 each scored 1.5. Player 1's BH is 1 + 1.5 + 1.5.
    assert.deepEqual(actual, [4, 4, 4]);
  });

  await check('shared ranks in browser, TXT, Hub and Chess-Results payload', async () => {
    await load(roster(4), [[[1, 2, '½ - ½'], [3, 4, '½ - ½']]]);
    const actual = await page.evaluate(() => {
      const t = getCurrentTournament();
      Object.assign(t.settings, { startDate: '2026-03-01', endDate: '2026-03-01', tournamentType: 'test' });
      const standings = calculateFinalStandings();
      const hub = ChessPublisherHubSnapshot.buildSnapshot({
        tournament: t, standings, tournamentName: data.currentTournament, localTournamentId: 'test-only',
        clientVersion: 'audit', tieBreakValueFn: standingTieBreakValue
      });
      const publication = buildChessResultsXml({ validationOnly: true });
      const parsed = new DOMParser().parseFromString(publication.xml, 'text/xml');
      return {
        ranks: standings.players.map(p => p.beta69FinalRank),
        hub: hub.standings.rows.map(row => row.rank),
        txt: cpBeta69.buildFixedText(standings).split('\n').filter(line => /^1=? +TEST ONLY Player/.test(line)).length,
        equal: [...parsed.querySelectorAll('players player')]
          .sort((a, b) => Number(a.getAttribute('rank')) - Number(b.getAttribute('rank')))
          .map(node => node.getAttribute('equal'))
      };
    });
    assert.deepEqual(actual, { ranks: [1, 1, 1, 1], hub: [1, 1, 1, 1], txt: 4, equal: ['N', 'J', 'J', 'J'] });
  });

  async function officialCheck(ties) {
    return page.evaluate(async ties => {
      const t = getCurrentTournament();
      t.regulations.tieBreaks = ties;
      const originalAlert = window.appAlert;
      const originalEngine = window.cpDesktopWebEngine;
      let payload;
      try {
        window.appAlert = async () => {};
        window.cpDesktopWebEngine = (...args) => {
          if (args[0] === '/tiebreak-checker/check') payload = JSON.parse(args[1].body);
          return originalEngine(...args);
        };
        await refreshTieBreakCheckerStatus();
        const check = await tieBreakCheckerAction();
        return { payload, check };
      } finally {
        window.appAlert = originalAlert;
        window.cpDesktopWebEngine = originalEngine;
      }
    }, ties);
  }
  const bh = 'Buchholz Tie-Break (2023) [84]';
  const sb = 'Sonneborn-Berger Tie-Break (2023) [85]';
  await check('official browser checker request and findings', async () => {
    await load(roster(4), [
      [[1, 2, '1 - 0'], [3, 4, '½ - ½']],
      [[3, 1, '0 - 1'], [2, 4, '½ - ½']]
    ]);
    const result = await officialCheck([bh, sb]);
    assert.equal(result.payload?.round, 2, JSON.stringify(result));
    assert.deepEqual(result.payload?.tieBreaks, ['PTS', 'BH', 'SB'], JSON.stringify(result));
    assert.equal(result.check?.state, 'pass', JSON.stringify(result));
  });

  await check('Article 16.4.2 independent checker uses scheduled rounds', async () => {
    await setup(roster(3), 5, false);
    await setRound(1, [[1, 0, 'PAB'], [2, 3, '½ - ½']]);
    const result = await officialCheck([bh]);
    const player = result.payload?.expected.find(row => row.startNo === 1);
    // FIDE Article 16.4.2 caps the dummy at 0.5 * 5 announced rounds.
    // The patched checker must independently agree; mismatches are not suppressed.
    assert.equal(player?.values.BH, 1, JSON.stringify(result));
    assert.equal(result.check?.state, 'pass', JSON.stringify(result));
    assert.deepEqual(result.check.mismatches, []);
    saveEvidence('checker-interim-cap', { title: 'TEST ONLY', regulation: '16.4.2', ...result });
    // Deliberately submit the old wrong expectation through the same independent checker.
    const rejected = await page.evaluate(async payload => {
      payload.expected.find(row => row.startNo === 1).values.BH = 0.5;
      const response = await window.cpDesktopWebEngine('/tiebreak-checker/check', {
        body: JSON.stringify(payload)
      });
      return response.json();
    }, result.payload);
    assert.equal(rejected.state, 'fail', JSON.stringify(rejected));
    assert.match(rejected.mismatches.join(' '), /StartNo 1.*BH: 0\.5 \/ Gacrux 1(?:\.0+)?/);
  });

  await check('Article 16.4.2 checker final-round cap', async () => {
    await setup(roster(3), 1, false);
    await setRound(1, [[1, 0, 'PAB'], [2, 3, '½ - ½']]);
    const result = await officialCheck([bh]);
    assert.equal(result.payload?.expected.find(row => row.startNo === 1)?.values.BH, 0.5, JSON.stringify(result));
    assert.equal(result.check?.state, 'pass', JSON.stringify(result));
    assert.deepEqual(result.check.mismatches, []);
  });

  await check('Article 10 applies the declared handling of unrated opponents', async () => {
    const players = roster(4);
    players[1].rating = 0;
    await load(players, [[[1, 2, '1 - 0'], [3, 4, '½ - ½']]]);
    const actual = await page.evaluate(() => {
      const t = getCurrentTournament();
      const aro = 'Average Rating of Opponents (ARO) [80]';
      t.settings.startDate = '2026-03-01';
      t.regulations.tieBreaks = [aro];
      const withoutRule = calculateFinalStandings().tieList;
      const saved = [...t.regulations.tieBreaks];
      setTieBreakOptions(aro, { unratedRating: 0 });
      const explicit = calculateFinalStandings();
      const value = standingTieBreakValue(explicit.players.find(p => p.id === 1), aro);
      return { withoutRule, saved, explicit: explicit.tieList, value };
    });
    const aro = 'Average Rating of Opponents (ARO) [80]';
    assert.deepEqual(actual, { withoutRule: [], saved: [aro], explicit: [aro], value: 0 });
  });

  await check('progressive-before-final', async () => {
    const history = [[[1, 2, '1 - 0']], [[1, 2, '-']], [[1, 2, '-']]];
    await load(roster(2), history);
    assert.deepEqual(await page.evaluate(() => {
      const row = calculateFinalStandings().players.find(row => row.id === 1);
      return [row.score, row.cp46Ps, row.cp46PsC1, row.cp46PsC2, row.rounds.filter(Boolean).length];
    }), [1, 1, 0, 0, 1]);
  });
  await check('fore-buchholz', async () => {
    const history = [
      [[1, 0, 'PAB'], [2, 3, '1 - 0']],
      [[1, 0, '0 BYE'], [2, 0, '0 BYE'], [3, 0, '0 BYE']],
      [[1, 2, '-'], [3, 0, '0 BYE']]
    ];
    await load(roster(3), history);
    const fb = () => page.evaluate(() => calculateFinalStandings().players.find(row => row.id === 1).cp46Fb);
    const pending = await fb();
    await setRound(3, [[1, 2, '0 - 1'], [3, 0, '0 BYE']]);
    // The projected draw gives both 1 and 2 a score of 1.5. Player 1's
    // pairing bye, requested bye and paired opponent each contribute 1.5.
    assert.deepEqual([pending, await fb()], [4.5, 4.5]);
  });

  const directEncounterCases = [
    ['two met', [1, 2], [[2, 1, 2]], [[2], [1]]],
    ['two did not meet', [1, 2], [], [[1, 2]]],
    ['cycle', [1, 2, 3], [[1, 2, 2], [2, 3, 2], [3, 1, 2]], [[1, 2, 3]]],
    ['complete and recursive', [1, 2, 3, 4], [[1, 2, 0], [1, 3, 2], [1, 4, 2], [2, 3, 1], [2, 4, 1], [3, 4, 2]], [[2], [1], [3], [4]]],
    ['incomplete with reapplication', [1, 2, 3, 4], [[1, 2, 0], [1, 3, 1], [2, 3, 0], [2, 4, 0], [3, 4, 0]], [[4], [3], [2], [1]]],
    ['repeated games averaged', [1, 2], [[1, 2, 0], [1, 2, 2], [1, 2, 0]], [[2], [1]]]
  ];
  for (const [name, ids, games, expected] of directEncounterCases) {
    await check('DE ' + name, async () => {
      assert.deepEqual(referenceEncounter(ids, games), expected);
      const actual = await page.evaluate(({ ids, games }) => {
        const rows = ids.map(id => ({ id, rounds: games.flatMap(([a, b, units]) => {
          if (a !== id && b !== id) return [];
          return [{ opp: a === id ? b : a, played: true, kind: 'played', points: (a === id ? units : 2 - units) / 2 }];
        }) }));
        return resolveDirectEncounterGroups(rows).map(group => group.map(player => player.id));
      }, { ids, games });
      assert.deepEqual(actual, expected);
    });
  }
  await check('round robin Sonneborn cuts and Swiss criterion exclusion', async () => {
    await setup(roster(4), 3, false);
    const actual = await page.evaluate(() => {
      const t = getCurrentTournament();
      t.settings.tournamentFormat = 'Individual Round Robin';
      setVal('tournamentFormat', t.settings.tournamentFormat);
      t.regulations.tieBreaks = [
        'Sonneborn-Berger Tie-Break (2023) [85]',
        'Sonneborn-Berger Cut-1 (SB-C1) [85]',
        'Sonneborn-Berger Cut-2 (SB-C2) [85]',
        'Buchholz Tie-Break Variable (2026) [84]'
      ];
      t.regulations.tunxImportedTieBreakNames = [t.regulations.tieBreaks.at(-1)];
      const { schedule } = buildCompleteBergerScheduleForRows(tournamentState().rows, 1, 'w');
      for (const board of Object.values(schedule).flat()) {
        const a = Number(board.whiteKey.split('-').at(-1));
        const b = Number(board.blackKey.split('-').at(-1));
        // In order: 3 beats everyone, 1 beats 2 and 4, and 4 beats 2.
        const winner = [3, 1, 4, 2].find(id => id === a || id === b);
        board.result = winner === a ? '1 - 0' : '0 - 1';
      }
      t.pairings.liveBoards = schedule;
      const result = calculateFinalStandings();
      const p1 = result.players.find(row => row.id === 1);
      return {
        scores: result.players.map(row => row.score),
        sb: [p1.sonneborn, p1.sonnebornCut1, standingTieBreakValue(p1, 'Sonneborn-Berger Cut-2 (SB-C2) [85]')],
        swissCriterion: result.tieList.some(tie => tie.includes('Buchholz'))
      };
    });
    // Player 1's opponents score 0, 1 and 3. Their respective SB products are
    // 0, 1 and 0. Cut-2 removes the opponents with scores 0 and 1, leaving 0.
    assert.deepEqual(actual, { scores: [3, 2, 1, 0], sb: [1, 1, 0], swissCriterion: false });
  });
  await check('odd Round Robin Koya limits count scheduled forfeits', async () => {
    await setup(roster(5), 5, false);
    const actual = await page.evaluate(() => {
      const t = getCurrentTournament();
      t.settings.tournamentFormat = 'Individual Round Robin';
      setVal('tournamentFormat', t.settings.tournamentFormat);
      const { schedule } = buildCompleteBergerScheduleForRows(tournamentState().rows, 1, 'w');
      for (const board of Object.values(schedule).flat()) {
        if (!board.blackKey) continue;
        const a = Number(board.whiteKey.split('-').at(-1));
        const b = Number(board.blackKey.split('-').at(-1));
        const forfeit = [a, b].includes(1) && [a, b].includes(2);
        const winner = forfeit ? 1 : [5, 2, 3, 4, 1].find(id => id === a || id === b);
        board.result = forfeit
          ? (a === winner ? '1F - 0F' : '0F - 1F')
          : (a === winner ? '1 - 0' : '0 - 1');
      }
      t.pairings.liveBoards = schedule;
      const criteria = ['KS', 'KS/L1', 'KS/L2', 'KS/L-1', 'KS/L-2']
        .map(code => 'Koya System (' + code + ')' + (code === 'KS' ? ' [87]' : ''));
      t.regulations.tieBreaks = criteria;
      const result = calculateFinalStandings();
      const p1 = result.players.find(row => row.id === 1);
      return { values: criteria.map(tie => standingTieBreakValue(p1, tie)), saved: result.tieList.length };
    });
    // Four opponents, maximum four points. Only the scheduled forfeit win
    // against player 2 (two points) contributes to player 1's Koya score.
    assert.deepEqual(actual, { values: [1, 0, 0, 1, 1], saved: 5 });
  });
  await check('round deletion and engine regeneration after a recorded result', async () => {
    await setup(roster(8), 3, false);
    const generate = round => page.evaluate(async round => {
      const trf = buildPairingEngineTRF('w');
      const response = await cpDesktopWebEngine('/pair', { body: JSON.stringify({
        trf, round, rounds: 3, topColor: /^152 B/m.test(trf) ? 'B' : 'W'
      }) });
      const result = await response.json();
      if (!result.ok) throw new Error(result.error);
      return result.output.split(/\r?\n/).slice(1).map(pair => pair.split(/\s+/).map(Number));
    }, round);
    const first = (await generate(1)).map(([white, black]) => [white, black, '1 - 0']);
    await setRound(1, first);
    const generated = await generate(2);
    await setRound(2, generated.map(([white, black]) => [white, black, '-']));
    const opponentBefore = await page.evaluate(id =>
      calculateFinalStandings().players.find(row => row.id === id).buchholz, first[0][1]);
    await page.evaluate(() => { delete getCurrentTournament().pairings.liveBoards[2]; });
    assert.deepEqual(await generate(2), generated);
    first[0][2] = '0 - 1';
    await setRound(1, first);
    const opponentAfter = await page.evaluate(id =>
      calculateFinalStandings().players.find(row => row.id === id).buchholz, first[0][1]);
    assert.deepEqual([opponentBefore, opponentAfter], [1, 0]);
    assert.notDeepEqual(await generate(2), generated);
  });
  await check('the selected lot mode leaves an undrawn tie unresolved', async () => {
    await load(roster(2), [[[1, 2, '½ - ½']]]);
    const actual = await page.evaluate(() => {
      const t = getCurrentTournament();
      t.finalTieResolution = { mode: 'drawing-lots', draws: {}, manual: {}, audit: [] };
      const before = calculateFinalStandings();
      const group = cpBeta69.splitGroups(before.players, before.tieList)[0];
      cpBeta69.drawLotsForGroup(group, true);
      const after = calculateFinalStandings();
      t.finalTieResolution.mode = 'same-place';
      return [before.players.map(p => p.beta69FinalRank), before.unresolvedTieGroups,
        after.players.map(p => p.beta69FinalRank), after.unresolvedTieGroups];
    });
    assert.deepEqual(actual, [[1, 1], 1, [1, 2], 0]);
  });
  await check('late entry and reactivation preserve their zero-point rounds', async () => {
    const players = roster(4);
    players[3].joinedFromRound = 2;
    await load(players, [
      [[1, 2, '1 - 0'], [3, 0, 'PAB']],
      [[4, 1, '½ - ½'], [2, 0, '0 BYE'], [3, 0, '0 BYE']],
      [[4, 2, '1 - 0'], [1, 3, '½ - ½']]
    ]);
    const result = await page.evaluate(() => {
      const rows = calculateFinalStandings().players;
      return [rows.find(p => p.id === 4), rows.find(p => p.id === 2)].map((p, index) => [
        classifyUnplayedRound2026(p, index, 3), p.roundsElectedToPlay, p.score, p.adjustedScore2026
      ]);
    });
    assert.deepEqual(result, [[3, 2, 1.5, 1.5], [3, 2, 0, 0]]);
  });
  await check('DE priority and shared sporting ranks', async () => {
    await setup(roster(3), 3, false);
    const actual = await page.evaluate(() => {
      const tie = 'Direct Encounter (DE) [81]';
      const bh = 'Buchholz Tie-Break (2023) [84]';
      const played = (opp, points) => ({ opp, points, played: true, kind: 'played' });
      const rows = [
        { id: 1, score: 2, buchholz: 5, rounds: [played(2, 1), played(3, 0)] },
        { id: 2, score: 2, buchholz: 5, rounds: [played(3, 1), played(1, 0)] },
        { id: 3, score: 2, buchholz: 4, rounds: [played(1, 1), played(2, 0)] }
      ];
      const get = ties => cpBeta69.applyPolicy({
        players: sortStandingsByTieBreakPriority(structuredClone(rows), ties), tieList: ties
      }).players.map(row => [row.id, row.beta69FinalRank]);
      const secondDE = 'Direct Encounter including forfeits (DE/P) [81]';
      const secondary = sortStandingsByTieBreakPriority(structuredClone(rows), [bh, tie, secondDE])
        .map(row => standingTieBreakValue(row, secondDE));
      return { priority: get([bh, tie]), cyclic: get([tie]), secondary };
    });
    assert.deepEqual(actual, { priority: [[1, 1], [2, 2], [3, 3]], cyclic: [[1, 1], [2, 1], [3, 1]], secondary: [0, 0, 0] });
  });
  // The displayed places and both text formats must use the same sporting
  // ranks, even before round one, after filtering and on a second refresh.
  await check('numeric places follow the ranking snapshot', async () => {
    await setup(roster(4), 1, false);
    const snapshot = () => page.evaluate(() => {
      const original = window.calculateFinalStandings;
      let calls = 0;
      window.calculateFinalStandings = () => { calls++; return original(); };
      let st;
      try { st = refreshFinalStandings(); } finally { window.calculateFinalStandings = original; }
      const places = text => text.split('\n').filter(line => line.includes('TEST ONLY Player'))
        .map(line => line.trim().split(/\s/)[0]);
      const rows = [...document.querySelectorAll('#finalStandingsBody tr')];
      return {
        cells: rows.map(row => row.querySelector('.final-place').textContent),
        highlighted: rows.flatMap((row, i) => row.classList.contains('final-gold') ? [i] : []),
        plain: places(cpBeta69.buildPlainText(st)), fixed: places(cpBeta69.buildFixedText(st)), calls
      };
    });
    const before = await snapshot();
    await setRound(1, [[1, 2, '1 - 0'], [3, 4, '1 - 0']]);
    const after = await snapshot();
    const filtered = await page.evaluate(() => {
      setStandingsPlayerSearch('Player 4');
      refreshFinalStandings();
      const rank = document.querySelector('#finalStandingsBody tr:not(.cp-search-hidden) .final-place')?.textContent;
      clearStandingsPlayerSearch();
      return rank;
    });
    const expected = (cells, highlighted) => ({ cells, highlighted, plain: cells.map(n => n + '.'), fixed: cells, calls: 1 });
    assert.deepEqual({ before, after, filtered }, {
      before: expected(['1=', '1=', '1=', '1='], []),
      after: expected(['1=', '1=', '3=', '3='], [0, 1]), filtered: '3='
    });
  });

  await check('incomplete tie resolutions keep shared ranks in TRF', async () => {
    await load(roster(4), [[[1, 2, '1 - 0'], [3, 4, '1 - 0']]]);
    const results = await page.evaluate(() => {
      const t = getCurrentTournament();
      const saved = t.finalTieResolution;
      try {
        t.finalTieResolution = { mode: 'same-place' };
        const st = calculateFinalStandings();
        const key = cpBeta69.splitGroups(st.players, st.tieList)[1].key;
        return [
          { mode: 'manual-order', manual: { [key]: ['audit-4'] } },
          { mode: 'drawing-lots', draws: { [key]: { values: { 'audit-4': 0.75 } } } }
        ].map(resolution => {
          t.finalTieResolution = resolution;
          const { players, tieList } = calculateFinalStandings();
          const report = __cpTrfCompliance.ratingRanks({ players, ties: tieList }, t, true);
          return [players.map(p => p.beta69FinalRank), players.map(p => report.ranks.get(p.id)), report.descriptors];
        });
      } finally { t.finalTieResolution = saved; }
    });
    const shared = [1, 1, 3, 3];
    assert.deepEqual(results, Array(2).fill([shared, shared, []]));
  });

  // Two independent pairs share first and third. The arbiter must be able to
  // review either pair without changing the order or results of the other.
  await check('manual ordering can target the second tied group', async () => {
    await load(roster(4), [[[1, 2, '1 - 0'], [3, 4, '1 - 0']]]);
    await page.evaluate(() => updateWorkflowTabs());
    await page.locator('#tabStandings').click();
    await page.locator('#standingsMainTitle').waitFor();
    const header = await page.evaluate(() => {
      const title = document.querySelector('#standingsMainTitle').getBoundingClientRect();
      const status = document.querySelector('#standingsStateLine').getBoundingClientRect();
      const repeat = document.querySelector('#cpBeta69RepeatBtn');
      return {
        separate: title.right <= status.left || title.bottom <= status.top,
        repeatVisible: repeat.getClientRects().length > 0
      };
    });
    assert.deepEqual(header, { separate: true, repeatVisible: false });
    await page.locator('#cpBeta69ManualBtn').click();
    const dialog = page.locator('#cpBeta69ManualDialog');
    assert.equal(await dialog.locator('option').count(), 2);
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
    if (page.viewportSize().width <= 760) {
      assert.ok(await dialog.locator('select, button').evaluateAll(controls =>
        controls.every(control => control.getBoundingClientRect().height >= 44)));
    }
    const move = async () => {
      await dialog.locator('select').selectOption({ index: 1 });
      await dialog.locator('[data-up="1"]').click();
    };
    const ranks = () => page.evaluate(() => calculateFinalStandings().players.map(p => [p.id, p.beta69FinalRank]));
    const shared = [[1, 1], [3, 1], [2, 3], [4, 3]];
    await move();
    assert.deepEqual(await ranks(), shared);
    await dialog.locator('#cpBeta69ManualCancel').click();
    assert.deepEqual(await ranks(), shared);
    await page.locator('#cpBeta69ManualBtn').click();
    await move();
    await dialog.locator('#cpBeta69ManualSave').click();
    await page.waitForFunction(() => !cpTournamentScopedOperationBusy, null, { timeout: 5000 });
    assert.deepEqual(await ranks(), [[1, 1], [3, 1], [4, 3], [2, 4]]);
    const state = await page.evaluate(() => {
      const t = getCurrentTournament();
      const { players, tieList } = calculateFinalStandings();
      const report = __cpTrfCompliance.ratingRanks({ players, ties: tieList }, t, true);
      return [t.finalTieResolution.audit.at(-1).order, t.pairings.liveBoards[1].map(b => b.result),
        [1, 2, 3, 4].map(id => report.ranks.get(id)), report.descriptors];
    });
    assert.deepEqual(state, [['audit-4', 'audit-2'], ['1 - 0', '1 - 0'], [1, 4, 1, 3], ['OTHER_MANUAL']]);
  });

  await check('a corrected result invalidates the manual preview', async () => {
    await load(roster(4), [[[1, 2, '1 - 0'], [3, 4, '1 - 0']]]);
    const actual = await page.evaluate(async () => {
      const t = getCurrentTournament();
      delete t.finalTieResolution;
      cpBeta69.openManualDialog();
      document.querySelector('#cpBeta69ManualRows [data-up="1"]').click();
      t.pairings.liveBoards[1][0].result = '0 - 1';
      const original = window.appAlert;
      let message;
      window.appAlert = text => { message = text; };
      try {
        await document.querySelector('#cpBeta69ManualSave').onclick();
        return [message, t.finalTieResolution.manual, t.finalTieResolution.audit, t.pairings.liveBoards[1][0].result];
      } finally { window.appAlert = original; }
    });
    assert.match(actual[0], /standings changed/i);
    assert.deepEqual(actual.slice(1), [{}, [], '0 - 1']);
  });

  await check('a failed manual save rolls back places and audit history', async () => {
    await load(roster(4), [[[1, 2, '1 - 0'], [3, 4, '1 - 0']]]);
    const actual = await page.evaluate(async () => {
      // Exercise exactly the manual commit retries, not an overlapping
      // automatic checkpoint from a preceding synthetic scenario.
      const scope = window.cpWebAutoSaveSyncScope;
      const previousAutosave = window.cpWebAutoSaveSyncEnabled();
      window.cpAutoSaveSync.setEnabled(scope, false);
      await window.cpWebWaitAutosaveIdle();
      await cpFlushPersistence();
      if (window.cpWebAutoSaveSyncEnabled()) throw new Error('Manual save fault test requires paused autosave');
      const t = getCurrentTournament();
      delete t.finalTieResolution;
      cpStateRevision++;
      stateDirty = true;
      cpBeta69.openManualDialog();
      // The setup mutates synthetic model data directly. Establish its own
      // durable starting point rather than inheriting the prior case's save.
      if (!await writePersistentState(false, true, { skipCloudAutosave: true })) {
        throw new Error('Could not establish manual-save fault fixture checkpoint');
      }
      const baseline = lastCommittedSnapshot?.data?.tournaments?.[data.currentTournament]?.finalTieResolution;
      if (!baseline || Object.keys(baseline.manual || {}).length || baseline.audit?.length) {
        throw new Error('Manual-save fault fixture checkpoint is not clean');
      }
      document.querySelector('#cpBeta69ManualRows [data-up="1"]').click();
      const original = window.writePersistentState, alert = window.appAlert;
      let rejected = 0;
      window.writePersistentState = async (...args) => {
        if (getCurrentTournament().finalTieResolution?.mode === 'manual-order') {
          rejected++;
          return false;
        }
        return original(...args);
      };
      window.appAlert = async () => {};
      try {
        await document.querySelector('#cpBeta69ManualSave').onclick();
        const t = getCurrentTournament();
        return [rejected, t.finalTieResolution.manual, t.finalTieResolution.audit,
          calculateFinalStandings().players.map(p => p.beta69FinalRank), cpTournamentScopedOperationBusy];
      } finally {
        window.writePersistentState = original;
        window.appAlert = alert;
        window.cpAutoSaveSync.setEnabled(scope, previousAutosave);
      }
    });
    assert.deepEqual(actual, [2, {}, [], [1, 1, 3, 3], 0]);
  });
  return { goldenPassed, goldenFailed };
}
