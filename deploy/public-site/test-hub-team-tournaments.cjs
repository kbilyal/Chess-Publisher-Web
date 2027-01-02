'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const scriptPath = process.argv[2];
if (!scriptPath) {
  console.error('Usage: node test-hub-team-tournaments.cjs <path/to/patched/tournaments.js>');
  process.exit(2);
}

const source = fs.readFileSync(scriptPath, 'utf8');
assert.ok(source.includes('// hub-team-tournaments-v1'), 'Missing hub-team-tournaments-v1 marker');

// Expose internal team helpers cleanly inside a sandboxed VM without DOM requirements.
const instrumented = source.replace(
  '  search?.addEventListener(',
  '  globalThis.__teamHubTest = { isTeamTournament, normalizeTeamTournamentData, renderTeamRostersPanel, renderTeamPairingsPanel, renderTeamStandingsPanel, renderPinBoardHtml, scheduleView, regulationsView, teamIsTrulyFinal, availableRounds, tabLabelData, setPairingRound: r => { pairingRound = r; }, setDetailId: id => { detailId = id; } };\n  search?.addEventListener('
);
assert.notEqual(instrumented, source, 'Could not instrument tournaments.js for test');

const noopEl = () => ({
  hidden: false,
  innerHTML: '',
  textContent: '',
  value: '',
  dataset: {},
  classList: { add() {}, remove() {}, toggle() {} },
  addEventListener() {},
  querySelector() { return null; },
  querySelectorAll() { return []; },
  setAttribute() {}
});

const sandbox = {
  console,
  URL,
  URLSearchParams,
  Intl,
  Date,
  Map,
  Set,
  Math,
  Number,
  String,
  Array,
  Object,
  Boolean,
  RegExp,
  JSON,
  encodeURIComponent,
  decodeURIComponent,
  setTimeout,
  clearTimeout,
  setInterval() { return 0; },
  clearInterval() {},
  window: { CHESS_PUBLISHER_TOURNAMENTS_API: 'https://api.chess-publisher.org/api/v1/public', addEventListener() {} },
  location: { href: 'https://chess-publisher.org/tournaments', pathname: '/tournaments', search: '' },
  history: { replaceState() {} },
  document: {
    body: noopEl(),
    hidden: false,
    title: '',
    getElementById() { return noopEl(); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {}
  },
  fetch: async () => ({ ok: true, json: async () => ({ tournaments: [] }) })
};
sandbox.globalThis = sandbox;
vm.runInNewContext(instrumented, sandbox, { filename: scriptPath });
const api = sandbox.__teamHubTest;
assert.ok(api, 'Team Hub test hooks should be initialized');

// 1. Minimal team-1.0 payload (identical shape to currently deployed live Hub Worker)
const minimalTeam = require('./team-fixture.cjs');

assert.equal(api.isTeamTournament(minimalTeam), true);
api.normalizeTeamTournamentData(minimalTeam);
assert.equal(minimalTeam.playerCount, 7);
assert.equal(minimalTeam.teamCount, 3);
assert.equal(minimalTeam.players.length, 7);
assert.deepEqual(Array.from(api.availableRounds(minimalTeam)), [1]);
assert.equal(api.teamIsTrulyFinal(minimalTeam), false);
assert.match(api.tabLabelData(minimalTeam).starting, /Teams &amp; Rosters/);

const rostersHtml = api.renderTeamRostersPanel(minimalTeam);
assert.match(rostersHtml, /Alder 1/);
assert.match(rostersHtml, /Reserve 1/);
assert.match(rostersHtml, /https:\/\/ratings\.fide\.com\/profile\/2900001/);

api.setPairingRound(1);
const pairingsHtml = api.renderTeamPairingsPanel(minimalTeam);
assert.match(pairingsHtml, /Table 1/);
assert.match(pairingsHtml, /2 – 0 MP · 1\.5 – 0\.5 GP/);
assert.match(pairingsHtml, /1 – 0/);
assert.match(pairingsHtml, /½ – ½/);
assert.match(pairingsHtml, /Pine/);
assert.match(pairingsHtml, /Pairing bye/);

const standingsHtml = api.renderTeamStandingsPanel(minimalTeam);
assert.match(standingsHtml, /Through round 1 of 3/);
assert.match(standingsHtml, /Alder/);
assert.doesNotMatch(standingsHtml, /Final/);

// 2. Enriched final team-1.0 payload (Pin Board, schedule, ceremonies, regulations attachment, tieBreakLabels, XSS escaping)
const enriched = structuredClone(minimalTeam);
enriched.id = 'team-final';
enriched.slug = 'team-final';
enriched.rounds = 1;
enriched.team.roundCount = 1;
enriched.team.name = 'Cup <Final>';
enriched.team.federation = 'BUL';
enriched.team.location = { city: 'Sofia', venue: 'Hall <A>' };
enriched.team.timeControl = '90+30';
enriched.team.pinBoard = 'Awards at 18:00 <script>x()</script> https://chess-publisher.org';
enriched.team.tieBreakLabels = ['GP', 'EDE'];
enriched.team.schedule = {
  rounds: [{ round: 1, start: '2027-01-01T10:00:00Z', lineupDeadline: '2027-01-01T09:45:00Z', note: 'Main hall' }],
  openingCeremony: '2027-01-01 09:30',
  notes: 'Submit lineups 15 minutes before round start.'
};
enriched.team.regulations = {
  eligibility: 'Club teams',
  defaultTime: '30 min',
  prizeFund: '3000 EUR',
  attachment: { name: 'TeamRules.pdf', size: 12345, contentType: 'application/pdf' }
};
delete enriched.players;
delete enriched.schedule;
delete enriched.regulations;
delete enriched.pinBoard;
enriched.location = '';

api.setDetailId('team-final');
api.normalizeTeamTournamentData(enriched);
assert.equal(api.teamIsTrulyFinal(enriched), true);
assert.equal(enriched.location, 'Sofia, Hall <A>');

const pinHtml = api.renderPinBoardHtml(enriched);
assert.match(pinHtml, /Awards at 18:00/);
assert.doesNotMatch(pinHtml, /<script>/);
assert.match(pinHtml, /href="https:\/\/chess-publisher\.org\/?"/);

const finalStandingsHtml = api.renderTeamStandingsPanel(enriched);
assert.match(finalStandingsHtml, /Final/);
assert.equal((finalStandingsHtml.match(/<th class="num">GP<\/th>/g) || []).length, 1, 'GP column should not be duplicated by secondary tie-break');
assert.match(finalStandingsHtml, /EDE/);

api.setPairingRound(1);
const finalPairingsHtml = api.renderTeamPairingsPanel(enriched);
assert.match(finalPairingsHtml, /status-completed">Completed<\/span>/);

const schedHtml = api.scheduleView(enriched);
assert.match(schedHtml, /Opening ceremony/);
assert.match(schedHtml, /Lineup deadline:/);
assert.match(schedHtml, /Main hall/);

const regHtml = api.regulationsView(enriched);
assert.match(regHtml, /TeamRules\.pdf/);
assert.match(regHtml, /\/tournaments\/team-final\/regulations-file/);
assert.match(regHtml, /3000 EUR/);

console.log('HUB_TEAM_TOURNAMENTS_TESTS=PASS');
