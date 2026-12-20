import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatDecimalNumber,
  formatScore,
  formatStandingRank,
  formatTieBreakValue,
  normalizeHalfPointScore,
  parseNumericScore,
} from '../src/engine/scoreFormat';
import {
  calculateSpecialPrizes,
  calculateTournamentStandings,
  sortStandingsWithTieBreaks,
} from '../src/engine/tiebreaks';
import {
  generateCrossTableCsv,
  generateHtmlReport,
  generateStandingsCsv,
} from '../src/engine/exportFormats';
import {
  __resetSafePrintLocksForTests,
  isSafariWebKit,
  safeDownloadBlob,
  triggerSafePrint,
} from '../src/utils/safePrint';
import type { BoardPairing, Player, PlayerRoundState, Tournament } from '../src/types';

function makePlayer(
  id: number,
  name: string,
  overrides: Partial<Player> = {}
): Player {
  return {
    id,
    pairingNumber: id,
    localKey: `karlovo-${id}`,
    name,
    rating: 1400,
    fed: 'BUL',
    fideId: String(2900000 + id),
    birth: '2018',
    gender: 'm',
    title: '',
    attendance: 'present',
    joinedFromRound: 1,
    ...overrides,
  };
}

function makeTournament(
  players: Player[],
  liveBoards: Record<string, BoardPairing[]>,
  tieBreaks: string[] = [
    'Buchholz Cut-1 (BH-C1) [84]',
    'Buchholz Tie-Break (2023) [84]',
    'Sonneborn-Berger Tie-Break (2023) [85]',
    'Direct Encounter (DE) [81]',
    'Greater number of victories (WIN) [68]',
  ],
  rounds = '7'
): Tournament {
  return {
    name: 'Christmas Chess Stars Karlovo 2026',
    settings: {
      organizer: 'Karlovo Chess Club',
      chiefArbiter: 'IA Test',
      arbiter: '',
      director: '',
      tnr: '',
      venue: 'Karlovo',
      city: 'Karlovo',
      country: 'BUL',
      timeControl: '15+10',
      timeControlPreset: '15+10',
      customTimeControl: '',
      startDate: '2026-12-19T10:00',
      endDate: '2026-12-20T18:00',
      generalRegistrationDeadline: '',
      rounds,
      lastSwissRounds: rounds,
      roundRobinCycles: '1',
      tournamentFormat: 'Individual Swiss',
      pairingSystem: 'FIDE Dutch System',
      fideRated: 'No',
      tournamentRatingType: 'Rapid',
      initialRankSorting: 'automatic',
      initialRatingSource: 'fide',
      pairingScoreSystem: 'game-1-0.5-0',
      tournamentType: 'test',
      liveLink: '',
      website: '',
      email: '',
      phone: '',
      fideEventId: '',
      generalNotes: '',
    },
    telegram: { channel: '', language: 'bg', signature: '' },
    chessResults: {
      sourceId: 0, creatorId: 0, clientId: '', key: '', mode: '', federation: 'BUL',
      createdAt: '', lastUpload: '', uploadStatus: '', lastError: '', publishCount: 0,
      lastConnectionTest: '', sidVerified: false, freshTnrRequired: false,
      pinBoardEnabled: false, pinBoardText: '', activityLog: [],
    },
    pairings: {
      server: '',
      round: rounds,
      results: '',
      showScheduleOnPrint: false,
      liveBoards,
      finalStandingsPromptedRound: 0,
      engine: {
        mode: 'auto', excluded: [], lastGeneratedRound: Number(rounds), lastEngineMessage: '',
        excludeRemaining: {}, excludeRounds: {}, manualByes: {}, fixedBoards: {},
        roundActivationConfirmed: {}, playerStatusCollapsed: false, needsResort: false,
        registrationsDirty: false, syncedAbsent: {}, registrationSyncedAt: '',
        registrationSyncedForRound: 0, registrationSyncedSignature: '',
        firstRoundRegistrationLocked: true, firstRoundRegistrationSyncedSignature: '',
        firstRoundRegistrationNeedsResort: false, firstRoundRegistrationSyncedAt: '',
      },
    },
    schedule: {
      registrationOpens: '', registrationCloses: '', technicalMeeting: '',
      openingCeremony: '', closingCeremony: '', awardCeremony: '', notes: '', rows: [],
    },
    regulations: {
      eligibility: 'Open', format: 'Individual Swiss', rounds, timeControl: '15+10',
      pairingSystem: 'FIDE Dutch System', rating: 'Unrated', defaultTime: '', drawRules: '',
      pabPoints: '1', tieBreaks, tieBreakOptions: {}, entryFee: '', registrationDeadline: '',
      maximumPlayers: '120', fideInfo: '', totalPrizeFund: '', mainPrizes: '',
      specialPrizes: '', categoryPrizes: '', additional: '',
    },
    players,
  };
}

test('Half-point score parsing and formatting never concatenate "12" or emit Unicode ½', () => {
  const halfPoints = [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5];
  for (const expected of halfPoints) {
    const whole = Math.trunc(expected);
    const glyphInput = whole === 0 ? '½' : `${whole}½`;
    const spacedGlyph = whole === 0 ? ' ½ ' : `${whole} ½`;
    const slashInput = whole === 0 ? '1/2' : `${whole} 1/2`;
    const commaInput = String(expected).replace('.', ',');

    for (const input of [expected, String(expected), glyphInput, spacedGlyph, slashInput, commaInput]) {
      assert.equal(parseNumericScore(input), expected, `parseNumericScore(${JSON.stringify(input)})`);
      assert.equal(normalizeHalfPointScore(input), expected, `normalizeHalfPointScore(${JSON.stringify(input)})`);
      const formatted = formatScore(input);
      assert.equal(formatted, expected.toFixed(1));
      assert.doesNotMatch(formatted, /½|12|,/, `Invalid formatted score for ${JSON.stringify(input)}: ${formatted}`);
    }
  }

  assert.equal(formatScore(0), '0.0');
  assert.equal(formatScore(6), '6.0');
  assert.equal(formatScore(-0), '0.0');
  assert.equal(formatScore('bad-input', '0.0'), '0.0');
  assert.equal(formatScore(3.5000001), '3.5');
});

test('Decimal separators are standardized to ASCII dot across all tie-break columns', () => {
  assert.equal(formatDecimalNumber('30,0', 1), '30.0');
  assert.equal(formatDecimalNumber('19,5', 2), '19.50');
  assert.equal(formatDecimalNumber(19.5, 2), '19.50');
  assert.equal(formatDecimalNumber(''), '');

  assert.equal(formatTieBreakValue(30, 'BH/C1'), '30.0');
  assert.equal(formatTieBreakValue(30, 'Buchholz Cut-1 (BH-C1) [84]'), '30.0');
  assert.equal(formatTieBreakValue(28.5, 'BH'), '28.5');
  assert.equal(formatTieBreakValue(19.5, 'SB'), '19.50');
  assert.equal(formatTieBreakValue(19.5, 'Sonneborn-Berger Tie-Break (2023) [85]'), '19.50');
  assert.equal(formatTieBreakValue(19.25, 'AOB'), '19.25');
  assert.equal(formatTieBreakValue(2, 'DE'), '2');
  assert.equal(formatTieBreakValue(4, 'WIN:GP'), '4');
  assert.equal(formatTieBreakValue(1523.5, 'ARO'), '1524');

  const players = [
    makePlayer(1, 'Alpha, Player'),
    makePlayer(2, 'Beta, Player'),
  ];
  const tournament = makeTournament(
    players,
    {
      '1': [{ board: 1, whiteKey: 'karlovo-1', blackKey: 'karlovo-2', result: '½ - ½' }],
    },
    ['BH/C1', 'BH', 'SB', 'DE', 'WIN:GP'],
    '1'
  );
  const csv = generateStandingsCsv(tournament);
  const html = generateHtmlReport(tournament);
  const cross = generateCrossTableCsv(tournament);

  assert.match(csv, /,0\.5,0\.0,0\.5,0\.25,0,0,1=/);
  assert.doesNotMatch(csv, /½|512|012/);
  assert.match(html, />0\.5</);
  assert.match(html, />0\.25</);
  assert.match(html, />1=</);
  assert.doesNotMatch(html, /½|30,0|19,5/);
  assert.match(cross, /^1=,/m);
  assert.match(cross, /,0\.5,0\.0,0\.25$/m);
});

test('General standings ranks avoid bare duplicates and follow deterministic tie-break order', () => {
  const tieChain = ['BH/C1', 'BH', 'SB', 'DE', 'WIN:GP'];
  const base = (id: number, name: string, overrides: Partial<PlayerRoundState>): PlayerRoundState => ({
    id, key: `p-${id}`, name, rating: 1200, fed: 'BUL', fideId: '', birth: '2018', gender: 'f',
    joinedFromRound: 1, score: 3.5, wins: 3, gameWins: 3, blackWins: 0, opponents: [], colors: [],
    byeCount: 0, fullPointUnplayed: 0, rounds: [], buchholzCut1: 20, buchholz: 22, sonneborn: 10,
    directEncounter: 0, ...overrides,
  });

  const rows: PlayerRoundState[] = [
    base(46, 'Uzunova, Neliya', { score: 2.5, buchholzCut1: 18, buchholz: 19, sonneborn: 8.5, wins: 2 }),
    base(45, 'Dobreva, Mira', { score: 2.5, buchholzCut1: 18, buchholz: 19, sonneborn: 8.5, wins: 2 }),
    base(10, 'By Win', { score: 3.5, buchholzCut1: 20, buchholz: 22, sonneborn: 10, wins: 3 }),
    base(11, 'By Win Lower', { score: 3.5, buchholzCut1: 20, buchholz: 22, sonneborn: 10, wins: 2 }),
    base(12, 'By SB', { score: 3.5, buchholzCut1: 20, buchholz: 22, sonneborn: 11, wins: 1 }),
    base(13, 'By BH', { score: 3.5, buchholzCut1: 20, buchholz: 24, sonneborn: 5, wins: 1 }),
    base(14, 'By BHC1', { score: 3.5, buchholzCut1: 25, buchholz: 25, sonneborn: 5, wins: 1 }),
  ];

  const sorted = sortStandingsWithTieBreaks(rows, tieChain);
  assert.deepEqual(
    sorted.map(p => [p.name, formatStandingRank(p.standingRank || 0, Boolean(p.isTiedRank))]),
    [
      ['By BHC1', '1'],
      ['By BH', '2'],
      ['By SB', '3'],
      ['By Win', '4'],
      ['By Win Lower', '5'],
      ['Dobreva, Mira', '6='],
      ['Uzunova, Neliya', '6='],
    ]
  );

  // Verify no two distinct players ever share a bare numeric rank without `=`
  const seenBare = new Set<string>();
  for (const p of sorted) {
    const label = formatStandingRank(p.standingRank || 0, Boolean(p.isTiedRank));
    if (!label.endsWith('=')) {
      assert.equal(seenBare.has(label), false, `Duplicate bare rank ${label} for ${p.name}`);
      seenBare.add(label);
    }
  }
});

test('Special prizes U8 cutoff tie lists ALL 7 tied candidates on 3.0 pts with accurate banner', () => {
  const mkRow = (id: number, name: string, score: number, bhc1: number, birth = '2018'): PlayerRoundState => ({
    id, key: `u8-${id}`, name, rating: 1000 + id * 10, fed: 'BUL', fideId: '', birth, gender: 'm',
    joinedFromRound: 1, score, wins: Math.trunc(score), gameWins: Math.trunc(score), blackWins: 0,
    opponents: [], colors: [], byeCount: 0, fullPointUnplayed: 0, rounds: [],
    buchholzCut1: bhc1, buchholz: bhc1, sonneborn: bhc1 / 2,
  });

  // 4 players clearly above cutoff + 7 players completely tied on 3.0 for remaining 2 spots (places 5 & 6)
  const tiedRows = [
    mkRow(1, 'Leader 1', 6.5, 30),
    mkRow(2, 'Leader 2', 5.5, 28),
    mkRow(3, 'Leader 3', 4.5, 25),
    mkRow(4, 'Leader 4', 3.5, 22),
    ...Array.from({ length: 7 }, (_, i) => mkRow(10 + i, `Tied U8 ${i + 1}`, 3.0, 19.5)),
  ];
  const tieList = ['BH/C1', 'BH', 'SB'];
  const rankedTied = sortStandingsWithTieBreaks(tiedRows, tieList);
  const [u8Tied] = calculateSpecialPrizes(
    rankedTied,
    { ages: ['U8'], female: false, places: 6, ratingRanges: [] },
    2026,
    tieList
  );

  assert.equal(u8Tied.cutoffTie, true);
  assert.equal(u8Tied.cutoffScore, '3.0');
  assert.equal(u8Tied.tiedCutoffCount, 7);
  assert.equal(u8Tied.remainingSpots, 2);
  // MUST list all 11 candidates (4 leaders + all 7 tied), NEVER silently truncate to 6!
  assert.equal(u8Tied.players.length, 11);
  assert.match(u8Tied.note || '', /3\.0 pts/);
  assert.match(u8Tied.note || '', /7 candidates tied for 2 remaining places/);
  assert.match(u8Tied.note || '', /All 11 candidates are listed below/);
  assert.deepEqual(
    u8Tied.players.map(p => formatStandingRank(p.specialPrizePlace || 0, Boolean(p.specialPrizeTied))),
    ['1', '2', '3', '4', '5=', '5=', '5=', '5=', '5=', '5=', '5=']
  );

  // When tie-breaks cleanly separate the 7 players on 3.0, no false cutoff warning appears
  const resolvedRows = [
    mkRow(1, 'Leader 1', 6.5, 30),
    mkRow(2, 'Leader 2', 5.5, 28),
    mkRow(3, 'Leader 3', 4.5, 25),
    mkRow(4, 'Leader 4', 3.5, 22),
    ...Array.from({ length: 7 }, (_, i) => mkRow(10 + i, `Resolved U8 ${i + 1}`, 3.0, 20 - i)),
  ];
  const rankedResolved = sortStandingsWithTieBreaks(resolvedRows, tieList);
  const [u8Resolved] = calculateSpecialPrizes(
    rankedResolved,
    { ages: ['U8'], female: false, places: 6, ratingRanges: [] },
    2026,
    tieList
  );

  assert.equal(u8Resolved.cutoffTie, false);
  assert.equal(u8Resolved.note, '');
  assert.equal(u8Resolved.players.length, 6);
  assert.deepEqual(
    u8Resolved.players.map(p => [p.name, formatStandingRank(p.specialPrizePlace || 0, Boolean(p.specialPrizeTied))]),
    [
      ['Leader 1', '1'],
      ['Leader 2', '2'],
      ['Leader 3', '3'],
      ['Leader 4', '4'],
      ['Resolved U8 1', '5'],
      ['Resolved U8 2', '6'],
    ]
  );

  // Birth-date formats (DD.MM.YYYY and YYYY/00/00) align strictly with tournament year
  const birthRows = [
    mkRow(1, 'Born 2018-DMY', 4.5, 20, '15.03.2018'),
    mkRow(2, 'Born 2019-Partial', 3.5, 18, '2019/00/00'),
    mkRow(3, 'Too Old 2017', 5.5, 25, '2017-12-31'),
  ];
  const rankedBirth = sortStandingsWithTieBreaks(birthRows, tieList);
  const [u8Birth] = calculateSpecialPrizes(
    rankedBirth,
    { ages: ['U8'], female: false, places: 6, ratingRanges: [] },
    2026,
    tieList
  );
  assert.deepEqual(u8Birth.players.map(p => p.name), ['Born 2018-DMY', 'Born 2019-Partial']);
});

test('General standings half-point totals for full 7-round tournament remain exact (1.5..6.5)', () => {
  const players = [
    makePlayer(1, 'P65', { rating: 1800 }),
    makePlayer(2, 'P55', { rating: 1700 }),
    makePlayer(3, 'P45', { rating: 1600 }),
    makePlayer(4, 'P35', { rating: 1500 }),
    makePlayer(5, 'P25', { rating: 1400 }),
    makePlayer(6, 'P15', { rating: 1300 }),
  ];
  // Construct 7 rounds where players finish with 6.5, 5.5, 4.5, 3.5, 2.5, 1.5
  const liveBoards: Record<string, BoardPairing[]> = {
    '1': [
      { board: 1, whiteKey: 'karlovo-1', blackKey: 'karlovo-2', result: '½ - ½' },
      { board: 2, whiteKey: 'karlovo-3', blackKey: 'karlovo-4', result: '½ - ½' },
      { board: 3, whiteKey: 'karlovo-5', blackKey: 'karlovo-6', result: '½ - ½' },
    ],
    '2': [
      { board: 1, whiteKey: 'karlovo-1', blackKey: 'karlovo-3', result: '1 - 0' },
      { board: 2, whiteKey: 'karlovo-2', blackKey: 'karlovo-5', result: '1 - 0' },
      { board: 3, whiteKey: 'karlovo-4', blackKey: 'karlovo-6', result: '1 - 0' },
    ],
    '3': [
      { board: 1, whiteKey: 'karlovo-1', blackKey: 'karlovo-4', result: '1 - 0' },
      { board: 2, whiteKey: 'karlovo-2', blackKey: 'karlovo-6', result: '1 - 0' },
      { board: 3, whiteKey: 'karlovo-3', blackKey: 'karlovo-5', result: '1 - 0' },
    ],
    '4': [
      { board: 1, whiteKey: 'karlovo-1', blackKey: 'karlovo-5', result: '1 - 0' },
      { board: 2, whiteKey: 'karlovo-2', blackKey: 'karlovo-4', result: '1 - 0' },
      { board: 3, whiteKey: 'karlovo-3', blackKey: 'karlovo-6', result: '1 - 0' },
    ],
    '5': [
      { board: 1, whiteKey: 'karlovo-1', blackKey: 'karlovo-6', result: '1 - 0' },
      { board: 2, whiteKey: 'karlovo-2', blackKey: 'karlovo-3', result: '1 - 0' },
      { board: 3, whiteKey: 'karlovo-4', blackKey: 'karlovo-5', result: '1 - 0' },
    ],
    '6': [
      { board: 1, whiteKey: 'karlovo-1', blackKey: 'karlovo-2', result: '1 - 0' },
      { board: 2, whiteKey: 'karlovo-3', blackKey: 'karlovo-4', result: '1 - 0' },
      { board: 3, whiteKey: 'karlovo-5', blackKey: 'karlovo-6', result: '1 - 0' },
    ],
    '7': [
      { board: 1, whiteKey: 'karlovo-1', blackKey: 'karlovo-3', result: '1 - 0' },
      { board: 2, whiteKey: 'karlovo-2', blackKey: 'karlovo-5', result: '1 - 0' },
      { board: 3, whiteKey: 'karlovo-4', blackKey: 'karlovo-6', result: '0 - 1' },
    ],
  };

  const tournament = makeTournament(players, liveBoards);
  const standings = calculateTournamentStandings(tournament);
  assert.deepEqual(
    standings.players.map(p => [p.name, formatScore(p.score)]),
    [
      ['P65', '6.5'],
      ['P55', '5.5'],
      ['P45', '3.5'],
      ['P35', '2.5'],
      ['P25', '1.5'],
      ['P15', '1.5'],
    ]
  );

  const csv = generateStandingsCsv(tournament);
  assert.doesNotMatch(csv, /612|512|412|312|212|112|½/);
});

test('Safari/WebKit detection, synchronous print guard, telemetry, and delayed Blob revoke', async () => {
  assert.equal(isSafariWebKit('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'), true);
  assert.equal(isSafariWebKit('Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'), true);
  assert.equal(isSafariWebKit('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'), false);
  assert.equal(isSafariWebKit('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1'), false);

  const origWindow = (globalThis as any).window;
  const origDocument = (globalThis as any).document;
  const origCreateUrl = URL.createObjectURL;
  const origRevokeUrl = URL.revokeObjectURL;

  try {
    __resetSafePrintLocksForTests();
    let printCalls = 0;
    let afterPrintCount = 0;
    const listeners = new Map<string, Array<() => void>>();
    const mockWindow: any = {
      print: () => { printCalls++; },
      addEventListener: (ev: string, fn: () => void) => {
        const arr = listeners.get(ev) || [];
        arr.push(fn);
        listeners.set(ev, arr);
      },
      removeEventListener: (ev: string, fn: () => void) => {
        listeners.set(ev, (listeners.get(ev) || []).filter(f => f !== fn));
      },
      dispatchEvent: () => true,
      __cpExportTelemetry: [],
    };
    const mockDoc: any = {
      body: { offsetHeight: 100, appendChild: () => {} },
      createElement: () => ({ href: '', download: '', style: {}, click: () => {}, remove: () => {} }),
    };
    (globalThis as any).window = mockWindow;
    (globalThis as any).document = mockDoc;

    // Must call window.print() synchronously and block re-entrant double-clicks
    const first = triggerSafePrint({
      label: 'standings',
      afterPrint: () => { afterPrintCount++; },
      unlockDelayMs: 5000,
    });
    assert.equal(first, true);
    assert.equal(printCalls, 1, 'window.print() must fire synchronously before any async tick');

    const second = triggerSafePrint({ label: 'standings' });
    assert.equal(second, false, 'Re-entrant double-click must be blocked');
    assert.equal(printCalls, 1);
    assert.ok(mockWindow.__cpExportTelemetry.some((e: any) => e.status === 'blocked-reentrant'));

    // Trigger afterprint cleanup to release lock
    for (const fn of [...(listeners.get('afterprint') || [])]) fn();
    assert.equal(afterPrintCount, 1);

    // Error path must clean up and surface error callback + telemetry
    let capturedError = '';
    mockWindow.print = () => { throw new Error('WebKit print unavailable'); };
    const failed = triggerSafePrint({
      label: 'standings-err',
      onError: msg => { capturedError = msg; },
    });
    assert.equal(failed, false);
    assert.match(capturedError, /WebKit print unavailable/);
    assert.ok(mockWindow.__cpExportTelemetry.some((e: any) => e.status === 'error' && e.label === 'standings-err'));

    // safeDownloadBlob must NOT revoke object URL synchronously
    let revokedCount = 0;
    URL.createObjectURL = () => 'blob:mock-url';
    URL.revokeObjectURL = () => { revokedCount++; };
    __resetSafePrintLocksForTests();
    const dlOk = safeDownloadBlob(new Blob(['hello'], { type: 'text/plain' }), 'standings.txt', { revokeDelayMs: 50 });
    assert.equal(dlOk, true);
    assert.equal(revokedCount, 0, 'Object URL must not be revoked synchronously');

    await new Promise(resolve => setTimeout(resolve, 90));
    assert.equal(revokedCount, 1, 'Object URL must be revoked after delay');

    // Oversized Blob must be rejected safely
    let sizeError = '';
    __resetSafePrintLocksForTests();
    const rejected = safeDownloadBlob(new Blob(['1234567890']), 'huge.pdf', {
      maxBytes: 4,
      onError: msg => { sizeError = msg; },
    });
    assert.equal(rejected, false);
    assert.match(sizeError, /exceeds the safe browser download limit/);
  } finally {
    __resetSafePrintLocksForTests();
    (globalThis as any).window = origWindow;
    (globalThis as any).document = origDocument;
    URL.createObjectURL = origCreateUrl;
    URL.revokeObjectURL = origRevokeUrl;
  }
});
