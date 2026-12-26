export const fields = {
  name: 'Full name',
  firstName: 'First name',
  surname: 'Surname',
  fideId: 'FIDE ID',
  nationalId: 'National ID',
  title: 'FIDE title',
  fed: 'Federation',
  std: 'Standard rating',
  rapid: 'Rapid rating',
  blitz: 'Blitz rating',
  rating: 'Event rating',
  nationalRating: 'National rating',
  birth: 'Birth date or year',
  gender: 'Gender',
  club: 'Club',
  team: 'Team',
  category: 'Category',
  pairingNumber: 'Starting number',
  fideK: 'FIDE K',
  nationalK: 'National K',
  origin: 'Origin',
};
const fold = (s) =>
  String(s)
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
const aliases = {
  name: 'name|player|player name|име|трите имена|ad soyad|ονοματεπώνυμο',
  firstName: 'given name|first|ad',
  surname: 'last name|family name|last|фамилия|soyad',
  fideId: 'фиде ID|фиде ид|fide|fide number|fide no|ident number fide',
  nationalId: 'national federation id|nat id|id no',
  title: 'title|tit|титла',
  fed: 'фед|федерация|country|federation code|nat|държава',
  std: 'standard|fide rating|irtg|rtg int|classical rating',
  rapid: 'rapid elo',
  blitz: 'blitz elo',
  rating: 'elo|rtg|рейтинг',
  nationalRating: 'nrtg|rtg nat',
  birth:
    'dob|date of birth|year of birth|birth year|birth date|yob|bday|birthday|born|роден|рожд|година на раждане|дата на раждане|година',
  gender: 'sex|s|пол',
  club: 'club name|клуб',
  team: 'team name',
  category: 'group|cat|gr|група|гр|тип|typ|type',
  pairingNumber: 'no|nr|num|startno|startingno|стартов no|стартов №|№',
};
const dictionary = new Map(
  Object.entries(fields).flatMap(([key, label]) =>
    [key, label, ...(aliases[key]?.split('|') || [])].map((v) => [fold(v), key]),
  ),
);
export function detect(rows, start) {
  const keys = (row) => row.map((v) => dictionary.get(fold(v)) || '');
  if (start == null) {
    start = rows.slice(0, 40).findIndex((row) => {
      const k = keys(row);
      return (
        k.some((x) => ['name', 'firstName', 'surname', 'fideId'].includes(x)) &&
        (k.filter(Boolean).length >= 2 || row.filter(Boolean).length === 1)
      );
    });
  }
  const width = Math.max(...rows.map((r) => r.length));
  const labels = Array.from({ length: width }, (_, i) => rows[start]?.[i] || 'Column ' + (i + 1));
  const seen = new Set();
  const mapping = keys(labels).map((k) => (k && !seen.has(k) ? (seen.add(k), k) : ''));
  const nameColumn = mapping.indexOf('name');
  if (
    start >= 0 &&
    nameColumn > 0 &&
    !mapping.includes('title') &&
    !rows[start][nameColumn - 1] &&
    rows.slice(start + 1, start + 30).some((row) => /^W?[GIFC]M$/i.test(row[nameColumn - 1]))
  )
    mapping[nameColumn - 1] = 'title';
  return { start, labels, mapping };
}
export function reuse(labels, saved) {
  const keys = labels.map(fold);
  const previous = saved.labels.map(fold);
  if (new Set(previous).size !== previous.length || new Set(keys).size !== keys.length)
    throw Error('Ambiguous column headings. Map these columns manually.');
  return keys.map((k) => saved.mapping[previous.indexOf(k)] || '');
}

export function delimited(text, separator) {
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!separator) {
    const sample = text.split('\n', 15);
    const score = (d) =>
      sample.reduce((n, line) => {
        const count = line.replace(/"(?:""|[^"])*"/g, '').split(d).length - 1;
        return n + (count ? 100 + count : 0);
      }, 0);
    separator = ['\t', ';', ','].sort((a, b) => score(b) - score(a))[0];
  }
  const rows = [];
  let row = [],
    value = '',
    quoted = false,
    closed = false;
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        value += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
        closed = true;
      } else if (!c) throw Error('Unclosed quote in row ' + (rows.length + 1));
      else value += c;
    } else if (c === separator || c === '\n' || !c) {
      row.push(value.trim());
      value = '';
      closed = false;
      if (row.length > 128 || rows.length > 30000) throw Error('Limit is 30,000 rows and 128 columns.');
      if (c !== separator) {
        rows.push(row);
        row = [];
      }
    } else if (c === '"' && !value && !closed) quoted = true;
    else if (closed && !/\s/.test(c)) throw Error('Unexpected text after quote in row ' + (rows.length + 1));
    else value += c;
  }
  return rows;
}

export function birthDate(s, mdy = false) {
  let [y, m, d] = s.split(/[./-]/);
  if (!/^\d{4}(?:[./-]\d{1,2}[./-]\d{1,2})?$|^\d{1,2}[./-]\d{1,2}[./-]\d{4}$/.test(s)) return;
  if (y.length !== 4) [y, m, d] = mdy ? [d, y, m] : [d, m, y];
  if (+y < 1800 || +y > new Date().getFullYear()) return;
  if (!m || (m === '00' && d === '00')) return y + '/00/00';
  const dt = new Date(Date.UTC(+y, +m - 1, +d));
  if (dt > Date.now() || dt.getUTCMonth() !== +m - 1 || dt.getUTCDate() !== +d) return;
  return dt.toISOString().slice(0, 10).replaceAll('-', '/');
}

export const idKey = (s) =>
  String(s || '')
    .replace(/^0+/, '')
    .replace(/^-$|^0+$/, '');
export const nameKey = (s) =>
  String(s || '')
    .trim()
    .split(/[\s,.-]+/)
    .map(fold)
    .sort()
    .join(' ');
// Keep in step with the desktop list manager. A raw Rapid or Blitz list
// never falls back to Standard unless the arbiter chose an effective list.
const sources = {
  'fide-standard': ['std'],
  'fide-rapid': ['rapid'],
  'fide-blitz': ['blitz'],
  'effective-rapid': ['rapid', 'std'],
  'effective-blitz': ['blitz', 'std'],
};
export function ratingOrder(settings) {
  if (settings.ratingListSequenceMode === 'custom') return [...(settings.ratingListSequence || [])];
  return (
    {
      Standard: ['fide-standard', 'fide-rapid', 'fide-blitz'],
      Rapid: ['effective-rapid', 'fide-blitz'],
      Blitz: ['effective-blitz', 'fide-rapid'],
    }[settings.tournamentRatingType] || []
  );
}
export function resolveRating(player, order) {
  for (const list of order) {
    // A local list cannot safely be guessed from national or FIDE columns.
    if (!Object.hasOwn(sources, list)) return { unresolved: list };
    for (const source of sources[list]) {
      const value = Number(player[source]);
      if (Number.isInteger(value) && value > 0 && value <= 4000) return { source, list, value };
    }
  }
  return {};
}
export function plan({
  rows,
  start,
  mapping,
  existing = [],
  type,
  order = ratingOrder({ tournamentRatingType: type }),
  mdy,
}) {
  const used = mapping.filter(Boolean);
  if (new Set(used).size !== used.length) throw Error('Each field can only be mapped once.');
  if (!used.some((x) => ['name', 'firstName', 'surname', 'fideId'].includes(x)))
    throw Error('Map a name or FIDE ID column.');
  const ids = new Map(),
    names = new Map(),
    incoming = new Map();
  const numbers = new Map();
  existing.forEach(({ name, fideId, pairingNumber }, i) => {
    if (+pairingNumber) numbers.set(+pairingNumber, i);
    const id = idKey(fideId);
    if (id) ids.set(id, ids.has(id) ? -1 : i);
    names.set(nameKey(name), true);
  });
  const records = [];
  rows.forEach((row, i) => {
    if (i <= start || !row.some(Boolean)) return;
    const p = {},
      errors = [];
    mapping.forEach((k, j) => {
      const v = row[j]?.trim();
      if (!k || !v || v === '-') return;
      if (v.length > 500 || /[<>\x00]/.test(v)) errors.push('Invalid text in column ' + (j + 1));
      if (k === 'fideId' && v === '0') return;
      if (['pairingNumber', 'nationalK', 'fideK'].includes(k)) {
        if (!/^\d+$/.test(v) || +v > (k === 'pairingNumber' ? 9999 : 999))
          errors.push('Invalid ' + fields[k]);
        else if (+v) p[k] = +v;
      } else if (['rating', 'std', 'rapid', 'blitz', 'nationalRating'].includes(k)) {
        if (!/^\d{1,4}$/.test(v) || +v > 4000) errors.push('Invalid ' + fields[k]);
        else p[k] = +v;
      } else if (k === 'birth') {
        p.birth = birthDate(v, mdy);
        if (!p.birth) errors.push('Invalid birth date');
      } else if (k === 'fed' || k === 'title') {
        p[k] = v.toUpperCase();
        if (!(k === 'fed' ? /^[A-Z]{3}$/ : /^(W?[GIFC]M|A[GIFC]M)$/).test(p[k]))
          errors.push('Invalid ' + fields[k]);
      } else if (k === 'gender') {
        p.gender = /^(m|male|man)$/i.test(v) ? 'm' : /^(w|f|female|woman)$/i.test(v) ? 'f' : '';
        if (!p.gender) errors.push('Invalid gender');
      } else p[k] = v;
    });
    if (!p.name && (p.firstName || p.surname)) p.name = [p.firstName, p.surname].filter(Boolean).join(' ');
    const id = idKey(p.fideId),
      index = id ? ids.get(id) : undefined;
    if (p.fideId && (!/^\d{5,11}$/.test(p.fideId) || !id)) errors.push('Invalid FIDE ID');
    if (p.pairingNumber) {
      const number = p.pairingNumber;
      if (numbers.has(number) && numbers.get(number) !== index)
        errors.push('Starting number already assigned');
      else numbers.set(number, index ?? -2);
    }
    if (index === -1) errors.push('Ambiguous registered ID');
    if (index === undefined && !p.name) errors.push('Missing name');
    const key = nameKey(p.name);
    const conflict = !!key && names.has(key) && index === undefined;
    if (key) names.set(key, true);
    const resolution =
      p.rating === undefined ? resolveRating(p, order) : { source: 'rating', value: p.rating };
    if (resolution.value !== undefined) p.rating = resolution.value;
    const rec = { line: i + 1, p, resolution, index, errors, conflict, raw: errors.length ? row : undefined };
    if (id) {
      if (incoming.has(id)) {
        const first = incoming.get(id);
        if (!first.errors.includes('Repeated FIDE ID')) first.errors.push('Repeated FIDE ID');
        errors.push('Repeated FIDE ID');
      } else incoming.set(id, rec);
    }
    records.push(rec);
  });
  return records;
}
