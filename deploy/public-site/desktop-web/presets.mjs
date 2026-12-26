import { prizeRules, prizeGroups } from './prizes.mjs';
import { optionalColumns } from './reports.mjs';
import { fields } from './spreadsheet.mjs';

// Explicit nested allowlist. Never serialize an event and try to strip its history.
const settings =
  'organizer chiefArbiter arbiter director venue city country timeControl timeControlPreset customTimeControl rounds lastSwissRounds roundRobinCycles tournamentFormat pairingSystem accelerationMethod fideRated tournamentRatingType initialRankSorting initialRatingSource pairingScoreSystem ratingListSequenceMode defaultClub defaultFederation';
const regulations =
  'eligibility format rounds timeControl pairingSystem rating defaultTime drawRules pabPoints tieBreak1 tieBreak2 tieBreak3 tieBreak4 tieBreak5 tieBreak6 entryFee maximumPlayers totalPrizeFund mainPrizes specialPrizes categoryPrizes';
const columns = 'formatVersion sno title name rating federation fideId gender birth';
const modifiers =
  'countForfeits validFrom2026 koyaLimitPercent sgpWhiteWin sgpBlackWin sgpWhiteDraw sgpBlackDraw sgpLoss unratedRating aroDiscardBest aroDiscardWorst';
const check = (condition, message = 'Invalid preset data') => {
  if (!condition) throw Error(message);
};
const safe = (s) => typeof s === 'string' && s.length <= 10000 && !/[<>\x00]/.test(s);
function pick(source = {}, keys) {
  check(source && source.constructor === Object);
  return Object.fromEntries(
    keys
      .split(' ')
      .filter((k) => Object.hasOwn(source, k))
      .map((k) => {
        const v = source[k];
        check(safe(v) || typeof v === 'boolean' || Number.isFinite(v), 'Invalid setting ' + k);
        return [k, v];
      }),
  );
}
function strings(items) {
  check(Array.isArray(items) && items.length <= 128 && items.every(safe));
  return [...items];
}
export function configuration(t) {
  const s = pick(t.settings, settings),
    r = pick(t.regulations, regulations);
  s.reportColumns = strings(t.settings.reportColumns || optionalColumns);
  check(
    s.reportColumns.every((k) => optionalColumns.includes(k)),
    'Unsupported report column',
  );
  s.ratingListSequence = strings(t.settings.ratingListSequence || []);
  s.startingListExportOptions = pick(t.settings.startingListExportOptions, columns);
  r.tieBreaks = strings(t.regulations.tieBreaks || []);
  r.tieBreakOptions = Object.fromEntries(
    Object.entries(t.regulations.tieBreakOptions || {}).map(([k, v]) => {
      check(safe(k) && !(k in Object.prototype));
      return [k, pick(v, modifiers)];
    }),
  );
  const prize = t.specialPrizeConfig || {
    ages: [],
    female: false,
    places: 3,
    ratingRanges: Array.from({ length: 4 }, (_, i) => ({
      enabled: false,
      name: 'Rating ' + (i + 1),
      from: '',
      to: '',
    })),
  };
  check(Array.isArray(prize.ratingRanges) && prize.ratingRanges.length <= 20);
  return {
    settings: s,
    regulations: r,
    tieBreakRatingPolicy: pick(t.tieBreakRatingPolicy || { mode: 'FIDE_FIRST' }, 'mode'),
    specialPrizeConfig: {
      ...pick(prize, 'female places youthCutoff'),
      ...prizeRules(prize),
      ages: strings(prize.ages),
      ratingRanges: prize.ratingRanges.map((v) => pick(v, 'enabled name from to')),
    },
    pairings: {
      exportOptions: pick(
        t.pairings?.exportOptions,
        columns + ' board points resultMode showHeaderDetails fontFamily bold',
      ),
    },
    telegram: pick(t.telegram, 'language'),
    chessResults: pick(t.chessResults, 'federation'),
  };
}
export function validate(config) {
  const { settings: s, regulations: r } = config;
  check(
    ['FIDE_FIRST', 'ROUND_EFFECTIVE', 'USER_SELECTED'].includes(config.tieBreakRatingPolicy.mode),
    'Invalid tie-break rating policy',
  );
  check(
    s.ratingListSequence.every((k) =>
      ['fide-standard', 'fide-rapid', 'fide-blitz', 'effective-blitz', 'effective-rapid'].includes(k),
    ),
    'Unsupported list sequence',
  );
  check(
    !s.ratingListSequenceMode || ['default', 'custom'].includes(s.ratingListSequenceMode),
    'Unknown list mode',
  );
  check(!s.country || /^[A-Z]{3}$/.test(s.country), 'Invalid country');
  check(!r.format || r.format === s.tournamentFormat, 'Regulations conflict with system');
  check(!r.pairingSystem || r.pairingSystem === s.pairingSystem, 'Regulations conflict with pairing method');
  check(
    !r.rating ||
      ['Unrated', 'National Rated', 'FIDE Standard Rated', 'FIDE Rapid Rated', 'FIDE Blitz Rated'].includes(
        r.rating,
      ),
    'Invalid rating calculation',
  );
  check(r.tieBreaks.length <= 6, 'At most six tie-breaks are supported');
  for (const options of Object.values(r.tieBreakOptions)) {
    for (const [k, v] of Object.entries(options)) {
      if (['validFrom2026', 'countForfeits'].includes(k)) check(typeof v === 'boolean');
      else {
        const [min, max] = k.startsWith('aro')
          ? [0, 15]
          : k === 'koyaLimitPercent'
            ? [0, 100]
            : k === 'unratedRating'
              ? [0, 4000]
              : [-9999, 9999];
        check(Number.isFinite(v) && v >= min && v <= max, 'Invalid modifier ' + k);
      }
    }
  }
  const prize = config.specialPrizeConfig;
  check(prize.youthCutoff === undefined || ['firstDay', 'calendar'].includes(prize.youthCutoff), 'Invalid youth cutoff');
  check(
    prize.ages.every((age) => /^(U(?:8|10|12|14|16|18|20)|50\+|65\+)$/.test(age)),
    'Unknown age group',
  );
  check(
    typeof prize.female === 'boolean' && prize.ratingRanges.every((r) => typeof r.enabled === 'boolean'),
    'Invalid category selection',
  );
  prizeGroups(prize, []);
  check(Number.isInteger(prize.places) && prize.places >= 1 && prize.places <= 20, 'Check prize count');
  const rr = s.tournamentFormat === 'Individual Round Robin';
  check(rr || s.tournamentFormat === 'Individual Swiss', 'Unknown system');
  check(
    s.pairingSystem === (rr ? 'Round Robin - Berger Tables' : 'FIDE Dutch System'),
    'System and pairing method disagree',
  );
  check(
    !s.accelerationMethod || s.accelerationMethod === 'NONE' || (!rr && s.accelerationMethod === 'BAKU'),
    'Invalid acceleration',
  );
  check(/^[1-4]$/.test(s.roundRobinCycles) && (rr || /^[1-9]\d?$/.test(s.rounds)), 'Check rounds and cycles');
  check(
    ['Standard', 'Rapid', 'Blitz', 'Unrated'].includes(s.tournamentRatingType) &&
      ['Yes', 'No'].includes(s.fideRated),
    'Check rating type',
  );
  check(
    ['fide', 'national', 'fide-national', 'national-fide', 'hbfn', 'other'].includes(s.initialRatingSource),
    'Unknown rating method',
  );
  check(
    s.pairingScoreSystem === 'game-1-0.5-0' && [0, 0.5, 1].includes(Number(r.pabPoints)),
    'Unsupported scoring',
  );
  check(!s.defaultFederation || /^[A-Z]{3}$/.test(s.defaultFederation), 'Use a three-letter federation code');
  check(new Set(r.tieBreaks).size === r.tieBreaks.length, 'Duplicate tie-break');
  check(s.timeControl && typeof s.timeControl === 'string', 'Set a time control before saving');
  check(
    !s.timeControlPreset || s.timeControlPreset === 'Custom' || s.timeControlPreset === s.timeControl,
    'Time control and selection disagree',
  );
  check(
    s.timeControlPreset !== 'Custom' || s.customTimeControl === s.timeControl,
    'Check custom time control',
  );
  check(!r.timeControl || r.timeControl === s.timeControl, 'Regulations conflict with time control');
  check(
    !r.rounds || rr || Number(r.rounds) === Number(s.rounds),
    'Regulations conflict with number of rounds',
  );
  check(new Set(s.ratingListSequence).size === s.ratingListSequence.length, 'Duplicate rating list');
  check(s.ratingListSequenceMode !== 'custom' || s.ratingListSequence.length, 'Empty custom list order');
  const m = s.timeControl.match(
    /^\s*(\d+(?:\.\d+)?)\s*(?:m|min|minutes?)?\s*(?:\+\s*(\d+(?:\.\d+)?)\s*(?:s|sec|seconds?)?)?\s*$/i,
  );
  if (m) {
    const minutes = +m[1] + Number(m[2] || 0);
    check(
      minutes > 0 &&
        (s.tournamentRatingType === 'Unrated' ||
          s.tournamentRatingType === (minutes <= 10 ? 'Blitz' : minutes < 60 ? 'Rapid' : 'Standard')),
      'Check time control and rating type',
    );
    if (s.fideRated === 'Yes') check(minutes > 3, 'Rated blitz must exceed three minutes at 60 moves');
  }
  if (s.fideRated === 'Yes') {
    check(
      s.tournamentRatingType !== 'Unrated' &&
        (!r.rating || r.rating === 'FIDE ' + s.tournamentRatingType + ' Rated'),
      'Conflicting FIDE rating settings',
    );
  } else check(!/^FIDE/.test(r.rating), 'Unrated event has FIDE calculation enabled');
  return config;
}
export function decode(raw, kind) {
  check(raw && [1, 2].includes(raw.version) && raw.kind === kind, 'Unsupported preset version or type');
  const value = raw.version === 1 ? raw.data : raw.value;
  check(
    safe(raw.name) && raw.name.trim() && raw.name.length <= 100,
    'Enter a preset name (up to 100 characters)',
  );
  let clean;
  if (kind === 'mapping') {
    const labels = strings(value.labels),
      mapping = strings(value.mapping);
    check(
      labels.length === mapping.length &&
        mapping.every((k) => !k || Object.hasOwn(fields, k) || /^extra:[^<>]{1,60}$/.test(k)),
      'Invalid mapping',
    );
    const used = mapping.filter(Boolean);
    check(
      new Set(used).size === used.length &&
        used.some((k) => ['name', 'firstName', 'surname', 'fideId'].includes(k)),
      'Choose distinct columns and include a name or FIDE ID.',
    );
    clean = { labels, mapping };
  } else {
    check(kind === 'tournament');
    clean = validate(configuration(value));
  }
  return { version: 2, kind, name: raw.name.trim(), value: clean };
}
export function library(storage, kind) {
  const key = 'arbiter.presets.' + kind;
  let seen;
  const list = (forWrite = false) => {
    const raw = storage.getItem(key);
    check(
      !forWrite || seen === undefined || seen === raw,
      'Preset library changed in another window. Reopen to review.',
    );
    const db = JSON.parse(raw ?? '{"items":[]}');
    check(!db.version || [1, 2].includes(db.version), 'Unsupported library version');
    const items = db.items.map((p) => decode(p, kind));
    check(new Set(items.map((p) => p.name)).size === items.length, 'Duplicate library names');
    seen = raw;
    return { version: 2, items, preferred: db.preferred || '' };
  };
  const save = (db) => {
    const encoded = JSON.stringify(db);
    check(storage.getItem(key) === seen, 'Preset library changed. Reopen to review.');
    storage.setItem(key, encoded);
    check(storage.getItem(key) === encoded, 'Preset could not be saved.');
    seen = encoded;
  };
  return {
    list,
    put(name, value, replace) {
      const db = list(true),
        item = decode({ version: 2, kind, name, value }, kind);
      check(!db.items.some((p) => p.name === item.name && p.name !== replace), 'Name already in use');
      if (replace) {
        const index = db.items.findIndex((p) => p.name === replace);
        check(index >= 0, 'Preset no longer exists');
        db.items[index] = item;
        if (db.preferred === replace) db.preferred = item.name;
      } else db.items.push(item);
      save(db);
      return item.name;
    },
    remove(name) {
      const db = list(true);
      db.items = db.items.filter((p) => p.name !== name);
      if (db.preferred === name) db.preferred = '';
      save(db);
    },
    prefer(name) {
      const db = list(true);
      db.preferred = name;
      save(db);
    },
  };
}
