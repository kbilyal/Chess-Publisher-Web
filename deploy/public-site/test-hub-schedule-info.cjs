#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const file = process.argv[2];
if (!file) throw new Error('Usage: node test-hub-schedule-info.cjs <patched-tournaments.js>');
const source = fs.readFileSync(file, 'utf8');

assert.ok(source.includes('// hub-schedule-info-v1'), 'Patched script must include hub-schedule-info-v1 marker');
assert.ok(source.includes("headerInfoSection('Officials',staffSummaryItems(data))"), 'Officials section must be wired into Tournament information');
assert.ok(source.includes("add('Website',data?.website||data?.url||data?.links?.website);"), 'Official website link must be wired into Contact');

// Extract helper functions into an isolated VM sandbox
const helpers = [];
for (const sig of [
  '  const esc=',
  '  const hasValue=',
  '  function safeDate(value){',
  '  function normalizeContactItems(data){',
  '  function staffSummaryItems(data){',
  '  // hub-schedule-info-v1'
]) {
  assert.ok(source.includes(sig), `Missing expected anchor: ${sig}`);
}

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

const sandbox = { Date, Intl, Number, String, Array, Object };
vm.createContext(sandbox);
vm.runInContext([
  "const hasValue = value => value !== null && value !== undefined && String(value).trim() !== '';",
  extractFn('safeDate'),
  extractFn('scheduleTime'),
  extractFn('staffSummaryItems'),
  extractFn('normalizeContactItems')
].join('\n\n'), sandbox, { timeout: 2500 });

// 1. Schedule time formatting across real-world Swiss-Manager TUNX & Hub formats
assert.equal(sandbox.scheduleTime(null), '—');
assert.equal(sandbox.scheduleTime(''), '—');
assert.equal(sandbox.scheduleTime('2026-12-26T14:00:00'), 'Sat, 26 Dec 2026, 14:00');
assert.equal(sandbox.scheduleTime('2026-12-26 14:00 Hrs'), 'Sat, 26 Dec 2026, 14:00');
assert.equal(sandbox.scheduleTime('2026-12-26 15:30h'), 'Sat, 26 Dec 2026, 15:30');
assert.equal(sandbox.scheduleTime('2026-04-25 16.10 sati'), 'Sat, 25 Apr 2026, 16:10');
assert.equal(sandbox.scheduleTime('26.12.2026 9:30'), 'Sat, 26 Dec 2026, 09:30');
assert.equal(sandbox.scheduleTime('2026/12/28 18:35 Hrs'), 'Mon, 28 Dec 2026, 18:35');
assert.equal(sandbox.scheduleTime('2026-12-28'), 'Mon, 28 Dec 2026');
assert.equal(sandbox.scheduleTime('18:35 Hrs'), '18:35');
assert.equal(sandbox.scheduleTime('16.10 sati'), '16:10');
assert.equal(sandbox.scheduleTime('After opening ceremony'), 'After opening ceremony');
assert.match(sandbox.scheduleTime('2026-12-29T10:00:00Z'), /2026/);

// 2. Staff / Officials extraction (including Deputy Chief Arbiter and full Arbiter roster)
const staff = sandbox.staffSummaryItems({
  staff: {
    organizer: 'FIDE',
    director: 'Director Name',
    chiefArbiter: 'IA Syrovy, Ivan 14904195',
    deputyArbiter: 'IA Caliskan, Ismail 6301258; IA de San Vicente, Sabrina 3003973',
    arbiter: 'PO: IA Srebrnic, Ana 14603314; PO: IA Bansod Swapnil 25017993'
  }
});
assert.deepEqual(
  Array.from(staff.map(x => [x.label, x.value])),
  [
    ['Organizer', 'FIDE'],
    ['Tournament director', 'Director Name'],
    ['Chief arbiter', 'IA Syrovy, Ivan 14904195'],
    ['Deputy chief arbiter', 'IA Caliskan, Ismail 6301258; IA de San Vicente, Sabrina 3003973'],
    ['Arbiter', 'PO: IA Srebrnic, Ana 14603314; PO: IA Bansod Swapnil 25017993']
  ]
);

// 3. Contact includes data.links.website
const contacts = sandbox.normalizeContactItems({
  contact: { email: 'worldrapidandblitz@fide.com' },
  links: { website: 'https://worldrapidandblitz.fide.com/' }
});
assert.ok(contacts.some(c => c.label === 'Email' && c.value === 'worldrapidandblitz@fide.com'));
assert.ok(contacts.some(c => c.label === 'Website' && c.value === 'https://worldrapidandblitz.fide.com/'));

console.log('HUB_SCHEDULE_AND_OFFICIALS_TESTS=PASS');
