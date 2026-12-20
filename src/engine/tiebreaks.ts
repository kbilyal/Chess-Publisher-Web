/**
 * NOTICE: UNVERIFIED IMPLEMENTATION
 * 
 * In accordance with Chess-Publisher safety policy:
 * This tie-break implementation is currently unverified against the reference
 * Chess-Publisher v1.05.00 Stable baseline. An authoritative tie-break checker
 * (via TieBreakCheckerAdapter) is required before treating these calculations
 * as certified for official FIDE reporting.
 */

import {
  BoardPairing,
  Player,
  Tournament,
  PlayerRoundState,
  SpecialPrizeConfig,
  SpecialPrizeGroupResult,
  SpecialPrizePlayerResult,
  TieBreakRuleSet,
  TournamentTieBreakSnapshot,
  SnapshotPlayer,
  SnapshotRound
} from '../types';
import { formatScore, normalizeHalfPointScore } from './scoreFormat';

export { TieBreakRuleSet };
export type { TournamentTieBreakSnapshot, SnapshotPlayer, SnapshotRound };

export interface FinalStandingsResult {
  players: PlayerRoundState[];
  tieList: string[];
  completed: number;
}

export function fidePointsFromRound(round: any): number {
  if (!round) return 0;
  if (round.points !== undefined && Number.isFinite(Number(round.points))) {
    return Number(round.points);
  }
  const code = String(round.result || '').trim().slice(0, 1).toUpperCase();
  if (code === '1' || code === '+' || code === 'F' || code === 'U' || code === 'W') return 1;
  if (code === '=' || code === 'H' || code === 'D' || code === '½') return 0.5;
  return 0;
}

/**
 * FIDE Article 16.1.3:
 * A VUR is a round in which a player had a requested bye (half-point bye or zero-point bye)
 * or a forfeit loss (including any unplayed rounds after a player has withdrawn from the
 * tournament, which are treated as zero-point byes).
 */
export function isRequestedByeRound(round: any): boolean {
  if (!round) return false;
  if (round.kind === 'half-bye' || round.kind === 'zero-bye') return true;
  if (round.played === false) {
    if (round.kind === 'pairing-bye' || round.kind === 'full-bye') return false;
    if (round.kind === 'forfeit') return false;
    if (round.result === 'U' || round.result === 'PAB' || round.result === 'F' || round.result === '+') return false;
    if (round.kind === 'unplayed' || round.kind === 'withdrawn' || round.kind === 'absent') return true;
    const code = String(round.result || '').trim().toUpperCase();
    if (code === 'Z' || code === '0' || code === 'H' || code === '=' || code === '½' || code === '1/2') return true;
  }
  return false;
}

export function isForfeitLossRound(round: any): boolean {
  if (!round) return false;
  const res = String(round.result || '').trim().toUpperCase();
  return round.kind === 'forfeit' && (res === '-' || res === '0F' || res === '-:+');
}

export function isForfeitWinRound(round: any): boolean {
  if (!round) return false;
  const res = String(round.result || '').trim().toUpperCase();
  return round.kind === 'forfeit' && (res === '+' || res === '1F' || res === '+:-');
}

export function isVURRound(round: any): boolean {
  // FIDE 16.1.2: Voluntary unplayed round = requested bye or forfeit loss
  return isRequestedByeRound(round) || isForfeitLossRound(round);
}

/**
 * Categorize unplayed rounds according to FIDE Play-Off and Tie-Break Regulations
 * Effective 1 March 2026, Article 16.2:
 * 16.2.1: Pairing-allocated bye or full-point bye
 * 16.2.2: Forfeit win
 * 16.2.3: Requested bye, followed by at least one round that is not a VUR
 * 16.2.4: Forfeit loss
 * 16.2.5: Requested bye in the last round OR followed only by VUR rounds
 */
export function getUnplayedRoundCategory2026(player: PlayerRoundState, roundIndex: number, totalRounds: number): number {
  const round = player.rounds[roundIndex];
  if (!round || round.played !== false) return 0;

  // 16.2.1 Pairing Allocated Bye or Full-Point Bye
  if (
    round.kind === 'pairing-bye' ||
    round.kind === 'full-bye' ||
    round.result === 'U' ||
    round.result === 'PAB' ||
    (round.result === 'F' && fidePointsFromRound(round) === 1)
  ) {
    return 1;
  }

  // 16.2.2 Forfeit win
  if (isForfeitWinRound(round)) return 2;

  // 16.2.4 Forfeit loss
  if (isForfeitLossRound(round)) return 4;

  // Requested bye (half-bye, zero-bye, unplayed after withdrawal)
  if (isRequestedByeRound(round) || round.played === false) {
    let followedByNonVUR = false;
    for (let i = roundIndex + 1; i < totalRounds; i++) {
      const later = player.rounds[i];
      if (later && !isVURRound(later)) {
        followedByNonVUR = true;
        break;
      }
    }
    return followedByNonVUR ? 3 : 5;
  }

  return 0;
}

export function classifyUnplayedRound2026(player: PlayerRoundState, roundIndex: number, totalRounds: number): number {
  return getUnplayedRoundCategory2026(player, roundIndex, totalRounds);
}

/**
 * FIDE Article 16.3:
 * Adjusted score of player used for calculating opponents' tie-breaks.
 * For categories 16.2.1, 16.2.2, 16.2.3, 16.2.4: evaluates as WIN/DRAW/LOSS corresponding to awarded points.
 * For category 16.2.5: evaluates as DRAW regardless of awarded points.
 */
export function getAdjustedScoreForOpponents(
  player: PlayerRoundState,
  totalRounds: number,
  drawPoints: number = 0.5
): number {
  let adjusted = Number(player.score) || 0;

  for (let i = 0; i < totalRounds; i++) {
    const r = player.rounds[i];
    if (!r || r.played !== false) continue;

    const cat = getUnplayedRoundCategory2026(player, i, totalRounds);
    if (cat === 5) {
      const awarded = fidePointsFromRound(r);
      adjusted += drawPoints - awarded; // Category 16.2.5 evaluates as draw
    }
  }

  return adjusted;
}

export function calculateAdjustedScores2026(
  players: PlayerRoundState[],
  totalRounds: number,
  drawPoints: number = 0.5
): void {
  for (const p of players) {
    p.adjustedScore2026 = getAdjustedScoreForOpponents(p, totalRounds, drawPoints);
  }
}

/**
 * FIDE Article 16.4:
 * Dummy opponent score calculation for participant's own tie-break.
 * Article 16.4.1 Forfeits: min(participantFinalScore, scheduledOpponentAdjustedScore)
 * Article 16.4.2 Byes: min(participantFinalScore, drawPoints * totalRounds)
 */
export function getDummyOpponentScore(
  player: PlayerRoundState,
  roundIndex: number,
  totalRounds: number,
  scheduledOpponentAdjustedScore?: number,
  drawPoints: number = 0.5
): number {
  const cat = getUnplayedRoundCategory2026(player, roundIndex, totalRounds);
  const participantFinalScore = Number(player.score) || 0;

  if (cat === 2 || cat === 4) {
    const cap = scheduledOpponentAdjustedScore !== undefined
      ? scheduledOpponentAdjustedScore
      : participantFinalScore;
    return Math.min(participantFinalScore, cap);
  }

  const maxCap = drawPoints * totalRounds;
  return Math.min(participantFinalScore, maxCap);
}

export function getBuchholzContribution(
  player: PlayerRoundState,
  roundIndex: number,
  totalRounds: number,
  scheduledOpponentAdjustedScore?: number,
  drawPoints: number = 0.5
): number {
  return getDummyOpponentScore(player, roundIndex, totalRounds, scheduledOpponentAdjustedScore, drawPoints);
}

export function getSonnebornBergerContribution(
  player: PlayerRoundState,
  roundIndex: number,
  totalRounds: number,
  scheduledOpponentAdjustedScore?: number,
  drawPoints: number = 0.5
): number {
  const dummy = getDummyOpponentScore(player, roundIndex, totalRounds, scheduledOpponentAdjustedScore, drawPoints);
  const round = player.rounds[roundIndex];
  const awarded = fidePointsFromRound(round);
  return dummy * awarded;
}

export function makeOwnTieBreakElements2026(
  player: PlayerRoundState,
  byId: Map<number, PlayerRoundState>,
  totalRounds: number,
  options: { forfeitsAsPlayed?: boolean; drawPoints?: number; historicalDummy?: boolean; roundRobin?: boolean } = {}
): any[] {
  const elements: any[] = [];
  const forfeitsAsPlayed = !!options.forfeitsAsPlayed;
  const drawPoints = options.drawPoints !== undefined ? options.drawPoints : 0.5;

  for (let i = 0; i < totalRounds; i++) {
    const r = player.rounds[i];
    if (!r) continue;

    if ((r.played || (options.roundRobin && r.kind === 'forfeit')) && r.opp) {
      const opp = byId.get(r.opp);
      if (!opp) continue;

      const oppScore = Number(opp.adjustedScore2026) || 0;
      const points = fidePointsFromRound(r);

      elements.push({
        round: i + 1,
        kind: 'played',
        category: 0,
        vur: false,
        opponentId: r.opp,
        opponentRating: Number(opp.rating) || 0,
        bh: oppScore,
        sb: oppScore * points,
        sbSignificanceScore: oppScore,
        points
      });
      continue;
    }

    if (options.roundRobin) continue;

    const playedPabWithoutOpponent = (
      r.played === true && !Number(r.opp) &&
      (r.kind === 'pairing-bye' || String(r.result || '').toUpperCase() === 'U')
    );

    if (r.played === false || playedPabWithoutOpponent) {
      const cat = playedPabWithoutOpponent ? 1 : getUnplayedRoundCategory2026(player, i, totalRounds);
      const points = fidePointsFromRound(r);

      if (forfeitsAsPlayed && (cat === 2 || cat === 4) && r.opp && byId.has(r.opp)) {
        const scheduled = byId.get(r.opp)!;
        const oppScore = Number(scheduled.adjustedScore2026) || 0;
        elements.push({
          round: i + 1,
          kind: 'forfeit-as-played',
          category: cat,
          vur: false,
          opponentId: r.opp,
          opponentRating: Number(scheduled.rating) || 0,
          bh: oppScore,
          sb: oppScore * points,
          sbSignificanceScore: oppScore,
          points
        });
        continue;
      }

      // FIDE 16.4 Dummy score calculations
      const scheduled = r.opp ? byId.get(r.opp) : null;
      const scheduledAdj = scheduled ? Number(scheduled.adjustedScore2026) || 0 : undefined;
      const dummy = options.historicalDummy ? player.score : getDummyOpponentScore(player, i, totalRounds, scheduledAdj, drawPoints);

      // VUR determination per Article 16.1.3:
      // Category 1 (PAB, full bye) -> false
      // Category 2 (forfeit win) -> false
      // Category 3, 4, 5 (requested byes, forfeit losses, rounds after withdrawal) -> true
      const isVur = (cat === 3 || cat === 4 || cat === 5);

      elements.push({
        round: i + 1,
        kind: r.kind || 'unplayed',
        category: cat,
        vur: isVur,
        opponentId: r.opp || 0,
        opponentRating: 0,
        bh: dummy,
        sb: dummy * points,
        sbSignificanceScore: dummy,
        points
      });
    }
  }

  return elements;
}

/**
 * FIDE Article 16.5.1 Buchholz Cut-1 Exception:
 * When a modifier requires cutting the least significant value and player has one or more VURs,
 * cut the lowest contribution coming from a VUR, provided it is not lower than the normal least significant value.
 * lowestVurContribution = min(contributions from VUR)
 * normalLowest = min(all contributions)
 * cutValue = max(lowestVurContribution, normalLowest)
 */
export function chooseBuchholzLowCutIndex2026(elements: any[]): number {
  if (!elements.length) return -1;

  let globalIndex = 0;
  for (let i = 1; i < elements.length; i++) {
    if (elements[i].bh < elements[globalIndex].bh) globalIndex = i;
  }

  const vurIndexes = elements.map((e, i) => (e.vur ? i : -1)).filter(i => i >= 0);
  if (vurIndexes.length) {
    let vurIndex = vurIndexes[0];
    for (const i of vurIndexes) {
      if (elements[i].bh < elements[vurIndex].bh) vurIndex = i;
    }
    if (elements[vurIndex].bh >= elements[globalIndex].bh) {
      return vurIndex;
    }
  }

  return globalIndex;
}

/**
 * FIDE Article 16.5.1 Sonneborn-Berger Cut-1 Exception:
 * A = lowest contribution coming from a VUR
 * B = least significant SB value per Article 14.1 (lowest opponent score; tie-broken by lowest result)
 * Cut: max(A, B)
 */
export function chooseSBLowCutIndex2026(elements: any[]): number {
  if (!elements.length) return -1;

  let leastScore = Math.min(...elements.map(e => e.sbSignificanceScore));
  const leastCandidates = elements.map((e, i) => ({ e, i })).filter(x => x.e.sbSignificanceScore === leastScore);

  let globalIndex = leastCandidates[0].i;
  for (const x of leastCandidates) {
    if (x.e.sb < elements[globalIndex].sb) globalIndex = x.i;
  }

  const vurIndexes = elements.map((e, i) => (e.vur ? i : -1)).filter(i => i >= 0);
  if (vurIndexes.length) {
    let vurIndex = vurIndexes[0];
    for (const i of vurIndexes) {
      if (elements[i].sb < elements[vurIndex].sb) vurIndex = i;
    }
    if (elements[vurIndex].sb >= elements[globalIndex].sb) {
      return vurIndex;
    }
  }

  return globalIndex;
}

/**
 * FIDE Article 16.5 / 16.5.2 Apply FIDE Cut Modifiers
 */
export function applyFideCutModifier(
  elements: any[],
  mode: 'BH-C1' | 'BH-C2' | 'BH-M1' | 'BH-M2' | 'SB-C1' | 'SB-C2'
): any[] {
  const arr = [...elements];

  const cutLowBH = () => {
    const idx = chooseBuchholzLowCutIndex2026(arr);
    if (idx >= 0) arr.splice(idx, 1);
  };

  const cutHighBH = () => {
    if (!arr.length) return;
    let idx = 0;
    for (let i = 1; i < arr.length; i++) {
      if (arr[i].bh > arr[idx].bh) idx = i;
    }
    arr.splice(idx, 1);
  };

  const cutLowSB = () => {
    const idx = chooseSBLowCutIndex2026(arr);
    if (idx >= 0) arr.splice(idx, 1);
  };

  if (mode === 'BH-C1') {
    cutLowBH();
  } else if (mode === 'BH-C2') {
    cutLowBH();
    cutLowBH();
  } else if (mode === 'BH-M1') {
    cutLowBH();
    cutHighBH();
  } else if (mode === 'BH-M2') {
    cutLowBH();
    cutLowBH();
    cutHighBH();
    cutHighBH();
  } else if (mode === 'SB-C1') {
    cutLowSB();
  } else if (mode === 'SB-C2') {
    cutLowSB();
    cutLowSB();
  }

  return arr;
}

export function buchholzVariant2026(elements: any[], mode: 'BH' | 'C1' | 'C2' | 'M1' | 'M2'): number {
  if (mode === 'BH') {
    return elements.reduce((sum, e) => sum + e.bh, 0);
  }
  const cutMode = `BH-${mode}` as 'BH-C1' | 'BH-C2' | 'BH-M1' | 'BH-M2';
  const remaining = applyFideCutModifier(elements, cutMode);
  return remaining.reduce((sum, e) => sum + e.bh, 0);
}

export function sonnebornVariant2026(elements: any[], mode: 'SB' | 'C1' | 'C2'): number {
  if (mode === 'SB') {
    return elements.reduce((sum, e) => sum + e.sb, 0);
  }
  const cutMode = `SB-${mode}` as 'SB-C1' | 'SB-C2';
  const remaining = applyFideCutModifier(elements, cutMode);
  return remaining.reduce((sum, e) => sum + e.sb, 0);
}

// FIDE Rating Regulations Table 8.1.1 (Percentage score -> Dp rating difference)
const FIDE_PERFORMANCE_DP_BY_PERCENT: number[] = [
  -800,-677,-589,-538,-501,-470,-444,-422,-401,-383,-366,-351,-336,-322,-309,-296,-284,-273,-262,-251,-240,-230,-220,-211,-202,-193,-184,-175,-166,-158,-149,-141,-133,-125,-117,-110,-102,-95,-87,-80,-72,-65,-57,-50,-43,-36,-29,-21,-14,-7,0,
  7,14,21,29,36,43,50,57,65,72,80,87,95,102,110,117,125,133,141,149,158,166,175,184,193,202,211,220,230,240,251,262,273,284,296,309,322,336,351,366,383,401,422,444,470,501,538,589,677,800
];

export function fidePerformanceDifference(scoreFraction: number): number {
  const raw = Math.max(0, Math.min(1, Number(scoreFraction) || 0));
  const percent = Math.max(0, Math.min(100, Math.floor(raw * 100 + 0.5)));
  return FIDE_PERFORMANCE_DP_BY_PERCENT[percent];
}

export function fideRoundedAverage(values: number[]): number {
  const nums = (values || []).map(Number).filter(Number.isFinite);
  if (!nums.length) return 0;
  return Math.floor((nums.reduce((a, b) => a + b, 0) / nums.length) + 0.5);
}

export function fideExpectedScoreAtRating(playerRating: number, opponentRating: number): number {
  const a = Number(playerRating), b = Number(opponentRating);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0.5;
  const d = Math.abs(Math.round(a - b));
  const bands: [number, number][] = [
    [3,.50],[10,.51],[17,.52],[25,.53],[32,.54],[39,.55],[46,.56],[53,.57],[61,.58],[68,.59],[76,.60],[83,.61],[91,.62],[98,.63],[106,.64],[113,.65],
    [121,.66],[129,.67],[137,.68],[145,.69],[153,.70],[162,.71],[170,.72],[179,.73],[188,.74],[197,.75],[206,.76],[215,.77],[225,.78],[235,.79],[245,.80],[256,.81],
    [267,.82],[278,.83],[290,.84],[302,.85],[315,.86],[328,.87],[344,.88],[357,.89],[374,.90],[391,.91],[411,.92],[432,.93],[456,.94],[484,.95],[517,.96],[559,.97],
    [619,.98],[735,.99]
  ];
  let high = 1.0;
  for (const [maxD, p] of bands) {
    if (d <= maxD) { high = p; break; }
  }
  if (a === b) return 0.5;
  return a > b ? high : 1 - high;
}

export function fidePerfectTournamentPerformance(games: { opponentRating: number; points: number }[]): number {
  const rated = (games || []).filter(g => Number(g.opponentRating) > 0);
  if (!rated.length) return 0;
  const score = rated.reduce((sum, g) => sum + Number(g.points || 0), 0);
  const ratings = rated.map(g => Number(g.opponentRating));
  if (score <= 1e-12) return Math.min(...ratings) - 800;

  let lo = Math.min(...ratings) - 1000;
  let hi = Math.max(...ratings) + 1000;
  const expected = (rating: number) => rated.reduce((sum, g) => sum + fideExpectedScoreAtRating(rating, g.opponentRating), 0);
  
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (expected(mid) + 1e-12 >= score) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

export function calculateAllTieBreaks(
  players: PlayerRoundState[],
  totalRounds: number,
  isRoundRobin: boolean = false,
  drawPoints: number = 0.5,
  progressiveRounds: number = totalRounds,
  historicalDummy = false
): void {
  const byId = new Map<number, PlayerRoundState>(players.map(p => [p.id, p]));
  if (isRoundRobin) {
    for (const player of players) player.adjustedScore2026 = player.score;
  } else {
    calculateAdjustedScores2026(players, totalRounds, drawPoints);
  }

  for (const p of players) {
    const options = { drawPoints, historicalDummy, roundRobin: isRoundRobin };
    const stdElements = makeOwnTieBreakElements2026(p, byId, totalRounds, options);
    const forfeitElements = isRoundRobin ? stdElements
      : makeOwnTieBreakElements2026(p, byId, totalRounds, { ...options, forfeitsAsPlayed: true });

    p.fide2026Elements = stdElements;
    p.fide2026ElementsStandard = stdElements;
    p.fide2026ElementsForfeits = forfeitElements;

    p.buchholz = buchholzVariant2026(stdElements, 'BH');
    p.buchholzCut1 = buchholzVariant2026(stdElements, 'C1');
    p.buchholzCut2 = buchholzVariant2026(stdElements, 'C2');
    p.buchholzMedian1 = buchholzVariant2026(stdElements, 'M1');
    p.buchholzMedian2 = buchholzVariant2026(stdElements, 'M2');

    p.sonneborn = sonnebornVariant2026(stdElements, 'SB');
    p.sonnebornCut1 = sonnebornVariant2026(stdElements, 'C1');
    p.sonnebornCut2 = sonnebornVariant2026(stdElements, 'C2');

    // Progressive score
    let progressive = 0;
    let running = 0;
    const oppRatings: number[] = [];

    for (let r = 0; r < totalRounds; r++) {
      const g = p.rounds[r];
      if (g) {
        running += fidePointsFromRound(g);
      }
      if (r < progressiveRounds) progressive += running;

      if (g && g.played && g.opp) {
        const opp = byId.get(g.opp);
        if (opp && Number(opp.rating) > 0) oppRatings.push(Number(opp.rating));
      }
    }

    p.progressive = progressive;
    p.progressiveCut1 = progressiveRounds ? progressive - fidePointsFromRound(p.rounds[0]) : 0;
    p.aro = oppRatings.length ? fideRoundedAverage(oppRatings) : 0;
    p.aroCut1 = fideRoundedAverage([...oppRatings].sort((a, b) => a - b).slice(1));

    // Performance ratings
    const validGames = (p.rounds || []).filter(g => g && g.played && g.opp && byId.has(g.opp)).map(g => {
      const opp = byId.get(g.opp)!;
      return { opponentRating: Number(opp.rating) || 1400, points: fidePointsFromRound(g) };
    });

    if (validGames.length > 0) {
      const score = validGames.reduce((sum, g) => sum + g.points, 0);
      p.tpr = p.aro + fidePerformanceDifference(score / validGames.length);
      p.ptp = fidePerfectTournamentPerformance(validGames);
    } else {
      p.tpr = 0;
      p.ptp = 0;
    }

    // Direct encounter placeholder (resolved during ranking group sort)
    p.directEncounter = 0;

    // Koya system
    const regularOpponents = (p.rounds || []).filter(g => g && g.played && g.opp && byId.has(g.opp)).map(g => byId.get(g.opp)!);
    p.koya = regularOpponents.reduce((sum, opp) => {
      if ((Number(opp.score) || 0) < totalRounds / 2) return sum;
      const match = (p.rounds || []).find(g => g && g.played && g.opp === opp.id);
      return sum + (match ? fidePointsFromRound(match) : 0);
    }, 0);

    // Opponent rating sum without one
    p.opponentRatingSumWithoutOne = oppRatings.length > 1
      ? [...oppRatings].sort((a, b) => a - b).slice(1).reduce((sum, r) => sum + r, 0)
      : 0;

    p.blackGames = (p.colors || []).filter(c => c === 'b').length;
    p.roundsElectedToPlay = totalRounds - p.rounds.filter(isVURRound).length;
    if (isRoundRobin) {
      const winsByForfeit = p.rounds.filter(isForfeitWinRound);
      const blackForfeitWins = winsByForfeit.filter(game => game?.color === 'b').length;
      p.gameWins += winsByForfeit.length;
      p.blackWins += blackForfeitWins;
      p.blackGames += blackForfeitWins;
    }
  }

  // Average Opponents Buchholz (AOB)
  for (const p of players) {
    const regularOpponents = (p.rounds || []).filter(g => g && g.played && g.opp && byId.has(g.opp)).map(g => byId.get(g.opp)!);
    if (regularOpponents.length > 0) {
      const aobRaw = regularOpponents.reduce((sum, opp) => sum + (Number(opp.buchholz) || 0), 0) / regularOpponents.length;
      p.averageOpponentsBuchholz = Math.floor(aobRaw * 100 + 0.5) / 100;
    } else {
      p.averageOpponentsBuchholz = 0;
    }

    const perfOpponents = regularOpponents.filter(o => o.tpr && o.tpr > 0);
    p.apro = perfOpponents.length ? fideRoundedAverage(perfOpponents.map(o => o.tpr || 0)) : 0;
    p.appo = perfOpponents.length ? fideRoundedAverage(perfOpponents.map(o => o.ptp || 0)) : 0;
  }
}

/**
 * FIDE Article 6 Direct Encounter recursive resolution for tied score groups.
 */
export function resolveDirectEncounter(
  group: PlayerRoundState[],
  options: { swiss?: boolean; countForfeits?: boolean } = {}
): PlayerRoundState[][] {
  if (group.length <= 1) return [group];

  const ids = new Set(group.map(player => player.id));
  const table = new Map(group.map(player => {
    const opponents = new Map<number, { points: number; count: number }>();
    for (const game of player.rounds) {
      if (!game?.opp || !ids.has(game.opp) ||
          !(game.played || (options.countForfeits && game.kind === 'forfeit'))) continue;
      const previous = opponents.get(game.opp) ?? { points: 0, count: 0 };
      opponents.set(game.opp, { points: previous.points + fidePointsFromRound(game), count: previous.count + 1 });
    }
    const averageSum = [...opponents.values()].reduce((sum, opponent) => sum + opponent.points / opponent.count, 0);
    const missing = group.length - 1 - opponents.size;
    return [player, { score: Number(averageSum.toFixed(9)), missing }] as const;
  }));

  if ([...table.values()].every(row => row.missing === 0)) {
    const buckets = new Map<number, PlayerRoundState[]>();
    for (const [player, { score }] of table) {
      const bucket = buckets.get(score) ?? [];
      bucket.push(player);
      buckets.set(score, bucket);
    }
    if (buckets.size === 1) return [group];
    return [...buckets.entries()].sort(([a], [b]) => b - a)
      .flatMap(([, bucket]) => resolveDirectEncounter(bucket, options));
  }

  if (options.swiss === false) return [group];
  const resolved: PlayerRoundState[][] = [];
  let remaining = group;
  while (remaining.length > 1) {
    // Article 6.3 compares guarantees on the original mini-table until no
    // further rank is certain. All points from a missing game are possible.
    const certain = remaining.find(player => remaining.every(other => {
      if (player === other) return true;
      const rival = table.get(other)!;
      return table.get(player)!.score > rival.score + rival.missing;
    }));
    if (!certain) break;
    resolved.push([certain]);
    remaining = remaining.filter(player => player !== certain);
  }
  if (!resolved.length) return [group];
  return [...resolved, ...resolveDirectEncounter(remaining, options)];
}

export function getStandingTieBreakValue(player: PlayerRoundState, tieName: string): number {
  const text = String(tieName || '').trim();
  const upper = text.toUpperCase();

  if (text.includes('Buchholz Cut-1') || /^BH(?:[:\s]|$).*C1$/i.test(upper) || upper === 'BH/C1' || upper === 'BH-C1' || upper === 'BH:GP/C1') return Number(player.buchholzCut1 || 0);
  if (text.includes('Buchholz Cut-2') || upper === 'BH/C2' || upper === 'BH-C2' || upper === 'BH:GP/C2') return Number(player.buchholzCut2 || 0);
  if (text.includes('Median Buchholz 2') || upper === 'BH/M2' || upper === 'BH-M2' || upper === 'BH:GP/M2') return Number(player.buchholzMedian2 || 0);
  if (text.includes('Median Buchholz') || upper === 'BH/M1' || upper === 'BH-M1' || upper === 'BH:GP/M1') return Number(player.buchholzMedian1 || 0);
  if (text.includes('Buchholz Tie-Break') || upper === 'BH' || upper === 'BH:GP') return Number(player.buchholz || 0);

  if (text.includes('Sonneborn-Berger Cut-1') || upper === 'SB/C1' || upper === 'SB-C1' || upper === 'SB:GP/C1') return Number(player.sonnebornCut1 || 0);
  if (text.includes('Sonneborn-Berger Cut-2') || upper === 'SB/C2' || upper === 'SB-C2' || upper === 'SB:GP/C2') return Number(player.sonnebornCut2 || 0);
  if (text.includes('Sonneborn-Berger') || upper === 'SB' || upper === 'SB:GP') return Number(player.sonneborn || 0);

  if (/Direct Encounter/i.test(text) || upper === 'DE' || upper === 'DE/P') return player.directEncounterByCriterion
    ? player.directEncounterByCriterion[text] ?? 0 : player.directEncounter ?? 0;
  if (text.includes('Average of Opponents\' Buchholz') || upper === 'AOB') return Number(player.averageOpponentsBuchholz || 0);
  if (/Average Rating of Opponents.*(?:Cut-1|ARO[-/]C1)/i.test(text) || upper === 'ARO/C1' || upper === 'ARO-C1') return Number(player.aroCut1 || 0);
  if (text.includes('Average Rating of Opponents') || upper === 'ARO') return Number(player.aro || 0);

  if (text.includes('victories (WIN)') || upper === 'WIN' || upper === 'WIN:GP') return Number(player.wins || 0);
  if (text.includes('games won (WON)') || upper === 'WON' || upper === 'WON:GP') return Number(player.gameWins || 0);
  if (text.includes('played with Black (BPG)') || upper === 'BPG') return Number(player.blackGames || 0);
  if (text.includes('won with Black (BWG)') || upper === 'BWG') return Number(player.blackWins || 0);

  if (text.includes('Performance Tie-Break (TPR)') || upper === 'TPR') return Number(player.tpr || 0);
  if (text.includes('Performance Tie-Break (PTP)') || upper === 'PTP') return Number(player.ptp || 0);
  if (text.includes('Performance Tie-Break (APRO)') || upper === 'APRO') return Number(player.apro || 0);
  if (text.includes('Performance Tie-Break (APPO)') || upper === 'APPO') return Number(player.appo || 0);

  if (/Rounds (?:one )?Elected to Play|\bREP\b/i.test(text)) return Number(player.roundsElectedToPlay || 0);
  if (/Progressive Score.*(?:Cut-1|PS[-/]C1)/i.test(text) || upper === 'PS/C1' || upper === 'PS-C1') return Number(player.progressiveCut1 || 0);
  if (text.includes('Progressive Score') || upper === 'PS') return Number(player.progressive || 0);
  if (text.includes('Koya System') || upper === 'KS') return Number(player.koya || 0);
  if (text.includes('Sum of the ratings of the opponents')) return Number(player.opponentRatingSumWithoutOne || 0);

  return 0;
}

export function sortStandingsWithTieBreaks(
  players: PlayerRoundState[],
  tieBreakList: string[],
  options: { roundRobin?: boolean; forfeitCriteria?: Set<string> } = {}
): PlayerRoundState[] {
  const scoreGroups = new Map<number, PlayerRoundState[]>();
  for (const player of players) {
    player.directEncounter = 0;
    player.directEncounterByCriterion = Object.create(null);
    const score = Number(player.score.toFixed(9));
    const group = scoreGroups.get(score) ?? [];
    group.push(player);
    scoreGroups.set(score, group);
  }

  const resolve = (group: PlayerRoundState[], index: number): PlayerRoundState[][] => {
    const tie = tieBreakList[index];
    if (group.length <= 1 || !tie) return [group];

    if (/Direct Encounter/i.test(tie) || /^DE(?:\/P)?$/i.test(tie.trim())) {
      const buckets = resolveDirectEncounter(group, {
        swiss: !options.roundRobin,
        countForfeits: options.roundRobin || options.forfeitCriteria?.has(tie) || /DE\/P/i.test(tie)
      });
      if (buckets.length > 1) {
        let position = 0;
        for (const bucket of buckets) {
          for (const player of bucket) {
            const value = group.length - position;
            player.directEncounterByCriterion![tie] ??= value;
            player.directEncounter ||= value;
          }
          position += bucket.length;
        }
      }
      return buckets.flatMap(bucket => resolve(bucket, index + 1));
    }

    const groups = new Map<number, PlayerRoundState[]>();
    for (const player of group) {
      const value = Number(getStandingTieBreakValue(player, tie).toFixed(9));
      const bucket = groups.get(value) ?? [];
      bucket.push(player);
      groups.set(value, bucket);
    }
    return [...groups.entries()].sort(([a], [b]) => b - a)
      .flatMap(([, bucket]) => resolve(bucket, index + 1));
  };

  const ordered = [...scoreGroups.entries()].sort(([a], [b]) => b - a);
  let rank = 1;
  return ordered.flatMap(([, group]) => resolve(group, 0).flatMap(bucket => {
    const presentation = [...bucket].sort((a, b) =>
      a.id - b.id ||
      String(a.key || '').localeCompare(String(b.key || '')) ||
      String(a.name || '').localeCompare(String(b.name || ''))
    );
    const isTied = presentation.length > 1;
    for (const player of presentation) {
      player.standingRank = rank;
      player.isTiedRank = isTied;
    }
    rank += presentation.length;
    return presentation;
  }));
}

function decodeBye(board: BoardPairing, result: string, tournament: Tournament): {
  code: string;
  points: number;
  kind: 'pairing-bye' | 'full-bye' | 'half-bye' | 'zero-bye' | 'unplayed';
} | null {
  if (board.entryType === 'PAB' || result === 'PAB') {
    const configured = Number.parseFloat(tournament.regulations?.pabPoints ?? '1');
    return { code: 'U', points: board.pabPoints ?? (Number.isFinite(configured) ? configured : 1), kind: 'pairing-bye' };
  }
  if (board.entryType === 'ZERO_POINT_BYE' || result === '0 BYE' || result === 'Z' ||
      (board.entryType === 'REQUESTED_BYE' && board.byePoints === 0)) {
    return { code: 'Z', points: 0, kind: 'zero-bye' };
  }
  if (board.entryType === 'REQUESTED_BYE' || ['1 BYE', 'FULL BYE', '½ BYE', '1/2 BYE', '0.5 BYE'].includes(result)) {
    if (board.byePoints === 1 || result === '1 BYE' || result === 'FULL BYE') {
      return { code: 'F', points: 1, kind: 'full-bye' };
    }
    return { code: 'H', points: board.byePoints ?? 0.5, kind: 'half-bye' };
  }
  if (board.entryType === 'UNPAIRED' || board.entryType === 'ABSENT' || board.entryType === 'WITHDRAWN') {
    return { code: 'Z', points: 0, kind: 'unplayed' };
  }
  return null;
}

function usesAugust2024TieBreakRules(tournament: Tournament): boolean {
  const start = String(tournament.settings.startDate || '').slice(0, 10);
  const version = tournament.regulations?.tieBreakRuleSet;
  return start >= '2024-08-01' && start < '2026-03-01' &&
    (!version || version === TieBreakRuleSet.Legacy);
}

export function calculateTournamentStandings(tournament: Tournament): FinalStandingsResult {
  const players = tournament.players || [];
  let completedRounds = 0;
  const announcedRounds = parseInt(tournament.settings.rounds) || 7;
  const isRoundRobin = tournament.settings.tournamentFormat === 'Individual Round Robin';

  // Build PlayerRoundState array
  const byKey = new Map<string, PlayerRoundState>();
  const states: PlayerRoundState[] = players.map(p => {
    const state: PlayerRoundState = {
      id: p.pairingNumber || p.id,
      key: p.localKey,
      name: p.name,
      rating: p.rating,
      fed: p.fed,
      fideId: p.fideId,
      birth: p.birth,
      gender: p.gender,
      title: p.title,
      joinedFromRound: p.joinedFromRound || 1,
      score: 0,
      wins: 0,
      gameWins: 0,
      blackWins: 0,
      opponents: [],
      colors: [],
      byeCount: 0,
      fullPointUnplayed: 0,
      rounds: Array(announcedRounds).fill(null),
      sourcePlayer: p
    };
    byKey.set(p.localKey, state);
    return state;
  });

  // Replay liveBoards
  for (let r = 1; r <= announcedRounds; r++) {
    const boards = tournament.pairings?.liveBoards?.[String(r)];
    if (!Array.isArray(boards)) continue;

    for (const b of boards) {
      const pWhite = byKey.get(b.whiteKey);
      const pBlack = byKey.get(b.blackKey);
      const res = String(b.result || '').trim().toUpperCase();

      if (pWhite && pBlack) {
        let rw = ' ';
        let rb = ' ';
        let played = false;

        if (res === '1 - 0' || res === '1-0' || res === '1:0') { rw = '1'; rb = '0'; played = true; }
        else if (res === '0 - 1' || res === '0-1' || res === '0:1') { rw = '0'; rb = '1'; played = true; }
        else if (/^(?:½\s*-\s*½|1\/2\s*-\s*1\/2|0\.5\s*-\s*0\.5|=)$/.test(res)) { rw = '='; rb = '='; played = true; }
        else if (res === '1F - 0F' || res === '1F-0F' || res === '+:-') { rw = '+'; rb = '-'; played = false; }
        else if (res === '0F - 1F' || res === '0F-1F' || res === '-:+') { rw = '-'; rb = '+'; played = false; }
        else if (res === '0F - 0F' || res === '0F-0F' || res === '-:-') { rw = '-'; rb = '-'; played = false; }

        if (played) {
          pWhite.opponents.push(pBlack.id);
          pBlack.opponents.push(pWhite.id);
          pWhite.colors.push('w');
          pBlack.colors.push('b');

          pWhite.rounds[r - 1] = { opp: pBlack.id, color: 'w', result: rw, played: true, kind: 'played' };
          pBlack.rounds[r - 1] = { opp: pWhite.id, color: 'b', result: rb, played: true, kind: 'played' };

          const pw = fidePointsFromRound(pWhite.rounds[r - 1]);
          const pb = fidePointsFromRound(pBlack.rounds[r - 1]);
          pWhite.score += pw;
          pBlack.score += pb;
          if (pw === 1) { pWhite.wins++; pWhite.gameWins++; }
          if (pb === 1) { pBlack.wins++; pBlack.gameWins++; pBlack.blackWins++; }
        } else if (rw === '+' || rw === '-') {
          pWhite.rounds[r - 1] = { opp: pBlack.id, color: 'w', result: rw, played: false, kind: 'forfeit' };
          pBlack.rounds[r - 1] = { opp: pWhite.id, color: 'b', result: rb, played: false, kind: 'forfeit' };
          const pw = fidePointsFromRound(pWhite.rounds[r - 1]);
          const pb = fidePointsFromRound(pBlack.rounds[r - 1]);
          pWhite.score += pw;
          pBlack.score += pb;
          if (pw === 1) pWhite.wins++;
          if (pb === 1) pBlack.wins++;
        }
      } else {
        const single = pWhite || pBlack;
        if (!single) continue;

        const bye = decodeBye(b, res, tournament);
        if (!bye) continue;
        single.rounds[r - 1] = { opp: 0, color: '-', result: bye.code, played: false, kind: bye.kind, points: bye.points };
        single.score += bye.points;
        if (bye.points === 1) single.wins++;
        single.byeCount++;
      }
    }
    const recordedPlayers = boards.every(board => {
      const white = byKey.get(board.whiteKey);
      const black = byKey.get(board.blackKey);
      return (white || black) && (!white || white.rounds[r - 1]) && (!black || black.rounds[r - 1]);
    });
    if (completedRounds === r - 1 && boards.length && recordedPlayers) completedRounds = r;
  }

  // Normalize final scores to exact half-point precision before tie-break calculations
  for (const state of states) {
    const normalizedScore = normalizeHalfPointScore(state.score);
    state.score = Number.isFinite(normalizedScore) ? normalizedScore : 0;
  }

  // Calculate tiebreaks
  const drawPoints = tournament.regulations?.pointsForDraw !== undefined
    ? Number(tournament.regulations.pointsForDraw)
    : 0.5;
  calculateAllTieBreaks(states, announcedRounds, isRoundRobin, drawPoints, completedRounds,
    usesAugust2024TieBreakRules(tournament));

  // Sort by regulations tiebreak list
  const tieList = (tournament.regulations?.tieBreaks || []).filter(tie =>
    !isRoundRobin || !/Buchholz|\bAOB\b|\bFB\b/i.test(tie));
  const forfeitCriteria = new Set(tieList.filter(tie => tournament.regulations?.tieBreakOptions?.[tie]?.countForfeits));
  const sorted = sortStandingsWithTieBreaks(states, tieList, { roundRobin: isRoundRobin, forfeitCriteria });

  return {
    players: sorted,
    tieList,
    completed: completedRounds
  };
}

function extractBirthYear(birth?: string): number {
  const match = String(birth || '').match(/(18\d{2}|19\d{2}|20\d{2})/);
  return match ? Number(match[1]) : 0;
}

function buildSpecialPrizeGroup(
  name: string,
  kind: string,
  eligible: PlayerRoundState[],
  places: number,
  tieList: string[]
): SpecialPrizeGroupResult {
  let categoryPlace = 0;
  const ranked: SpecialPrizePlayerResult[] = eligible.map((player, index) => {
    const prev = index > 0 ? eligible[index - 1] : null;
    const sameOverallRank =
      prev !== null &&
      Number.isFinite(player.standingRank) &&
      Number.isFinite(prev.standingRank) &&
      player.standingRank === prev.standingRank;
    if (!sameOverallRank) {
      categoryPlace = index + 1;
    }
    return {
      ...player,
      specialPrizePlace: categoryPlace,
      specialPrizeTied: false
    };
  });

  // Mark every eligible player sharing a category place with at least one other player
  const placeCounts = new Map<number, number>();
  for (const player of ranked) {
    const place = player.specialPrizePlace || 0;
    placeCounts.set(place, (placeCounts.get(place) || 0) + 1);
  }
  for (const player of ranked) {
    player.specialPrizeTied = (placeCounts.get(player.specialPrizePlace || 0) || 0) > 1;
  }

  const candidates = ranked.filter(player => (player.specialPrizePlace || 0) <= places);
  const cutoffTie = candidates.length > places;

  if (cutoffTie && ranked.length >= places) {
    const cutoffPlayer = ranked[places - 1];
    const cutoffPlace = cutoffPlayer.specialPrizePlace || places;
    const cutoffScore = formatScore(cutoffPlayer.score);
    const tiedAtCutoff = candidates.filter(player => player.specialPrizePlace === cutoffPlace);
    const remainingSpots = Math.max(1, places - (cutoffPlace - 1));
    const note =
      `Unresolved tie at prize cutoff (${cutoffScore} pts): ${tiedAtCutoff.length} candidates tied for ` +
      `${remainingSpots} remaining ${remainingSpots === 1 ? 'place' : 'places'} ` +
      `(${candidates.length} eligible candidates for ${places} ${places === 1 ? 'place' : 'places'}). ` +
      `All ${candidates.length} candidates are listed below. Display order is not an award decision; ` +
      `resolve according to tournament regulations before awarding prizes.`;
    return {
      name,
      kind,
      players: candidates,
      cutoffTie: true,
      cutoffScore,
      tiedCutoffCount: tiedAtCutoff.length,
      remainingSpots,
      places,
      note,
      tieList
    };
  }

  return {
    name,
    kind,
    players: ranked.slice(0, places),
    cutoffTie: false,
    places,
    note: '',
    tieList
  };
}

export function calculateSpecialPrizes(
  standings: PlayerRoundState[],
  config: SpecialPrizeConfig,
  currentYear: number = 2026,
  tieList: string[] = []
): SpecialPrizeGroupResult[] {
  const results: SpecialPrizeGroupResult[] = [];
  const places = Math.min(20, Math.max(1, Math.trunc(Number(config.places) || 3)));
  const allowHigherYouth = config.allowHigherYouthGroups === true;
  const pickedAges = new Set(config.ages || []);

  // 1. Age Categories (U8..U20 mutually exclusive unless allowHigherYouthGroups is enabled)
  const youthAges = [8, 10, 12, 14, 16, 18, 20].filter(age => pickedAges.has(`U${age}`));
  let youngerBoundary: number | null = null;
  for (const age of youthAges) {
    const minBirthYear = currentYear - age;
    const maxBirthYear = allowHigherYouth || youngerBoundary === null ? null : youngerBoundary - 1;
    const eligible = standings.filter(p => {
      const birthYear = extractBirthYear(p.birth);
      if (!birthYear || birthYear > currentYear) return false;
      return birthYear >= minBirthYear && (maxBirthYear === null || birthYear <= maxBirthYear);
    });
    const rangeLabel = maxBirthYear === null ? `${minBirthYear}+` : `${minBirthYear}-${maxBirthYear}`;
    results.push(buildSpecialPrizeGroup(`Best Junior U${age} (Born ${rangeLabel})`, 'age', eligible, places, tieList));
    youngerBoundary = minBirthYear;
  }

  // Senior Categories (65+, 50+ mutually exclusive when both selected)
  const seniorAges = [65, 50].filter(age => pickedAges.has(`${age}+`));
  let olderBoundary: number | null = null;
  for (const age of seniorAges) {
    const maxBirthYear = currentYear - age;
    const minBirthYear = olderBoundary === null ? null : olderBoundary + 1;
    const eligible = standings.filter(p => {
      const birthYear = extractBirthYear(p.birth);
      return birthYear > 0 && birthYear <= maxBirthYear && (minBirthYear === null || birthYear >= minBirthYear);
    });
    const label = age === 65 ? 'Best Veteran 65+' : 'Best Senior 50+';
    const rangeLabel = minBirthYear === null ? `≤${maxBirthYear}` : `${minBirthYear}-${maxBirthYear}`;
    results.push(buildSpecialPrizeGroup(`${label} (Born ${rangeLabel})`, 'age', eligible, places, tieList));
    olderBoundary = maxBirthYear;
  }

  // 2. Female category
  if (config.female) {
    const eligible = standings.filter(p => {
      const g = String(p.gender || '').trim().toLowerCase();
      return g === 'f' || g === 'w' || g === 'female';
    });
    results.push(buildSpecialPrizeGroup('Best Female Player', 'female', eligible, places, tieList));
  }

  // 3. Rating Range categories
  if (config.ratingRanges) {
    config.ratingRanges.filter(r => r.enabled).forEach(range => {
      const fromText = String(range.from ?? '').trim();
      const toText = String(range.to ?? '').trim();
      const parsedFrom = Number(fromText);
      const parsedTo = Number(toText);
      const minR = fromText === '' || !Number.isFinite(parsedFrom) ? 0 : parsedFrom;
      const maxR = toText === '' || !Number.isFinite(parsedTo) ? 9999 : parsedTo;
      const eligible = standings.filter(p => Number(p.rating || 0) >= minR && Number(p.rating || 0) <= maxR);
      results.push(buildSpecialPrizeGroup(range.name || `Rating ${minR}-${maxR}`, 'rating', eligible, places, tieList));
    });
  }

  return results;
}

/**
 * Creates a normalized immutable tournament snapshot DTO for tie-break processing.
 * Both the production engine and independent reference engine accept this standard DTO.
 */
export function createTournamentTieBreakSnapshot(tournament: Tournament): TournamentTieBreakSnapshot {
  const announcedRounds = parseInt(tournament.settings?.rounds || '7', 10) || 7;
  const drawPoints = tournament.regulations?.pointsForDraw !== undefined
    ? Number(tournament.regulations.pointsForDraw)
    : 0.5;
  const rulesProfile = usesAugust2024TieBreakRules(tournament)
    ? 'FIDE 2024-08' : String(tournament.regulations?.tieBreakRuleSet || 'FIDE 2026');
  const isRoundRobin = tournament.settings?.tournamentFormat === 'Individual Round Robin';
  const configuredTieBreaks = [...(tournament.regulations?.tieBreaks || [])];
  const tieBreakOptions = { ...(tournament.regulations?.tieBreakOptions || {}) };

  const players = tournament.players || [];
  const byKey = new Map<string, SnapshotPlayer>();
  const snapshotPlayers: SnapshotPlayer[] = players.map(p => {
    const sp: SnapshotPlayer = {
      id: p.pairingNumber || p.id,
      pairingNumber: p.pairingNumber || p.id,
      key: p.localKey,
      name: p.name,
      rating: Number(p.rating) || 0,
      fed: p.fed || 'FID',
      birth: p.birth,
      gender: p.gender,
      title: p.title,
      joinedFromRound: p.joinedFromRound || 1,
      rounds: Array(announcedRounds).fill(null)
    };
    byKey.set(p.localKey, sp);
    return sp;
  });

  for (let r = 1; r <= announcedRounds; r++) {
    const boards = tournament.pairings?.liveBoards?.[String(r)];
    if (!Array.isArray(boards)) continue;

    for (const b of boards) {
      const pWhite = byKey.get(b.whiteKey);
      const pBlack = byKey.get(b.blackKey);
      const res = String(b.result || '').trim().toUpperCase();

      if (pWhite && pBlack) {
        let rw = ' ';
        let rb = ' ';
        let played = false;
        let kind: 'played' | 'forfeit' | 'unplayed' = 'played';

        if (res === '1 - 0' || res === '1-0' || res === '1:0') { rw = '1'; rb = '0'; played = true; kind = 'played'; }
        else if (res === '0 - 1' || res === '0-1' || res === '0:1') { rw = '0'; rb = '1'; played = true; kind = 'played'; }
        else if (/^(?:½\s*-\s*½|1\/2\s*-\s*1\/2|0\.5\s*-\s*0\.5|=)$/.test(res)) { rw = '='; rb = '='; played = true; kind = 'played'; }
        else if (res === '1F - 0F' || res === '1F-0F' || res === '+:-') { rw = '+'; rb = '-'; played = false; kind = 'forfeit'; }
        else if (res === '0F - 1F' || res === '0F-1F' || res === '-:+') { rw = '-'; rb = '+'; played = false; kind = 'forfeit'; }
        else if (res === '0F - 0F' || res === '0F-0F' || res === '-:-') { rw = '-'; rb = '-'; played = false; kind = 'forfeit'; }

        if (rw === ' ') continue;

        const pw = rw === '1' || rw === '+' ? 1 : (rw === '=' ? 0.5 : 0);
        const pb = rb === '1' || rb === '+' ? 1 : (rb === '=' ? 0.5 : 0);

        pWhite.rounds[r - 1] = {
          roundIndex: r - 1,
          opponentId: pBlack.id,
          color: 'w',
          played,
          kind,
          result: rw,
          points: pw
        };
        pBlack.rounds[r - 1] = {
          roundIndex: r - 1,
          opponentId: pWhite.id,
          color: 'b',
          played,
          kind,
          result: rb,
          points: pb
        };
      } else {
        const single = pWhite || pBlack;
        if (!single) continue;

        const bye = decodeBye(b, res, tournament);
        if (!bye) continue;
        single.rounds[r - 1] = {
          roundIndex: r - 1,
          opponentId: 0,
          color: '-',
          played: false,
          kind: bye.kind,
          result: bye.code,
          points: bye.points
        };
      }
    }
  }

  return {
    tournamentName: tournament.name || tournament.settings?.organizer || 'Tournament',
    totalRounds: announcedRounds,
    drawPoints,
    rulesProfile,
    isRoundRobin,
    configuredTieBreaks,
    tieBreakOptions,
    players: snapshotPlayers
  };
}

/**
 * Production TieBreakEngine providing authoritative FIDE 2026 calculations.
 */
export const TieBreakEngine = {
  createSnapshot: createTournamentTieBreakSnapshot,
  pointsFromRound: fidePointsFromRound,
  classifyUnplayedRound: getUnplayedRoundCategory2026,
  getAdjustedScoreForOpponents,
  calculateAdjustedScores: calculateAdjustedScores2026,
  getDummyOpponentScore,
  makeOwnTieBreakElements: makeOwnTieBreakElements2026,
  chooseBuchholzLowCutIndex: chooseBuchholzLowCutIndex2026,
  chooseSBLowCutIndex: chooseSBLowCutIndex2026,
  applyFideCutModifier,
  buchholzVariant: buchholzVariant2026,
  sonnebornVariant: sonnebornVariant2026,
  calculateAllTieBreaks,
  resolveDirectEncounter,
  getStandingTieBreakValue,
  sortStandingsWithTieBreaks,
  calculateTournamentStandings
};
