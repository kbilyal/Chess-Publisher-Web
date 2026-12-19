// Run with node standings-ranks.test.mjs <generated workspace.html>
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const html = readFileSync(process.argv[2], 'utf8');
const start = html.indexOf('function rankOf(p,index){return Number(p?.beta69FinalRank)');
const end = html.indexOf('function buildFixedText(', start);
assert.ok(start >= 0 && end > start);
const script = html.slice(start, end);

for (const ranks of [Array(80).fill(1), [1, 1, 3, 4], [1, 2, 3, 4]]) {
  test('numeric ranks for ' + ranks.length + ' players starting ' + ranks.slice(0, 4).join(', '), () => {
    const players = ranks.map((beta69FinalRank, i) => ({ beta69FinalRank, name: 'Player ' + i }));
    const cells = players.map(() => ({}));
    const document = { querySelectorAll: () => cells.map(cell => ({ querySelector: () => cell })) };
    const text = runInNewContext(script + '\npatchRanks(st); buildPlainText(st);', { document, st: { players } });
    assert.deepEqual(cells.map(cell => cell.textContent), ranks.map(String));
    const lines = text.split('\n').filter(line => line.includes('Player '));
    assert.equal(lines.length, players.length);
    players.forEach((p, i) => assert.ok(lines[i].startsWith(p.beta69FinalRank + '. ' + p.name + ' —')));
  });
}
