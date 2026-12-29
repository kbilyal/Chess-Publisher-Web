#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const file = process.argv[2];
if (!file) throw new Error('Usage: node test-hub-header-redesign.cjs <patched-tournaments.js>');
const source = fs.readFileSync(file, 'utf8');

assert.ok(source.includes('// hub-header-v2'), 'Patched script must include hub-header-v2 marker');
assert.ok(!source.includes('<span>Status</span><strong>FINAL</strong>'), 'Redundant STATUS FINAL block must be removed');
assert.ok(source.includes('${headerQuickInfoBar(data)}'), 'Quick Tournament Info bar must render directly in header');
assert.ok(source.includes('${renderPinBoardHtml(data)}'), 'Pin Board must render synchronously after header');

function extractFn(name) {
  const start = source.indexOf(`  function ${name}(`);
  assert.ok(start >= 0, `Could not locate function ${name}`);
  let depth = 0;
  let inBrace = false;
  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') { depth += 1; inBrace = true; }
    else if (ch === '}') {
      depth -= 1;
      if (inBrace && depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`Unterminated function ${name}`);
}

const sandbox = { Date, Intl, Number, String, Array, Object, URL };
vm.createContext(sandbox);
vm.runInContext([
  "const esc = v => String(v ?? '').replace(/[&<>\"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;' }[c]));",
  "const hasValue = v => v !== null && v !== undefined && String(v).trim() !== '';",
  "const statusClass = s => { const v = String(s || '').toLowerCase(); return v === 'live' || v === 'completed' || v === 'upcoming' ? v : 'published'; };",
  "const statusLabel = s => ({ live: 'Live', completed: 'Completed', upcoming: 'Upcoming', published: 'Published' }[statusClass(s)] || 'Published');",
  "const relativeTime = () => 'just now';",
  "const isFinishedResult = r => { const t = String(r ?? '').trim().toLowerCase(); return Boolean(t) && !['-','—','–','*','pending','unplayed','?','0 - 0*'].includes(t); };",
  "const availableRounds = d => Object.keys(d?.pairings || {}).filter(k => /^\\d+$/.test(k) && Array.isArray(d.pairings[k]) && d.pairings[k].length > 0).map(Number).sort((a,b) => a - b);",
  extractFn('hubSplitOfficials'),
  extractFn('hubPublishedRounds'),
  extractFn('hubIsTrulyFinal'),
  extractFn('hubDetailStatusLabel'),
  extractFn('hubSafeHttpUrl'),
  extractFn('hubShortHost'),
  extractFn('hubExtractPinBoard'),
  extractFn('hubFormatPinBoardHtml'),
  extractFn('renderPinBoardHtml'),
  extractFn('formatDisplayValue'),
  extractFn('mobileRoundPillHtml'),
  extractFn('headerQuickInfoBar'),
  extractFn('smartRoundBox')
].join('\n\n'), sandbox, { timeout: 2500 });

// 1. Ended partial tournament (1 / 13) is NEVER labelled FINAL or Completed
const partialEnded = {
  status: 'completed',
  rounds: 13,
  currentRound: 1,
  pairings: { '1': [{ result: '1 - 0' }] },
  regulations: { finalStandings: true }
};
assert.equal(sandbox.hubIsTrulyFinal(partialEnded), false);
assert.equal(sandbox.hubDetailStatusLabel(partialEnded), 'Ended');
const partialBox = sandbox.smartRoundBox(partialEnded);
assert.ok(partialBox.includes('Rounds published'));
assert.ok(partialBox.includes('1 / 13'));
assert.ok(partialBox.includes('Partial results'));
assert.ok(!partialBox.includes('FINAL'));

// 2. Truly completed 13 / 13 tournament shows Rounds published 13 / 13 + All rounds completed (never STATUS FINAL)
const pairings13 = {};
for (let r = 1; r <= 13; r += 1) pairings13[String(r)] = [{ result: '1 - 0' }];
const fullCompleted = {
  status: 'completed',
  rounds: 13,
  currentRound: 13,
  pairings: pairings13,
  regulations: { finalStandings: true }
};
assert.equal(sandbox.hubIsTrulyFinal(fullCompleted), true);
assert.equal(sandbox.hubDetailStatusLabel(fullCompleted), 'Completed');
const fullBox = sandbox.smartRoundBox(fullCompleted);
assert.ok(fullBox.includes('Rounds published'));
assert.ok(fullBox.includes('13 / 13'));
assert.ok(fullBox.includes('All rounds completed'));
assert.ok(!fullBox.includes('FINAL'));

// 3. Live tournament shows Current round X / Y
const liveBox = sandbox.smartRoundBox({
  status: 'live',
  rounds: 9,
  currentRound: 4,
  pairings: { '1': [{ result: '1 - 0' }], '4': [{ result: '—' }] }
});
assert.ok(liveBox.includes('Current round'));
assert.ok(liveBox.includes('4 / 9'));
assert.ok(liveBox.includes('Live tournament'));

// 4. Upcoming tournament with 0 published rounds shows Scheduled rounds
const upcomingBox = sandbox.smartRoundBox({ status: 'upcoming', rounds: 9, pairings: {} });
assert.ok(upcomingBox.includes('Scheduled rounds'));
assert.ok(upcomingBox.includes('<strong>9</strong>'));
assert.ok(upcomingBox.includes('Not started'));

// 5. Officials splitting & quick info bar directly surfaces Organizer, Chief, Deputy, Arbiter count, Website, Email
const quickBar = sandbox.headerQuickInfoBar({
  staff: {
    organizer: 'FIDE',
    chiefArbiter: 'IA Syrovy, Ivan 14904195',
    deputyArbiter: 'IA Caliskan, Ismail 6301258; IA de San Vicente, Sabrina 3003973',
    arbiter: 'IA One; IA Two; FA Three;'
  },
  contact: { email: 'worldrapidandblitz@fide.com' },
  links: { website: 'https://worldrapidandblitz.fide.com/' }
});
assert.ok(quickBar.includes('Organizer'));
assert.ok(quickBar.includes('FIDE'));
assert.ok(quickBar.includes('IA Syrovy, Ivan 14904195'));
assert.ok(quickBar.includes('IA Caliskan, Ismail 6301258 (+1)'));
assert.ok(quickBar.includes('3 listed'));
assert.ok(quickBar.includes('worldrapidandblitz.fide.com'));
assert.ok(quickBar.includes('mailto:worldrapidandblitz@fide.com'));

// 6. Synchronous Pin Board rendering & privacy suppression
assert.equal(sandbox.renderPinBoardHtml({ regulations: { pinBoard: null } }), '');
assert.equal(sandbox.renderPinBoardHtml({ regulations: { pinBoard: { enabled: false, text: 'Secret' } } }), '');
const pinHtml = sandbox.renderPinBoardHtml({
  regulations: {
    pinBoard: {
      enabled: true,
      text: '#Round 2 at 15:30\nhttps://worldrapidandblitz.fide.com/',
      updatedAt: '2026-12-29T12:00:00Z'
    }
  }
});
assert.ok(pinHtml.includes('data-cp-hub-pin-board="v1"'));
assert.ok(pinHtml.includes('Round 2 at 15:30'));
assert.ok(pinHtml.includes('href="https://worldrapidandblitz.fide.com/"'));

// 7. Format display combines format and distinct ratingType
assert.equal(sandbox.formatDisplayValue({ format: 'Individual Swiss', ratingType: 'Rapid' }), 'Individual Swiss · Rapid');
assert.equal(sandbox.formatDisplayValue({ format: 'Rapid Swiss', ratingType: 'Rapid' }), 'Rapid Swiss');

console.log('HUB_HEADER_REDESIGN_TESTS=PASS');
