import test from 'node:test';
import assert from 'node:assert/strict';
import { detect, delimited, reuse, plan, birthDate } from '../../deploy/public-site/desktop-web/spreadsheet.mjs';
function parse(text, existing = []) {
  const rows = delimited(text);
  return plan({ rows, ...detect(rows), existing, type: 'Rapid' });
}
test('regional delimiters, punctuation, preamble, Unicode, IDs and date order', () => {
  const text =
    'Tournament\nName;FIDE ID;National ID;Birth;Rapid;Standard\n"İpek, Αθηνά";0012345;001;28.02.2001;1900;2100\n\nЖана;;;;;1700';
  const [a, b] = parse(text);
  assert.deepEqual(a.p, {
    name: 'İpek, Αθηνά',
    fideId: '0012345',
    nationalId: '001',
    birth: '2001/02/28',
    rapid: 1900,
    std: 2100,
    rating: 1900,
  });
  assert.equal(b.p.rating, 1700);
  assert.equal(b.line, 5);
  assert.equal(birthDate('02/29/2000', true), '2000/02/29');
  assert.equal(birthDate('1998'), '1998/00/00');
  assert.throws(() => delimited('a,b\n"unfinished,b'));
});
test('identity conflicts never become name updates', () => {
  const existing = [{ name: 'Işık Ev', fideId: '12345' }];
  const [a, b, c, d, e] = parse(
    'Name\tFIDE ID\tBirth\tRating\nEv Işık\t\t\t\nB\t012345\nC\t99999\nD\t99999\nE\t\t31/2/2000\t-1',
    existing,
  );
  assert.ok(a.conflict && a.index === undefined);
  assert.equal(b.index, 0);
  assert.equal(c.errors.length, 1);
  assert.equal(d.errors.length, 1);
  assert.equal(e.errors.length, 2);
});
test('manual headerless mapping and reordered saved columns', () => {
  const rows = [['Ana', '00001']];
  assert.equal(detect(rows).start, -1);
  const saved = detect([['FIDE ID', 'Name']]);
  const mapping = reuse(['Name', 'FIDE ID'], saved);
  assert.equal(plan({ rows, start: -1, mapping })[0].p.fideId, '00001');
  assert.throws(() => reuse(['Name', 'Name'], saved));
});

import { participantReport, csv } from '../../deploy/public-site/desktop-web/reports.mjs';
test('sequential row numbers, stable starting ranks and safe CSV cells', () => {
  const players = [
    { name: 'Žana', pairingNumber: 2 },
    { name: 'Ana', pairingNumber: 9, club: '=A1' },
  ];
  const rows = participantReport(players, 'Alphabetical', ['Club']);
  assert.deepEqual(rows[1], [1, 9, 'Ana', '=A1']);
  assert.ok(csv(rows).includes("'=A1"));
  assert.equal(players[0].name, 'Žana');
});
test('Chess-Results Bulgarian columns, title and original pairing numbers', () => {
  const [a, b] = parse(
    '№; ;Име;Фиде ID;ФЕД;Рейтинг;Роден\n1;IM;Борис;0012345;BUL;2350;1985\n1;;Георги;0;BUL;;',
  );
  assert.equal(a.p.pairingNumber, 1);
  assert.equal(a.p.title, 'IM');
  assert.equal(a.p.fideId, '0012345');
  assert.ok(b.errors.includes('Starting number already assigned'));
});

import { resolveRating, ratingOrder } from '../../deploy/public-site/desktop-web/spreadsheet.mjs';
test('official list sequence separates raw ratings, effective fallback and explicitly supplied zero', () => {
  const player = { std: 2000, rapid: 0, blitz: 1800 };
  assert.deepEqual(resolveRating(player, ratingOrder({ tournamentRatingType: 'Rapid' })), {
    source: 'std',
    list: 'effective-rapid',
    value: 2000,
  });
  const order = ratingOrder({
    ratingListSequenceMode: 'custom',
    ratingListSequence: ['fide-rapid', 'fide-blitz'],
  });
  assert.equal(resolveRating(player, order).value, 1800);
  assert.deepEqual(resolveRating(player, ['fide-rapid']), {});
  const rows = delimited('Name,Standard,Rapid,Blitz,Event rating\nOmar,2000,0,1800,\nAnna,1900,0,1750,0');
  const records = plan({ rows, ...detect(rows), order });
  assert.equal(records[0].p.rating, 1800);
  assert.equal(records[1].p.rating, 0);
  const external = plan({ rows, ...detect(rows), order: ['local', 'fide-standard'] })[0];
  assert.equal(external.p.rating, undefined);
  assert.equal(external.resolution.unresolved, 'local');
});

import { roundHistory, crossTable, playerCard } from '../../deploy/public-site/desktop-web/reports.mjs';
test('cross-table and player card preserve shared places, colour, byes, forfeits and pending boards', () => {
  const roster = [
    {
      name: 'Işık',
      key: 'a',
      id: 10,
      beta69FinalRank: 1,
      score: 1.5,
      rounds: [
        { opp: 7, color: 'b', kind: 'forfeit', result: '+', points: 1 },
        { opp: 0, result: 'U', kind: 'pairing-bye', points: 0.5 },
      ],
    },
    {
      name: 'Δήμητρα',
      key: 'b',
      id: 7,
      beta69FinalRank: 1,
      rounds: [{ opp: 10, color: 'w', kind: 'forfeit', result: '-', points: 0 }],
    },
  ];
  const history = roundHistory(
    roster,
    { 1: [{ whiteKey: 'b', blackKey: 'a' }], 2: [{ whiteKey: 'a' }], 3: [{ whiteKey: 'a', blackKey: 'b' }] },
    (g) => g.points,
  );
  const rows = crossTable(roster, history);
  assert.deepEqual(rows[1], [1, 1, 10, 'Işık', '7b · 1F', 'PAB 0.5', '7w · Pending', 1.5]);
  assert.deepEqual(rows[2].slice(0, 6), [2, 1, 7, 'Δήμητρα', '10w · 0F', 'Not paired']);
  const card = playerCard('a', history);
  assert.equal(card[1][5], 'Δήμητρα');
  assert.deepEqual(card[3].slice(-4), ['Pending', 'Pending', '', 1.5]);
  assert.throws(() => playerCard('stale', history));
});
