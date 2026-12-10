import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPublicHubSnapshot } from '../../src/cloud/publicHubSnapshot';
import { generateStandingsCsv } from '../../src/engine/exportFormats';
import {
  calculateTournamentStandings,
  createTournamentTieBreakSnapshot,
  getStandingTieBreakValue,
  resolveDirectEncounter,
  sortStandingsWithTieBreaks
} from '../../src/engine/tiebreaks';
import type { BoardPairing, PlayerRoundState, Tournament } from '../../src/types';

const bh = 'Buchholz Tie-Break (2023) [84]';
const de = 'Direct Encounter (DE) [81]';

function event(liveBoards: Record<string, BoardPairing[]>, tieBreaks: string[] = []) {
  return {
    name: 'TEST ONLY - tie-break audit',
    settings: { rounds: '4', tournamentFormat: 'Individual Swiss' },
    pairings: { liveBoards },
    regulations: { tieBreaks, pabPoints: '0' },
    players: [1, 2, 3, 4].map(id => ({
      id, pairingNumber: id, localKey: 'p' + id, name: 'TEST ONLY ' + id, rating: 2000 - id, fed: 'FID'
    }))
  } as Tournament;
}

function board(white: number, black: number, result: BoardPairing['result'], number = 1): BoardPairing {
  return { whiteKey: 'p' + white, blackKey: black ? 'p' + black : '', result, board: number };
}

test('Pending boards do not create points, opponent contributions or completed rounds', () => {
  const tournament = event({
    '1': [board(1, 2, '1 - 0'), board(3, 4, '½ - ½', 2)],
    '2': [board(1, 3, '-'), board(2, 0, '-', 2)]
  }, [bh]);
  const standings = calculateTournamentStandings(tournament);
  const player = standings.players.find(row => row.id === 1)!;
  assert.equal(standings.completed, 1);
  assert.equal(player.score, 1);
  assert.equal(player.progressive, 1);
  assert.equal(player.rounds[1], null);
  const snapshot = createTournamentTieBreakSnapshot(tournament);
  assert.equal(snapshot.players[0].rounds[1], null);
  assert.equal(snapshot.players[1].rounds[1], null);
  assert.equal(buildPublicHubSnapshot(tournament).standings.final, false);

  tournament.pairings.liveBoards['1'][0].result = '0 - 1';
  const after = calculateTournamentStandings(tournament);
  assert.equal(after.players.find(row => row.id === 1)!.buchholz, 1);
  assert.equal(after.players.find(row => row.id === 2)!.buchholz, 0);
});

test('Configured zero-point PAB retains its award and stays a non-voluntary round', () => {
  const tournament = event({ '1': [board(1, 0, 'PAB')] });
  const result = calculateTournamentStandings(tournament);
  const player = result.players.find(row => row.id === 1)!;
  assert.equal(player.score, 0);
  assert.equal(player.fide2026ElementsStandard?.[0].category, 1);
  assert.equal(createTournamentTieBreakSnapshot(tournament).players[0].rounds[0]?.points, 0);
});

test('Direct Encounter reapplies to the remaining subgroup and supports repeated games', () => {
  const matches = [[1, 2, 0], [1, 3, .5], [2, 3, 0], [2, 4, 0], [3, 4, 0]];
  const rows = [1, 2, 3, 4].map(id => ({
    id, score: 2, rounds: matches.flatMap(([a, b, points]) =>
      id === a || id === b ? [{ opp: id === a ? b : a, played: true, points: id === a ? points : 1 - points }] : [])
  })) as PlayerRoundState[];
  assert.deepEqual(resolveDirectEncounter(rows).map(group => group.map(row => row.id)), [[4], [3], [2], [1]]);
  assert.deepEqual(resolveDirectEncounter(rows, { swiss: false }), [rows]);

  const repeated = [1, 2].map(id => ({
    id, score: 1, rounds: Array.from({ length: 3 }, (_, i) => ({
      opp: 3 - id, played: true, points: id === 1 ? Number(i === 1) : Number(i !== 1)
    }))
  })) as PlayerRoundState[];
  assert.deepEqual(resolveDirectEncounter(repeated).map(group => group.map(row => row.id)), [[2], [1]]);
});

test('Direct Encounter values and sporting ranks follow the configured priority', () => {
  const rows = [1, 2, 3].map((id, i) => ({
    id, score: 1, buchholz: i < 2 ? 3 : 2,
    rounds: [{ opp: id % 3 + 1, played: true, points: 1 }, { opp: (i + 2) % 3 + 1, played: true, points: 0 }]
  })) as PlayerRoundState[];
  const ranked = sortStandingsWithTieBreaks(rows, [bh, de]);
  assert.deepEqual(ranked.map(row => [row.id, row.standingRank, getStandingTieBreakValue(row, de)]),
    [[1, 1, 2], [2, 2, 1], [3, 3, 0]]);
  assert.deepEqual(sortStandingsWithTieBreaks(rows, [de]).map(row => row.standingRank), [1, 1, 1]);
  const deIncludingForfeits = 'Direct Encounter including forfeits (DE/P) [81]';
  assert.deepEqual(sortStandingsWithTieBreaks(rows, [bh, de, deIncludingForfeits])
    .map(row => getStandingTieBreakValue(row, deIncludingForfeits)), [0, 0, 0]);
});

test('CSV and Hub keep shared sporting places after a reload', () => {
  const tournament = event({ '1': [board(1, 2, '½ - ½'), board(3, 4, '½ - ½', 2)] }, [bh, de]);
  const recovered = JSON.parse(JSON.stringify(tournament)) as Tournament;
  assert.deepEqual(buildPublicHubSnapshot(recovered).standings.rows.map(row => row.rank), [1, 1, 1, 1]);
  assert.deepEqual(generateStandingsCsv(recovered).trim().split('\n').slice(1).map(row => row.split(',')[0]), ['1', '1', '1', '1']);
});

test('Round Robin uses scheduled opponents for SB and excludes Buchholz', () => {
  const tournament = event({
    '1': [board(1, 2, '0F - 1F'), board(3, 4, '½ - ½', 2)],
    '2': [board(1, 3, '1 - 0'), board(2, 4, '0 - 1', 2)],
    '3': [board(1, 4, '0 - 1'), board(2, 3, '0 - 1', 2)]
  }, [bh, 'Sonneborn-Berger Tie-Break (2023) [85]']);
  tournament.settings.tournamentFormat = 'Individual Round Robin';
  tournament.settings.rounds = '3';
  const result = calculateTournamentStandings(tournament);
  const player2 = result.players.find(row => row.id === 2)!;
  assert.equal(result.tieList.includes(bh), false);
  assert.equal(player2.sonneborn, 1);
  assert.equal(player2.gameWins, 1);
  assert.equal(player2.blackWins, 1);
  assert.equal(player2.blackGames, 1);
});

test('August 2024 history uses its own uncapped dummy and snapshot profile', () => {
  const tournament = event({
    '1': [board(1, 0, 'PAB')],
    '2': [board(1, 2, '1 - 0'), board(3, 4, '½ - ½', 2)],
    '3': [board(1, 3, '1F - 0F')]
  });
  tournament.regulations.pabPoints = '1';
  const playerOneBH = () => calculateTournamentStandings(tournament).players.find(row => row.id === 1)!.buchholz;
  tournament.settings.startDate = '2026-03-01';
  assert.equal(playerOneBH(), 2.5);
  tournament.settings.startDate = '2026-02-28';
  assert.equal(playerOneBH(), 6);
  assert.equal(createTournamentTieBreakSnapshot(tournament).rulesProfile, 'FIDE 2024-08');
});
