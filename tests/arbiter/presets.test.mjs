import { test } from 'node:test';
import assert from 'node:assert/strict';
import { configuration, library, decode } from '../../deploy/public-site/desktop-web/presets.mjs';
const source = {
  settings: {
    tournamentFormat: 'Individual Swiss',
    pairingSystem: 'FIDE Dutch System',
    roundRobinCycles: '1',
    rounds: '7',
    initialRatingSource: 'fide',
    pairingScoreSystem: 'game-1-0.5-0',
    timeControl: '15+10',
    tournamentRatingType: 'Rapid',
    fideRated: 'Yes',
    startingListExportOptions: { name: true, players: ['private'] },
  },
  players: ['private'],
  chessResults: { key: 'private' },
  pairings: { liveBoards: { 1: ['private'] }, exportOptions: { bold: true } },
  regulations: {
    pabPoints: '1',
    tieBreaks: ['BH'],
    tieBreakOptions: { BH: { countForfeits: true, results: 'private' } },
  },
};
function storage() {
  const m = new Map();
  return { getItem: (k) => m.get(k), setItem: (k, v) => m.set(k, v) };
}
test('versioned configuration round trip, isolation and management', () => {
  const clean = configuration(source),
    s = storage(),
    db = library(s, 'tournament');
  assert.ok(!JSON.stringify(clean).includes('private'));
  db.put('One', source);
  db.prefer('One');
  db.put('Two', clean, 'One');
  assert.equal(library(s, 'tournament').list().preferred, 'Two');
  db.put('Copy', clean);
  db.remove('Two');
  assert.equal(db.list().preferred, '');
  const transfer = decode(JSON.parse(JSON.stringify(db.list().items[0])), 'tournament');
  const other = library(storage(), 'tournament');
  other.put(transfer.name, transfer.value);
  assert.deepEqual(other.list().items[0].value, clean);
  assert.deepEqual(
    decode({ version: 1, kind: 'tournament', name: 'Old', data: source }, 'tournament').value,
    clean,
  );
  assert.throws(() => decode({ ...transfer, version: 3 }, 'tournament'));
  assert.throws(() => decode(transfer, 'mapping'));
  assert.throws(() => db.put('Copy', clean));
  assert.throws(() => db.put('Wrong', { ...clean, settings: { ...clean.settings, timeControl: '3+2' } }));
  assert.throws(() => db.put('Injected', { ...clean, settings: { ...clean.settings, organizer: '<svg>' } }));
  assert.equal(db.list().items.length, 1);
});

test('mapping persistence, rename and guarded storage failures', () => {
  const s = storage();
  const db = library(s, 'mapping');
  const value = { labels: ['Name', 'Mail'], mapping: ['name', 'extra:Email'] };
  db.put('Registration', value);
  db.put('Online', value, 'Registration');
  assert.deepEqual(library(s, 'mapping').list().items[0].value, value);
  assert.equal(library(s, 'tournament').list().items.length, 0);
  assert.throws(() => db.put('Bad', { ...value, mapping: ['__proto__', 'name'] }));
  s.setItem = () => {
    throw Error('Quota exceeded');
  };
  assert.throws(() => db.remove('Online'));
  assert.equal(db.list().items.length, 1);
});
test('rated controls, modifier limits, participant-specific policy selections', () => {
  const config = configuration({
    ...source,
    tieBreakRatingPolicy: { mode: 'USER_SELECTED', selections: { private: 'private' } },
  });
  assert.deepEqual(config.tieBreakRatingPolicy, { mode: 'USER_SELECTED' });
  const db = library(storage(), 'tournament');
  assert.throws(() =>
    db.put('Too fast', {
      ...config,
      settings: { ...config.settings, timeControl: '3+0', tournamentRatingType: 'Blitz' },
    }),
  );
  config.regulations.tieBreakOptions.BH.koyaLimitPercent = 101;
  assert.throws(() => db.put('Bad limit', config));
});

test('allocation rules transfer with the preset while personal awards stay local', () => {
  const config = {
    ...source,
    specialPrizeConfig: {
      exclusive: true,
      places: 2,
      ages: ['U16'],
      female: true,
      reserve: 2,
      priority: ['local-0', 'U16', 'female'],
      local: [{ field: 'club', value: 'Зора', players: ['private'] }],
      ratingRanges: [],
    },
    specialPrizeResult: { winners: ['private'] },
  };
  const item = decode({ kind: 'tournament', name: 'Weekend', version: 2, value: config }, 'tournament');
  assert.ok(!JSON.stringify(item).includes('private'));
  assert.deepEqual(item.value.specialPrizeConfig.priority, config.specialPrizeConfig.priority);
  assert.equal(item.value.specialPrizeConfig.exclusive, true);
  assert.equal(item.value.specialPrizeConfig.reserve, 2);
  assert.deepEqual(item.value.specialPrizeConfig.local, [{ field: 'club', value: 'Зора' }]);
});

test('stale windows cannot replace a newer preset and unknown versions remain untouched', () => {
  const s = storage(),
    a = library(s, 'tournament'),
    b = library(s, 'tournament');
  a.put('One', source);
  b.list();
  a.put('One', { ...source, settings: { ...source.settings, rounds: '4' } }, 'One');
  assert.throws(() => b.remove('One'), /another window/);
  assert.equal(b.list().items[0].value.settings.rounds, '4');
  const raw = '{"version":99,"items":[]}';
  s.setItem('arbiter.presets.tournament', raw);
  assert.throws(() => a.list());
  assert.throws(() => a.put('New', source));
  assert.equal(s.getItem('arbiter.presets.tournament'), raw);
});

test('reject contradictory schedule, invalid rated controls, invalid classifications and mappings', () => {
  for (const settings of [
    { timeControlPreset: '3+2' },
    { timeControl: '3m+0s', tournamentRatingType: 'Blitz' },
    { ratingListSequenceMode: 'custom', ratingListSequence: [] },
  ]) {
    assert.throws(() =>
      library(storage(), 'tournament').put('Bad', {
        ...source,
        settings: { ...source.settings, ...settings },
      }),
    );
  }
  const bad = { ...configuration(source) };
  bad.specialPrizeConfig.ratingRanges = [{ enabled: true, from: 1700, to: 1400 }];
  assert.throws(() => library(storage(), 'tournament').put('Bad', bad));
  assert.throws(() =>
    library(storage(), 'mapping').put('Bad', { labels: ['Name', 'Player'], mapping: ['name', 'name'] }),
  );
});
test('Web youth age boundary survives a configuration round trip', () => {
  const t = configuration(source);
  t.specialPrizeConfig.youthCutoff = 'firstDay';
  assert.equal(configuration(t).specialPrizeConfig.youthCutoff, 'firstDay');
});
