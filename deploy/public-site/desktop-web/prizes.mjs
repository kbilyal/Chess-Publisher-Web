// Configuration contains only rules. Ranking always comes from the current standings.
export function prizeRules(config) {
  const { exclusive = false, priority = [], reserve = 0, local = [] } = config;
  if (
    typeof exclusive !== 'boolean' ||
    !Number.isInteger(reserve) ||
    reserve < 0 ||
    reserve > 100 ||
    !Array.isArray(priority) ||
    priority.length > 64 ||
    new Set(priority).size !== priority.length ||
    priority.some(
      (id) =>
        typeof id !== 'string' ||
        !/^(U(?:8|10|12|14|16|18|20)|50\+|65\+|female|(?:range|local)-\d{1,2})$/.test(id),
    ) ||
    !Array.isArray(local) ||
    local.length > 20
  )
    throw Error('Invalid special prize rules.');
  return {
    exclusive,
    reserve,
    priority: [...priority],
    local: local.map(({ field, value }) => {
      if (
        !['fed', 'club', 'category', 'team'].includes(field) ||
        typeof value !== 'string' ||
        !value.trim() ||
        /[<>\x00]/.test(value) ||
        value.length > 100
      )
        throw Error('Check local prize classification.');
      return { field, value: value.trim() };
    }),
  };
}
const normalize = (value) =>
  String(value ?? '')
    .trim()
    .normalize('NFC')
    .toLowerCase();
export function prizeGroups(config, ageGroups) {
  const rules = prizeRules(config);
  const groups = ageGroups.map((g) => ({ ...g, id: g.name.split(' ')[0] }));
  if (config.female)
    groups.push({
      id: 'female',
      name: 'Best female',
      kind: 'female',
      test: (p) => /^(f|female|w)$/.test(normalize(p.gender)),
    });
  (config.ratingRanges || []).forEach((range, i) => {
    if (!range.enabled) return;
    const min = Number(range.from || 0),
      max = Number(String(range.to ?? '').trim() || 9999);
    if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || min > max)
      throw Error('Check rating range ' + (i + 1));
    groups.push({
      id: 'range-' + i,
      name: range.name || 'Rating ' + (i + 1),
      kind: 'rating',
      test: (p) => p.rating >= min && p.rating <= max,
    });
  });
  rules.local.forEach(({ field, value }, i) =>
    groups.push({
      id: 'local-' + i,
      kind: 'local',
      name: { fed: 'Federation', club: 'Club', category: 'Category', team: 'Team' }[field] + ' · ' + value,
      test: (p) => normalize(p[field]) === normalize(value),
    }),
  );
  const order = new Map(rules.priority.map((id, i) => [id, i]));
  return groups.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
}
export function allocatePrizes(config, ageGroups, players, registered, year) {
  const rules = prizeRules(config);
  const places = Math.min(20, Math.max(1, Number(config.places) || 3));
  const claimed = new Set();
  const groups = prizeGroups(config, ageGroups).map(({ test, ...group }) => {
    const winners = [];
    for (const [index, p] of players.entries()) {
      if (index < rules.reserve || claimed.has(p.key)) continue;
      if (group.kind === 'local' ? !test(registered.get(p.key) || p) : !test(p)) continue;
      if (rules.exclusive) {
        if (!p.key) throw Error('Missing player identity. Check the starting list.');
        claimed.add(p.key);
      }
      winners.push(p);
      if (winners.length === places) break;
    }
    return { ...group, players: winners };
  });
  return { year, places, groups };
}
