import table from './rating-tables.json' with { type: 'json' };

// Independent evaluator for individual events with standard scoring.
// FIDE handbook C.07, effective 1 March 2026. Scores are in half-point units
// until the return value is assembled. SB products therefore use quarter units.
const scores = {
  '1 - 0': [2, 0], '0 - 1': [0, 2], '½ - ½': [1, 1],
  '1F - 0F': [2, 0], '0F - 1F': [0, 2], '0F - 0F': [0, 0],
  PAB: [2], '1 BYE': [2], '½ BYE': [1], '0 BYE': [0]
};

const sum = values => values.reduce((total, value) => total + value, 0);
const average = values => values.length ? Math.round(sum(values) / values.length) : 0;
const averageAtHundredths = values => values.length ? Math.round(100 * sum(values) / values.length) / 100 : 0;

function performance(games) {
  if (!games.length) return { TPR: 0, PTP: 0 };
  const rating = average(games.map(game => game.rating));
  const score = sum(games.map(game => game.units));
  const lowest = Math.min(...games.map(game => game.rating));
  let lo = lowest - 800;
  let hi = Math.max(...games.map(game => game.rating)) + 800;
  while (lo < hi && score > 0) {
    const mid = Math.floor((lo + hi) / 2);
    const expected = sum(games.map(({ rating }) => {
      const difference = Math.abs(mid - rating);
      const high = table.differenceBands.find(([upper]) => upper >= difference)?.[1] ?? 100;
      return mid >= rating ? high : 100 - high;
    }));
    if (expected >= score * 50) hi = mid;
    else lo = mid + 1;
  }
  return { TPR: rating + table.scoreToDifference[Math.round(50 * score / games.length)], PTP: lo };
}

export function referenceStandings(players, rounds, announced, roundRobin = false, includeFore = true) {
  const games = new Map(players.map(({ pairingNumber }) => [pairingNumber, []]));
  for (const [index, round] of rounds.entries()) {
    for (const [white, black, result] of round) {
      if (!(result in scores)) continue;
      const [w, b] = scores[result];
      const forfeit = result.includes('F -');
      const kind = black ? (forfeit ? 'forfeit' : 'played')
        : (result === 'PAB' || w === 2 ? 'full' : 'requested');
      games.get(white).push({ index, opponent: black, units: w, kind, black: false });
      if (black) games.get(black).push({ index, opponent: white, units: b, kind, black: true });
    }
  }
  const scoresByPlayer = new Map([...games].map(([id, entries]) => [id, sum(entries.map(game => game.units))]));
  const voluntary = game => game.kind === 'requested' || (game.kind === 'forfeit' && game.units === 0);
  const adjusted = new Map([...games].map(([id, entries]) => {
    const lastNonVoluntary = entries.findLastIndex(game => !voluntary(game));
    return [id, sum(entries.map((game, i) => game.kind === 'requested' && i > lastNonVoluntary ? 1 : game.units))];
  }));
  const completed = rounds.findIndex(round => round.some(board => !(board[2] in scores)));
  const completedCount = completed < 0 ? rounds.length : completed;
  const ratings = new Map(players.map(p => [p.pairingNumber, p.rating]));

  function cut(contributions, low, high, sb = false) {
    const remaining = [...contributions];
    for (let i = 0; i < low && remaining.length; i++) {
      const bySignificance = [...remaining].sort((a, b) => a.bh - b.bh || (sb ? a.sb - b.sb : 0));
      const voluntaryEntries = remaining.filter(entry => entry.voluntary)
        .sort((a, b) => (sb ? a.sb - b.sb : a.bh - b.bh));
      const first = bySignificance[0];
      const preferred = voluntaryEntries[0];
      const remove = preferred && (!sb || preferred.sb >= first.sb) ? preferred : first;
      remaining.splice(remaining.indexOf(remove), 1);
    }
    remaining.sort((a, b) => b.bh - a.bh);
    return sum(remaining.slice(high).map(entry => sb ? entry.sb : entry.bh));
  }

  const foreRows = includeFore && rounds[announced - 1] && !roundRobin
    ? referenceStandings(players, rounds.map((round, i) => i === announced - 1
      ? round.map(([white, black, result]) => [white, black, black ? '½ - ½' : result]) : round), announced, false, false)
    : null;
  const perPlayer = players.map(({ pairingNumber: id }) => {
    const entries = games.get(id);
    const own = scoresByPlayer.get(id);
    const contributions = entries.map(game => {
      const base = roundRobin ? scoresByPlayer.get(game.opponent) ?? 0 : adjusted.get(game.opponent);
      const realOpponent = game.kind === 'played' || (roundRobin && game.kind === 'forfeit');
      const bh = realOpponent ? base : Math.min(own, base ?? announced);
      return { round: game.index + 1, opponent: game.opponent, bh, sb: bh * game.units, voluntary: !roundRobin && voluntary(game) };
    });
    // The synthetic regulations explicitly prescribe 1400 for an unrated opponent.
    const rated = entries.filter(game => game.kind === 'played')
      .map(game => ratings.get(game.opponent) || 1400).sort((a, b) => a - b);
    const ownPerf = performance(entries.filter(game => game.kind === 'played')
      .map(game => ({ units: game.units, rating: ratings.get(game.opponent) || 1400 })));
    const cumulative = Array.from({ length: completedCount }, (_, index) =>
      sum(entries.filter(game => game.index <= index).map(game => game.units)));
    return {
      id, score: own / 2, adjusted: adjusted.get(id) / 2,
      contributions: contributions.map(c => ({ ...c, bh: c.bh / 2, sb: c.sb / 4 })),
      values: {
        BH: cut(contributions, 0, 0) / 2, 'BH-C1': cut(contributions, 1, 0) / 2,
        'BH-C2': cut(contributions, 2, 0) / 2, 'BH-M1': cut(contributions, 1, 1) / 2,
        'BH-M2': cut(contributions, 2, 2) / 2,
        SB: cut(contributions, 0, 0, true) / 4, 'SB-C1': cut(contributions, 1, 0, true) / 4,
        'SB-C2': cut(contributions, 2, 0, true) / 4,
        WIN: entries.filter(game => game.units === 2).length,
        WON: entries.filter(game => game.units === 2 && (game.kind === 'played' || (roundRobin && game.kind === 'forfeit'))).length,
        BPG: entries.filter(game => game.black && (game.kind === 'played' || (roundRobin && game.kind === 'forfeit' && game.units > 0))).length,
        BWG: entries.filter(game => game.black && game.units === 2 && (game.kind === 'played' || (roundRobin && game.kind === 'forfeit'))).length,
        PS: sum(cumulative) / 2, 'PS-C1': sum(cumulative.slice(1)) / 2, 'PS-C2': sum(cumulative.slice(2)) / 2,
        REP: announced - entries.filter(voluntary).length,
        STD: sum(entries.map(game => {
          const rival = game.opponent ? games.get(game.opponent).find(other => other.index === game.index)?.units : 1;
          return Math.sign(game.units - (rival ?? 1)) + 1;
        })) / 2,
        ARO: average(rated), 'ARO-C1': average(rated.slice(1)), 'ARO-C2': average(rated.slice(2)),
        'ARO-M1': average(rated.slice(1, -1)), 'ARO-M2': average(rated.slice(2, -2)),
        RTNG: ratings.get(id), 'RTNG/R': -ratings.get(id),
        TPN: -id, 'TPN/R': id, ...ownPerf
      }
    };
  });
  const results = new Map(perPlayer.map(row => [row.id, row.values]));
  const foreValues = foreRows ? new Map(foreRows.map(row => [row.id, row.values])) : results;
  for (const row of perPlayer) {
    const opponents = games.get(row.id).filter(game => game.kind === 'played').map(game => game.opponent);
    row.values.AOB = averageAtHundredths(opponents.map(id => results.get(id).BH));
    row.values.APRO = average(opponents.map(id => results.get(id).TPR));
    row.values.APPO = average(opponents.map(id => results.get(id).PTP));
    if (includeFore && !roundRobin) {
      row.values['AOB/F'] = averageAtHundredths(opponents.map(id => foreValues.get(id).BH));
      for (const suffix of ['', '-C1', '-C2', '-M1', '-M2']) {
        row.values['FB' + suffix] = foreValues.get(row.id)['BH' + suffix];
      }
    }
  }
  return perPlayer;
}

// Exhaustively complete the missing mini-table in small independent golden
// cases. Positive minima over every completion give the strict guarantees
// required by Article 6.3. Production can calculate the same guarantee faster.
export function referenceEncounter(group, games, swiss = true) {
  if (group.length < 2) return [group];
  const pairs = group.flatMap((first, i) => group.slice(i + 1).map(second => [first, second]));
  const known = new Map(group.map(id => [id, 0]));
  const missing = [];
  for (const [first, second] of pairs) {
    const mutual = games.filter(([white, black]) =>
      (white === first && black === second) || (white === second && black === first));
    if (!mutual.length) {
      missing.push([first, second]);
      continue;
    }
    known.set(first, known.get(first) + sum(mutual.map(([white, , units]) => white === first ? units : 2 - units)) / mutual.length);
    known.set(second, known.get(second) + sum(mutual.map(([white, , units]) => white === second ? units : 2 - units)) / mutual.length);
  }
  if (!missing.length) {
    const scores = [...new Set(known.values())].sort((a, b) => b - a);
    return scores.length === 1 ? [group] : scores.flatMap(score =>
      referenceEncounter(group.filter(id => known.get(id) === score), games, swiss));
  }
  if (!swiss) return [group];
  if (missing.length > 10) throw new RangeError('Exhaustive Direct Encounter fixture is too large');
  const completions = [];
  function enumerate(current, index) {
    if (index === missing.length) {
      completions.push(current);
      return;
    }
    const [a, b] = missing[index];
    for (let score = 0; score <= 2; score++) {
      const next = new Map(current);
      next.set(a, next.get(a) + score);
      next.set(b, next.get(b) + 2 - score);
      enumerate(next, index + 1);
    }
  }
  enumerate(known, 0);
  const leaders = [];
  let remaining = group;
  while (remaining.length > 1) {
    const next = remaining.find(a => completions.every(table =>
      remaining.every(b => a === b || table.get(a) > table.get(b))));
    if (next === undefined) break;
    leaders.push([next]);
    remaining = remaining.filter(id => id !== next);
  }
  if (!leaders.length) return [group];
  return [...leaders, ...referenceEncounter(remaining, games, swiss)];
}
