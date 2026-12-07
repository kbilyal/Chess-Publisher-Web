/** JSON operations use internal player keys and round/board/player tuples. */
const cpMutationObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const cpMutationPlayer = player => String(player?.localKey || player?.id || '');
const cpMutationBoard = board => JSON.stringify([board.board, board.whiteKey || '', board.blackKey || '']);
const cpMutationSafeKey = key => typeof key === 'string' && key.length > 0 &&
  !['__proto__', 'constructor', 'prototype'].includes(key);
const cpMutationIgnored = new Set(['cloud', 'uiState', 'runtimeState', 'dgt', 'savedAt']);
const cpMutationPairingView = new Set(['round', 'server', 'results', 'finalStandingsPromptedRound']);
const cpMutationLocalEngine = new Set(['lastTieBreakChecker', 'playerStatusCollapsed']);
const cpMutationResultFields = new Set(['result', 'resultUpdatedAt', 'resultSource']);
const cpMutationRegistrationFields = new Set([
  'needsResort', 'registrationsDirty', 'firstRoundRegistrationNeedsResort', 'registrationSyncedAt',
  'registrationSyncedSignature', 'firstRoundRegistrationSyncedSignature'
]);

function cpMutationEqual(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && cpMutationEqual(a[key], b[key]));
}

function cpMutationCollection(path) {
  if (path.length === 1 && path[0] === 'players') return cpMutationPlayer;
  if (path.length === 3 && path[0] === 'pairings' && path[1] === 'liveBoards') return cpMutationBoard;
  return undefined;
}

function cpMutationRead(root, path) {
  let cursor = root;
  for (let i = 0; i < path.length; i++) {
    const key = path[i];
    const identify = cpMutationCollection(path.slice(0, i));
    if (identify && Array.isArray(cursor)) cursor = cursor.find(row => identify(row) === key);
    else cursor = cpMutationObject(cursor) && Object.hasOwn(cursor, key) ? cursor[key] : undefined;
  }
  return cursor;
}

function cpMutationIndex(rows, identify) {
  const index = new Map(rows.map(row => [identify(row), row]));
  return index.has('') || index.size !== rows.length ? null : index;
}

function cpMutationEncode(value) {
  return value === undefined ? { exists: false } : { exists: true, value };
}

/** The first change to each field is guarded by the raw server value, even if the UI filled a default. */
export function tournamentOperations(before, after, guard = before) {
  const changes = [];
  const players = after.players || [];
  const added = new Set(players.map(cpMutationPlayer));
  for (const player of before.players || []) added.delete(cpMutationPlayer(player));
  const retained = new Set(players.map(cpMutationPlayer));
  const removed = new Set((before.players || []).map(cpMutationPlayer).filter(id => !retained.has(id)));
  const roundsRemoved = Object.keys(before.pairings?.liveBoards || {})
    .some(round => !Object.hasOwn(after.pairings?.liveBoards || {}, round));
  const numbers = players.map(player => Number(player.pairingNumber));
  const validStartingNumbers = numbers.every(number => Number.isSafeInteger(number) && number > 0) &&
    new Set(numbers).size === numbers.length;
  function visit(a, b, path) {
    if (cpMutationEqual(a, b)) return;
    if (path[0] === 'players' && path.length === 3 && path[2] === 'pairingNumber' && (added.size || !validStartingNumbers || !(Number(a) > 0))) return;
    if (path[0] === 'pairings' && path[1] === 'standingsLots') {
      if (path.length === 2) {
        if (!a && cpMutationObject(b)) a = {};
        if (!b && cpMutationObject(a)) b = {};
      }
      if (path.length === 3 && b === undefined && !roundsRemoved && !removed.has(path[2])) return;
    }
    const identify = cpMutationCollection(path);
    if (identify && Array.isArray(a) && Array.isArray(b)) {
      const first = cpMutationIndex(a, identify);
      const second = cpMutationIndex(b, identify);
      if (!first || !second) throw new Error('Some player or board identifiers are ambiguous.');
      for (const key of new Set([...first.keys(), ...second.keys()])) visit(first.get(key), second.get(key), [...path, key]);
      return;
    }
    if (cpMutationObject(a) && cpMutationObject(b)) {
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (!cpMutationSafeKey(key) || (!path.length && cpMutationIgnored.has(key))) continue;
        if (path[0] === 'pairings' && path.length === 1 && cpMutationPairingView.has(key)) continue;
        if (path[0] === 'pairings' && path[1] === 'engine' && path.length === 2 &&
          (cpMutationLocalEngine.has(key) || (added.size && cpMutationRegistrationFields.has(key)))) continue;
        visit(a[key], b[key], [...path, key]);
      }
      return;
    }
    changes.push({ path, before: cpMutationEncode(cpMutationRead(guard, path)), after: cpMutationEncode(b) });
  }
  visit(before, after, []);
  const rankingEdits = changes.filter(op => op.path[0] === 'players' &&
    op.path.length === 3 && op.path[2] === 'pairingNumber');
  if (rankingEdits.length) {
    // The pinned UI can display an assigned number before the server replaces
    // a provisional registration number. Send the complete changed permutation
    // against the server-based view when the user resorts the roster.
    const editedIds = new Set(rankingEdits.map(op => op.path[1]));
    for (const player of players) {
      const id = cpMutationPlayer(player);
      const path = ['players', id, 'pairingNumber'];
      const previous = cpMutationRead(guard, path);
      if (!editedIds.has(id) && Number(previous) !== Number(player.pairingNumber)) {
        changes.push({ path, before: cpMutationEncode(previous), after: cpMutationEncode(player.pairingNumber) });
      }
    }
  }
  const structural = changes.find(cpMutationIsStructural);
  if (structural) structural.context = cpMutationStructuralContext(guard);
  return changes;
}

function cpMutationWrite(root, path, value) {
  let parent = root;
  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i];
    const identify = cpMutationCollection(path.slice(0, i));
    if (identify && Array.isArray(parent)) parent = parent.find(row => identify(row) === key);
    else if (cpMutationObject(parent)) {
      if (!Object.hasOwn(parent, key)) {
        if (!value.exists) return false;
        parent[key] = {};
      }
      parent = parent[key];
    }
    if (!parent || typeof parent !== 'object') return false;
  }
  const key = path.at(-1);
  const identify = cpMutationCollection(path.slice(0, -1));
  if (identify && Array.isArray(parent)) {
    const index = parent.findIndex(row => identify(row) === key);
    if (value.exists) {
      if (!cpMutationObject(value.value) || identify(value.value) !== key) return false;
      if (index < 0) parent.push(structuredClone(value.value));
      else parent[index] = structuredClone(value.value);
    } else if (index >= 0) parent.splice(index, 1);
    return true;
  }
  if (!cpMutationObject(parent)) return false;
  if (value.exists) parent[key] = structuredClone(value.value);
  else delete parent[key];
  return true;
}

function cpMutationValid(op) {
  if (!Array.isArray(op?.path) || !op.path.length || op.path.length > 24 ||
    !op.path.every(cpMutationSafeKey) || cpMutationIgnored.has(op.path[0])) return false;
  if (op.path[0] === 'players' && (op.path.length < 2 || ['localKey', 'id'].includes(op.path[2]))) return false;
  if (op.path[0] === 'players' && op.path.length === 3 && op.path[2] === 'pairingNumber' &&
    (!op.after?.exists || !Number.isSafeInteger(Number(op.after.value)) || Number(op.after.value) < 1)) return false;
  return [op.before, op.after].every(part => cpMutationObject(part) && typeof part.exists === 'boolean' &&
    part.exists === Object.hasOwn(part, 'value'));
}

function cpMutationName(player) {
  return String(player.name || player.fullName || [player.lastName, player.firstName].filter(Boolean).join(' '))
    .normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().split(' ').sort().join(' ');
}

function cpMutationFide(player) {
  const id = String(player.fideId || player.fideID || '').trim().replace(/^0+/, '');
  return /^\d+$/.test(id) ? id : '';
}

function cpMutationDuplicate(player, roster) {
  return roster.some(other => {
    const a = cpMutationFide(player), b = cpMutationFide(other);
    return a && b ? a === b : cpMutationName(player) && cpMutationName(player) === cpMutationName(other);
  });
}

function cpMutationIsBoardResult(op) {
  return op.path[0] === 'pairings' && op.path[1] === 'liveBoards' && op.path.length === 5 &&
    cpMutationResultFields.has(op.path[4]);
}

function cpMutationAddsLot(op) {
  return op.path[0] === 'pairings' && op.path[1] === 'standingsLots' && op.path.length === 3 &&
    op.after.exists && Number.isFinite(op.after.value);
}

function cpMutationIsStructural(op) {
  const [section, key, field] = op.path;
  if (section === 'pairings') return !cpMutationIsBoardResult(op) && !cpMutationAddsLot(op);
  if (section === 'players') return op.path.length === 2 ? !op.after.exists
    : !['club', 'email', 'phone', 'address'].includes(field);
  return section === 'settings' && ['rounds', 'tournamentFormat', 'pairingSystem', 'pairingScoreSystem'].includes(key);
}

function cpMutationStructuralContext(tournament) {
  return {
    // Registration/contact details excluded here are individually guarded if edited.
    players: (tournament.players || []).map(player => Object.fromEntries(Object.entries(player)
      .filter(([key]) => !['email', 'phone', 'address', 'club', 'updatedAt', 'lastViewedAt'].includes(key)))),
    boards: tournament.pairings?.liveBoards || {},
  };
}

function cpMutationRoundStructure(tournament, round) {
  const pairings = tournament.pairings || {};
  const engine = pairings.engine || {};
  return {
    rounds: Object.fromEntries(Object.entries(pairings.liveBoards || {}).map(([key, boards]) =>
      [key, Array.isArray(boards) ? boards.map(cpMutationBoard) : boards])),
    lastGeneratedRound: engine.lastGeneratedRound,
    lock: engine.roundActivationConfirmed?.[round],
    finalization: pairings.finalizedRounds?.[round] ?? engine.finalizedRounds?.[round],
  };
}

function cpMutationDuplicateNumbers(players) {
  const count = new Map();
  for (const player of players || []) {
    const number = Number(player.pairingNumber);
    if (Number.isSafeInteger(number) && number > 0) count.set(number, (count.get(number) || 0) + 1);
  }
  return count;
}

/** Apply against the latest committed state. A rejected mutation has no effects. */
export function applyTournamentOperations(current, base, operations) {
  if (!Array.isArray(operations) || operations.length === 0 || operations.length > 50000 ||
    !operations.every(cpMutationValid)) return { code: 'invalid_mutation' };
  const working = structuredClone(current);
  const structural = operations.filter(cpMutationIsStructural);
  const context = structural[0]?.context || cpMutationStructuralContext(base);
  if (structural.length && !cpMutationEqual(cpMutationStructuralContext(current), context)) {
    return { code: 'pairings_or_roster_changed', path: structural[0].path.join(' / ') };
  }
  const seen = new Set();
  for (const op of operations) {
    const [section, selector] = op.path;
    const path = op.path.join(' / ');
    const unique = JSON.stringify(op.path);
    if (seen.has(unique)) return { code: 'invalid_mutation', path };
    seen.add(unique);
    const found = cpMutationEncode(cpMutationRead(current, op.path));
    if (cpMutationEqual(found, op.after)) continue;
    // A fallback lot may be generated while rendering on two devices. The
    // first committed draw is the one both devices must use thereafter.
    if (cpMutationAddsLot(op) && found.exists && Number.isFinite(found.value)) continue;
    if (!cpMutationEqual(found, op.before)) return { code: 'concurrent_edit', path };
    if (cpMutationIsBoardResult(op) &&
      !cpMutationEqual(cpMutationRoundStructure(current, op.path[2]), cpMutationRoundStructure(base, op.path[2]))) {
      return { code: 'pairings_changed', path };
    }
    if (section === 'players' && op.path.length === 2 && !op.before.exists && op.after.exists) {
      if (!Array.isArray(working.players) || !cpMutationObject(op.after.value)) return { code: 'invalid_mutation', path };
      if (cpMutationDuplicate(op.after.value, working.players)) return { code: 'duplicate_registration', path };
      const registration = structuredClone(op.after.value);
      const assigned = working.players.map(player => Number(player.pairingNumber) || 0);
      const requestedNumber = Number(registration.pairingNumber);
      if (!Number.isSafeInteger(requestedNumber) || requestedNumber < 1 || assigned.includes(requestedNumber)) {
        registration.pairingNumber = Math.max(0, ...assigned) + 1;
      }
      // A late registration must have been made against the same round structure.
      if (!cpMutationEqual(cpMutationRoundStructure(current), cpMutationRoundStructure(base))) {
        return { code: 'pairings_changed', path };
      }
      if (Number(registration.joinedFromRound) > 1 && working.pairings?.engine) {
        working.pairings.engine.needsResort = true;
        working.pairings.engine.registrationsDirty = false;
      }
      if (!cpMutationWrite(working, op.path, cpMutationEncode(registration))) return { code: 'invalid_mutation', path };
      continue;
    }
    if (!cpMutationWrite(working, op.path, op.after)) return { code: 'missing_target', path };
    if (section === 'players' && ['fideId', 'fideID', 'name', 'fullName', 'lastName', 'firstName'].includes(op.path[2])) {
      const updated = cpMutationRead(working, ['players', selector]);
      if (cpMutationDuplicate(updated, working.players.filter(player => cpMutationPlayer(player) !== selector))) {
        return { code: 'duplicate_registration', path };
      }
    }
  }
  const previousNumbers = cpMutationDuplicateNumbers(current.players);
  const updatedNumbers = cpMutationDuplicateNumbers(working.players);
  for (const [number, count] of updatedNumbers) {
    if (count > 1 && count > (previousNumbers.get(number) || 0)) {
      return { code: 'duplicate_pairing_number', path: 'players / starting number ' + number };
    }
  }
  return { tournament: working };
}
