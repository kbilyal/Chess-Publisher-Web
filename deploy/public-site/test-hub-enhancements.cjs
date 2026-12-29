'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, 'hub-enhancements.js'), 'utf8');
const sandbox = { URL, globalThis: null, console };
sandbox.globalThis = sandbox;
vm.runInNewContext(script, sandbox, { filename: 'hub-enhancements.js' });
const ext = sandbox.__cpHubEnhancementsCore;
assert.ok(ext, 'hub-enhancements core helper should export in vm sandbox');

// 1. Live broadcast URL validation rejects dangerous schemes
assert.equal(ext.safeHttpUrl('https://lichess.org/broadcast/test'), 'https://lichess.org/broadcast/test');
assert.equal(ext.safeHttpUrl('http://live.example.com'), 'http://live.example.com/');
assert.equal(ext.safeHttpUrl('javascript:alert(1)'), '');
assert.equal(ext.safeHttpUrl('data:text/html,hi'), '');
assert.equal(ext.safeHttpUrl(''), '');

// 2. Alphabetical player sorting (case-insensitive)
const sorted = ext.sortPlayersAlphabetically([
  { name: 'zlatanov, Petar', startNo: 2 },
  { name: 'Angelov, Ivan', startNo: 3 },
  { name: 'angelov, Boris', startNo: 1 }
]);
assert.deepEqual(Array.from(sorted.map(p => p.name)), ['angelov, Boris', 'Angelov, Ivan', 'zlatanov, Petar']);

// 3. Special prize extraction across nested contract locations
const groups = ext.extractSpecialPrizeGroups({
  regulations: { specialPrizeGroups: [{ name: 'Best Female', players: [{ place: 1, name: 'Elena' }] }] }
});
assert.equal(groups.length, 1);
assert.equal(groups[0].name, 'Best Female');

// 4. Final standings detection (never marks partial rounds or unfinished final round as final)
assert.equal(ext.isFinalStandings({ standingsFinal: true }), true);
assert.equal(ext.isFinalStandings({ regulations: { finalStandings: true } }), true);
assert.equal(ext.isFinalStandings({ status: 'completed' }), true);
assert.equal(ext.isFinalStandings({ status: 'live' }), false);
assert.equal(ext.isFinalStandings({ status: 'completed', rounds: 13, currentRound: 1, pairings: { '1': [{ result: '1 - 0' }] }, regulations: { finalStandings: true } }), false);
assert.equal(ext.isFinalStandings({ status: 'completed', rounds: 2, pairings: { '1': [{ result: '1 - 0' }], '2': [{ result: '—' }] } }), false);
assert.equal(ext.isFinalStandings({ status: 'completed', rounds: 2, pairings: { '1': [{ result: '1 - 0' }], '2': [{ result: '1 - 0' }] } }), true);

// 4b. Multi-entry official splitting
assert.deepEqual(
  Array.from(ext.splitOfficials('IA One; IA Two;\nFA Three; ')),
  ['IA One', 'IA Two', 'FA Three']
);

// 5. FIDE event URL generation
assert.equal(ext.fideEventUrl('345678'), 'https://ratings.fide.com/tournament_information.phtml?event=345678');
assert.equal(ext.fideEventUrl('invalid<script>'), '');

// 6. HTML escaping
assert.equal(ext.esc('<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');

// 7. Pin Board extraction across top-level and regulations.pinBoard + privacy suppression
assert.equal(ext.extractPinBoard({ pinBoard: { enabled: false, text: 'Private draft' } }), null);
assert.equal(ext.extractPinBoard({ regulations: { pinBoard: { enabled: true, text: '   ' } } }), null);
const pinFromReg = ext.extractPinBoard({
  regulations: {
    pinBoard: {
      enabled: true,
      text: '## Round 2 starts at 15:30\nSee https://worldrapidandblitz.fide.com/',
      updatedAt: '2026-12-29T12:00:00Z'
    }
  }
});
assert.ok(pinFromReg);
assert.equal(pinFromReg.text, 'Round 2 starts at 15:30\nSee https://worldrapidandblitz.fide.com/');

// 8. Pin Board HTML formatting escapes XSS and safely linkifies http/https URLs only
const formattedPin = ext.formatPinBoardHtml('<script>alert(1)</script> Visit https://worldrapidandblitz.fide.com/ and javascript:alert(2)');
assert.ok(formattedPin.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
assert.ok(formattedPin.includes('<a href="https://worldrapidandblitz.fide.com/" target="_blank" rel="noopener noreferrer">https://worldrapidandblitz.fide.com/ ↗</a>'));
assert.ok(!formattedPin.includes('href="javascript:'));

console.log('HUB_ENHANCEMENTS_TESTS=PASS');
