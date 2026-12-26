export const optionalColumns = ['Title', 'Federation', 'Rating', 'FIDE ID', 'Club', 'Team', 'Category'];
export function participantReport(players, order, columns = optionalColumns, extra = []) {
  const sorted = [...players];
  if (order === 'Alphabetical') sorted.sort((a, b) => a.name.localeCompare(b.name));
  if (order === 'Starting list')
    sorted.sort((a, b) => (a.pairingNumber || Infinity) - (b.pairingNumber || Infinity));
  if (extra.some((k) => !k.startsWith('extra:'))) throw Error('Unknown custom field');
  return [
    ['Row', 'Starting number', 'Full name', ...columns, ...extra],
    ...sorted.map((p, i) => {
      const values = [p.title, p.fed, p.rating, p.fideId, p.club, p.team, p.category];
      return [
        i + 1,
        p.pairingNumber || '',
        p.name,
        ...columns.map((k) => values[optionalColumns.indexOf(k)] ?? ''),
        ...extra.map((k) => p[k] ?? ''),
      ];
    }),
  ];
}
export function csv(rows) {
  const cell = (v) => {
    let text = String(v ?? '');
    if (typeof v === 'string' && /^\s*[=+@-]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  return '\uFEFF' + rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

// Use the same player-relative TRF codes and scores as the standings engine.
// Pending boards have no round record yet and must never appear as losses.
export function roundHistory(players, boards, points) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const byKey = new Map(players.map((p) => [p.key, p]));
  const rounds = Array.from(
    {
      length: Math.max(
        0,
        ...Object.keys(boards)
          .map(Number)
          .filter((n) => Number.isInteger(n) && n > 0 && n <= 999),
      ),
    },
    (_, i) => {
      const map = new Map();
      for (const [index, b] of (boards[i + 1] || []).entries()) {
        if (b.whiteKey)
          map.set(b.whiteKey, { board: b.board || index + 1, opp: byKey.get(b.blackKey), color: 'w' });
        if (b.blackKey)
          map.set(b.blackKey, { board: b.board || index + 1, opp: byKey.get(b.whiteKey), color: 'b' });
      }
      return map;
    },
  );
  const forPlayer = (p) =>
    rounds.map((map, i) => {
      const b = map.get(p.key);
      const game = p.rounds[i];
      const opponent = game ? byId.get(game.opp) : b?.opp;
      const color = game?.color ?? b?.color;
      const status = game?.kind || (b ? 'Pending' : 'Not paired');
      const score = game ? points(game) : '';
      const result = game
        ? { '+': '1F', '-': '0F', '=': '½', U: 'PAB ' + score, F: '1 BYE', H: '½ BYE', Z: '0 BYE' }[
            game.result
          ] || game.result
        : status;
      const side = opponent && ['w', 'b'].includes(color) ? color : '';
      const compact = opponent ? [opponent.id + side, result].join(' · ') : result;
      return { board: b?.board || '', opponent, side, status, score, result, compact };
    });
  return { rounds: rounds.length, forPlayer, byKey };
}

export function crossTable(standings, history) {
  return [
    [
      'Row',
      'Place',
      'Starting number',
      'Name',
      ...Array.from({ length: history.rounds }, (_, i) => 'R' + (i + 1)),
      'Score',
    ],
    ...standings.map((p, i) => [
      i + 1,
      p.beta69FinalRank || i,
      p.id,
      p.name,
      ...history.forPlayer(p).map((game) => game.compact),
      p.score,
    ]),
  ];
}

export function playerCard(key, history) {
  const p = history.byKey.get(key);
  if (!p) throw Error('Select a registered player.');
  let total = 0;
  return [
    [
      'Name',
      'Starting number',
      'Round',
      'Board',
      'Opponent No.',
      'Opponent',
      'Rating',
      'Colour',
      'Result',
      'Status',
      'Points',
      'Total',
    ],
    ...history.forPlayer(p).map(({ board, opponent, side, result, status, score }, i) => {
      total += Number(score);
      return [
        p.name,
        p.id,
        i + 1,
        board,
        opponent?.id ?? '',
        opponent?.name ?? '',
        opponent?.rating ?? '',
        side === 'w' ? 'White' : side === 'b' ? 'Black' : '',
        result,
        status,
        score,
        total,
      ];
    }),
  ];
}
