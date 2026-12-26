import { prizeGroups, prizeRules } from './prizes.mjs';
import { optionalColumns, participantReport, csv, roundHistory, crossTable, playerCard } from './reports.mjs';
import { configuration, decode, library, validate } from './presets.mjs';
import { resolveRating, ratingOrder, fields, idKey, nameKey, reuse } from './spreadsheet.mjs';

const byId = (id) => document.getElementById(id);
function el(parent, tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  parent.append(node);
  return node;
}
const bar = (parent) => el(parent, 'div', null, 'arb-bar');
function run(fn) {
  return async (event) => {
    try {
      await fn(event);
    } catch (error) {
      if (panel.open) message.textContent = error.message;
      else appAlert(error.message, 'Tournament workspace', 'error');
    }
  };
}
function button(parent, label, fn, primary = false) {
  const b = el(parent, 'button', label, primary ? 'arb-primary' : '');
  b.type = 'button';
  b.onclick = run(fn);
  return b;
}
function control(parent, label, tag = 'input') {
  const input = el(el(parent, 'label', label + ' '), tag);
  input.setAttribute('aria-label', label);
  return input;
}
function check(parent, label, on, fn) {
  const input = control(parent, label);
  input.type = 'checkbox';
  input.checked = on;
  input.onchange = run(() => fn(input.checked));
  return input;
}
function download(file, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
const panel = el(document.body, 'dialog', null, 'arb-panel');
const head = bar(panel);
const title = el(head, 'h2');
title.id = 'arb-heading';
panel.setAttribute('aria-labelledby', title.id);
button(head, 'Close', () => panel.close());
const message = el(panel, 'div', null, 'arb-message');
message.setAttribute('role', 'alert');
const body = el(panel, 'div', null, 'arb-body');
let worker,
  undo,
  undoButton,
  busy = false;
panel.onclose = () => {
  worker?.terminate();
  worker = null;
  body.ondrop = body.ondragover = null;
  body.replaceChildren();
};
function open(label) {
  if (busy || panel.open) return;
  const t = getCurrentTournament();
  if (!t) throw Error('Select a tournament first.');
  saveAll();
  title.textContent = label;
  body.replaceChildren();
  message.textContent = '';
  panel.showModal();
  return t;
}
function locked(t) {
  return (
    getLatestGeneratedRoundForTournament(t) > 0 ||
    t.pairings?.engine?.lastGeneratedRound > 0 ||
    t.pairings?.engine?.firstRoundRegistrationLocked ||
    t.chessResults?.publishCount > 0
  );
}
function guard(t) {
  if (t !== getCurrentTournament() || locked(t))
    throw Error('Tournament changed, locked or published. Reopen an unpaired event.');
}
async function commit(t, label, verify, apply, prizeOnly = false) {
  const protect = () => {
    if (!prizeOnly || t !== getCurrentTournament()) guard(t);
  };
  protect();
  if (busy) return false;
  busy = true;
  // Keep the host's checkpoint alerts accessible while preventing edits behind them.
  panel.close();
  const pages = Array.from(document.querySelectorAll('.page:not([inert])'));
  for (const p of pages) p.inert = true;
  cpBeginTournamentScopedOperation(label);
  try {
    const tx = await cpBeginCriticalMutationCheckpoint(label);
    if (!tx) return false;
    protect();
    verify();
    try {
      apply();
      if (label === 'Participant import' || label === 'Undo import') {
        // Registration is pre-round only. Pairings builds its view on tab entry.
        // Avoid rebuilding every hidden board and calculating empty standings.
        ensurePairingNumbers(t);
        clearSelection();
        renderRegistered();
        updatePlayerCount();
        updateWorkflowTabs();
        updateFideComplianceUI();
      } else refreshEverything();
      saveData();
    } catch (error) {
      await cpRestoreCriticalMutationCheckpoint(tx, { showAlert: false });
      throw error;
    }
    return await cpCommitCriticalMutationCheckpoint(tx);
  } finally {
    for (const p of pages) p.inert = false;
    cpEndTournamentScopedOperation();
    busy = false;
  }
}
function manager(parent, kind, current, choose, builtins = []) {
  const db = library(cpWebStorage, kind);
  const container = bar(parent);
  function render(selected) {
    container.replaceChildren();
    let items = [],
      preferred = '',
      readOnly = false;
    try {
      ({ items, preferred } = db.list());
    } catch {
      readOnly = true;
      el(
        container,
        'strong',
        'Saved presets are unavailable in this browser. The stored library has been left unchanged.',
      );
      if (!builtins.length) return;
    }
    const all = [...builtins, ...items];
    const select = control(container, kind === 'mapping' ? 'Column mapping' : 'Tournament preset', 'select');
    select.add(new Option('Choose…', ''));
    all.forEach((v, i) =>
      select.add(
        new Option(
          (i < builtins.length ? 'Built-in · ' : '') + v.name + (preferred === v.name ? ' ★' : ''),
          String(i),
        ),
      ),
    );
    const item = () => all[select.value];
    const name = control(container, 'Name');
    name.maxLength = 100;
    const actions = bar(container);
    function put(value, replace) {
      if (builtins.some((b) => b.name === name.value.trim()))
        throw Error('Choose a different name from the built-in templates.');
      render(db.put(name.value, value, replace));
    }
    button(container, 'Save as new', () => put(current())).disabled = readOnly;
    const upload = control(container, 'Import JSON');
    upload.disabled = readOnly;
    upload.type = 'file';
    upload.accept = '.json';
    upload.onchange = run(async () => {
      const file = upload.files[0];
      if (!file) return;
      if (file.size > 300000) throw Error('Preset file too large.');
      const p = decode(JSON.parse(await file.text()), kind);
      name.value = p.name;
      put(p.value);
    });
    select.onchange = run(() => {
      message.textContent = '';
      const p = item();
      actions.replaceChildren();
      name.value = p?.name || '';
      if (p) {
        if (!readOnly)
          button(actions, 'Duplicate', () => {
            if (name.value.trim() === p.name) {
              const base = p.name.slice(0, 83) + ' copy';
              name.value = base;
              let number = 2;
              while (all.some((item) => item.name === name.value)) name.value = base + ' ' + number++;
            }
            put(p.value);
          });
        button(actions, 'Export JSON', () =>
          download(new Blob([JSON.stringify(p, null, 2)]), kind + '.json'),
        );
        if (kind === 'tournament' && !readOnly)
          button(actions, 'Set default', () => {
            db.prefer(p.name);
            render(p.name);
          });
        if (+select.value >= builtins.length) {
          button(actions, 'Rename', () => put(p.value, p.name));
          button(actions, 'Update from current', () => {
            if (confirm('Replace “' + p.name + '” with current settings?')) {
              name.value = p.name;
              put(current(), p.name);
            }
          });
          button(actions, 'Delete', () => {
            if (confirm('Delete “' + p.name + '”?')) {
              db.remove(p.name);
              render('');
            }
          });
        }
      }
      choose(p?.value);
    });
    if (kind === 'tournament' && !readOnly)
      button(container, 'Restore built-in default', () => {
        db.prefer('');
        render(builtins[0].name);
      });
    const i = all.findIndex((v) => v.name === (selected ?? preferred));
    if (i >= 0) select.value = String(i);
    select.onchange();
  }
  render();
}

function templates() {
  return [
    ['Swiss', '15+10', 'Rapid'],
    ['Standard', '90+30', 'Standard'],
    ['Rapid', '15+5', 'Rapid'],
    ['Blitz', '3+2', 'Blitz'],
    ['Round robin', '15+10', 'Rapid'],
  ].map(([name, timeControl, tournamentRatingType]) => {
    const temp = cpApplyNewTournamentKind(
      createEmptyTournament(),
      name === 'Round robin' ? 'round-robin' : 'swiss',
    );
    Object.assign(temp.settings, {
      timeControl,
      timeControlPreset: timeControl,
      tournamentRatingType,
      fideRated: 'No',
      ratingListSequenceMode: 'default',
      defaultClub: '',
      defaultFederation: '',
    });
    Object.assign(temp.regulations, { timeControl, rating: 'Unrated' });
    return { version: 2, kind: 'tournament', name, value: configuration(temp) };
  });
}
function showPresets() {
  const t = open('Tournament presets');
  if (!t) return;
  el(
    body,
    'p',
    'The default opens first for review. Apply only to an empty, unpaired event. Verify list dates, schedule and rating eligibility before play.',
  );
  const defaults = bar(body);
  const club = control(defaults, 'Import club'),
    fed = control(defaults, 'Import federation');
  club.value = t.settings.defaultClub || '';
  fed.value = t.settings.defaultFederation || '';
  const tools = el(body, 'div'),
    preview = el(body, 'section');
  const current = () => {
    const c = configuration(t);
    Object.assign(c.settings, {
      defaultClub: club.value.trim(),
      defaultFederation: fed.value.trim().toUpperCase(),
    });
    return c;
  };
  manager(
    tools,
    'tournament',
    current,
    (c) => {
      preview.replaceChildren();
      if (!c) return;
      validate(c);
      const s = c.settings;
      const detected = cpDetectTournamentTypeFromTimeControl(s.timeControl);
      if (
        detected.recognized &&
        detected.type !== s.tournamentRatingType &&
        s.tournamentRatingType !== 'Unrated'
      )
        throw Error('Time control disagrees with rating type.');
      if (!detected.recognized)
        el(preview, 'strong', 'Custom time control. Check all stages manually before applying.');
      if (s.fideRated === 'Yes' && detected.type === 'Standard' && detected.totalMinutes < 120)
        el(preview, 'strong', 'Check the B.02 minimum time for each pairing before rating this event.');
      const options = getTieBreakCatalogForTournament(c);
      if (c.regulations.tieBreaks.some((k) => !options.includes(k)))
        throw Error('Unsupported tie-break for this system.');
      const before = configuration(t);
      const changes = [];
      for (const [section, values] of Object.entries(c)) {
        for (const [key, value] of Object.entries(values)) {
          const old = before[section][key];
          if (JSON.stringify(old) !== JSON.stringify(value)) changes.push([section + '.' + key, old, value]);
        }
      }
      const row = bar(preview);
      el(row, 'strong', s.tournamentFormat + ' · ' + s.timeControl + ' · ' + changes.length + ' changes');
      if (locked(t) || t.players.length)
        el(row, 'span', 'Protected event. Create a new tournament to apply.');
      else if (changes.length)
        button(
          row,
          'Apply preset',
          async () => {
            if (
              await commit(
                t,
                'Apply preset',
                () => {
                  if (t.players.length || JSON.stringify(configuration(t)) !== JSON.stringify(before))
                    throw Error('Settings changed. Review again.');
                },
                () => {
                  for (const [key, value] of Object.entries(c))
                    Object.assign((t[key] ??= {}), structuredClone(value));
                  window.cpBeta59?.syncTournament?.(t);
                  window.cpBeta98?.setSequence(t, s.ratingListSequence, {
                    mode: s.ratingListSequenceMode || 'default',
                    persist: false,
                  });
                },
              )
            )
              setStatus('Preset applied');
          },
          true,
        );
      const table = el(preview, 'table');
      for (const cells of [['Setting', 'Current', 'Proposed'], ...changes]) {
        const tr = el(table, 'tr');
        for (const v of cells)
          el(
            tr,
            cells[0] === 'Setting' ? 'th' : 'td',
            typeof v === 'object' ? JSON.stringify(v) : (v ?? '—'),
          );
      }
    },
    templates(),
  );
}

function sheetImport(file) {
  const t = open('Import participants');
  if (!t) return;
  guard(t);
  const type = t.settings.tournamentRatingType;
  const previous = JSON.stringify(t.players);
  const order = ratingOrder(t.settings);
  el(body, 'p', 'Rating order · ' + ['Event rating', ...order].join(' → '));
  const existing = t.players.map(({ name, fideId, pairingNumber }) => ({ name, fideId, pairingNumber }));
  const active = (worker = new Worker(new URL('./sheet-worker.mjs', import.meta.url), { type: 'module' }));
  const source = bar(body);
  const upload = control(source, 'Excel, CSV or TSV');
  upload.type = 'file';
  upload.accept = '.xlsx,.xls,.csv,.tsv';
  const paste = el(body, 'textarea');
  paste.placeholder = 'Drop a file here or paste rows from Excel or Numbers';
  paste.setAttribute('aria-label', 'Paste spreadsheet');
  const setup = el(body, 'section'),
    preview = el(body, 'section');
  let receiveOrder;
  let revision = 0,
    sheet = 0,
    labels,
    mapping,
    start,
    mdy = false;
  function reset() {
    revision++;
    message.textContent = '';
    preview.replaceChildren();
  }
  function load(file) {
    if (!file) return;
    reset();
    setup.replaceChildren();
    sheet = 0;
    message.textContent = 'Reading ' + file.name + '…';
    active.postMessage({ file, revision });
  }
  upload.onchange = () => load(upload.files[0]);
  body.ondragover = (e) => e.preventDefault();
  body.ondrop = (e) => {
    e.preventDefault();
    load(e.dataTransfer.files[0]);
  };
  paste.oninput = () => {
    reset();
    setup.replaceChildren();
  };
  button(source, 'Read pasted rows', () => load(new File([paste.value], 'Clipboard.tsv')));
  button(source, 'Download template', () => active.postMessage({ template: true }));
  active.onerror = (e) => {
    message.textContent = e.message || 'Could not load spreadsheet reader.';
  };
  active.onmessage = run(({ data }) => {
    if (active !== worker || (data.revision != null && data.revision !== revision)) return;
    if (data.error) throw Error(data.error);
    if (data.template) return download(new Blob([data.template]), 'Participants.xlsx');
    message.textContent = '';
    if (data.indices) return receiveOrder(data);
    if (data.records) {
      receiveOrder = review(preview, t, data.records, previous, type, order, (query, request) =>
        active.postMessage({ revision, query, request }),
      );
      return;
    }
    setup.replaceChildren();
    ({ start, labels, mapping } = data);
    const options = bar(setup);
    if (data.sheets.length > 1) {
      const tabs = control(options, 'Worksheet', 'select');
      data.sheets.forEach((s, i) => tabs.add(new Option(s, i)));
      tabs.value = sheet;
      tabs.onchange = () => {
        reset();
        sheet = Number(tabs.value);
        active.postMessage({ sheet, revision });
      };
    }
    const header = control(options, 'Header row (0 for none)');
    Object.assign(header, { type: 'number', min: 0, max: data.count, value: start + 1 });
    header.onchange = () => {
      reset();
      active.postMessage({ start: Number(header.value) - 1, revision });
    };
    check(options, 'Month before day', mdy, (v) => {
      mdy = v;
      reset();
    });
    el(options, 'span', type + ' · ' + data.count + ' rows');
    const libraryBox = el(setup, 'details');
    el(libraryBox, 'summary', 'Saved column mappings');
    const grid = el(setup, 'div', null, 'arb-grid');
    function columns() {
      grid.replaceChildren();
      labels.forEach((label, i) => {
        const cell = el(grid, 'div');
        const input = control(cell, label, 'select');
        input.add(new Option('Ignore', ''));
        for (const [key, name] of Object.entries(fields)) input.add(new Option(name, key));
        if (mapping[i].startsWith('extra:')) input.add(new Option(mapping[i], mapping[i]));
        input.add(new Option('Custom field…', 'custom'));
        input.value = mapping[i];
        input.onchange = run(() => {
          reset();
          if (input.value === 'custom') {
            const key = prompt('Field name', label)?.trim();
            mapping[i] = key && /^[^<>]{1,60}$/.test(key) ? 'extra:' + key : '';
            columns();
          } else mapping[i] = input.value;
        });
        el(
          cell,
          'small',
          data.sample
            .map((r) => r[i])
            .filter(Boolean)
            .join(' · '),
        );
      });
    }
    columns();
    manager(
      libraryBox,
      'mapping',
      () => ({ labels, mapping }),
      (value) => {
        if (value) {
          reset();
          const next = reuse(labels, value);
          if (!next.some(Boolean)) throw Error('No matching headings. Check the selected header row.');
          mapping = next;
          columns();
        }
      },
    );
    button(
      setup,
      'Validate and preview',
      () => {
        reset();
        message.textContent = 'Validating…';
        active.postMessage({ mapping, start, existing, type, order, mdy, revision });
      },
      true,
    );
  });
  if (file) load(file);
}

function review(root, t, records, previous, type, order, query) {
  root.replaceChildren();
  if (!records.length) throw Error('No participant rows found.');
  const toolbar = bar(root);
  const search = control(toolbar, 'Find');
  search.type = 'search';
  const sort = control(toolbar, 'Order', 'select');
  for (const key of ['Row', 'Name', 'Rating']) sort.add(new Option(key, key));
  const filter = control(toolbar, 'Show', 'select');
  for (const name of ['All', 'Needs review', 'Rejected', 'Selected']) filter.add(new Option(name, name));
  const status = el(toolbar, 'strong');
  const info = el(root, 'p');
  const lists = fideCacheMeta?.lists || {};
  info.textContent =
    'Browser FIDE cache · ' +
    ['std', 'rapid', 'blitz']
      .map(
        (k) =>
          k +
          ' ' +
          (lists[k]?.source || fideCacheMeta?.source || 'local') +
          ' ' +
          (lists[k]?.periodKey || fideCacheMeta?.periodKey || '(date unknown)'),
      )
      .join(' · ');
  const page = el(root, 'div', null, 'arb-scroll');
  const nav = bar(root);
  let offset = 0,
    visible = records,
    ordered = records,
    request = 0;
  for (const row of records) {
    if (row.resolution.unresolved) row.conflict = true;
    row.selected = !row.errors.length && !row.conflict && row.index === undefined;
    row.changes = new Set();
    if (row.index === undefined) {
      if (!row.p.club && t.settings.defaultClub) row.p.club = t.settings.defaultClub;
      if (!row.p.fed) row.p.fed = t.settings.defaultFederation || '---';
    }
  }
  function selected(row) {
    return !row.errors.length && (row.index === undefined ? row.selected : row.changes.size > 0);
  }
  function totals() {
    const n = { imported: 0, updated: 0, skipped: 0, rejected: 0 };
    for (const row of records)
      n[
        row.errors.length
          ? 'rejected'
          : !selected(row)
            ? 'skipped'
            : row.index === undefined
              ? 'imported'
              : 'updated'
      ]++;
    return n;
  }
  function counts() {
    const n = totals();
    status.textContent =
      n.imported +
      ' new · ' +
      n.updated +
      ' updates · ' +
      n.skipped +
      ' skipped · ' +
      n.rejected +
      ' rejected';
    confirmButton.disabled = !(n.imported + n.updated);
  }
  function draw() {
    visible = ordered.filter(
      (r) =>
        filter.value === 'All' ||
        (filter.value === 'Selected' && selected(r)) ||
        (filter.value === 'Rejected' && r.errors.length) ||
        (filter.value === 'Needs review' && (r.conflict || r.index !== undefined || r.errors.length)),
    );
    offset = Math.min(offset, Math.max(0, Math.floor((visible.length - 1) / 40) * 40));
    page.replaceChildren();
    const table = el(page, 'table');
    const tr = el(table, 'tr');
    for (const h of ['Row', 'Action', 'Participant and proposed values', 'FIDE comparison']) el(tr, 'th', h);
    for (const row of visible.slice(offset, offset + 40)) {
      const line = el(table, 'tr');
      el(line, 'td', row.line);
      const action = el(line, 'td'),
        values = el(line, 'td'),
        lookup = el(line, 'td');
      const old = t.players[row.index];
      if (row.errors.length) {
        el(action, 'strong', row.errors.join(' · '), 'arb-error');
        if (row.raw) el(values, 'small', 'Source · ' + row.raw.join(' | '));
      } else if (old) el(action, 'strong', 'Update ' + old.name + ' · select fields');
      else
        check(
          action,
          row.resolution.unresolved
            ? 'External list unavailable · add unrated'
            : row.conflict
              ? 'Similar name · add separately'
              : 'Add',
          row.selected,
          (v) => {
            row.selected = v;
            counts();
          },
        );
      const p = row.p;
      if (row.resolution.unresolved)
        el(action, 'small', 'Check list ' + row.resolution.unresolved + ' or map Event rating.');
      const provenance = row.reference || row.resolution;
      if (provenance.source)
        el(
          action,
          'div',
          (row.reference ? 'FIDE cache · ' : 'Spreadsheet · ') +
            fields[provenance.source] +
            (provenance.period ? ' · ' + provenance.period : ''),
        );
      if (old?.ratingProvenance?.fide?.manualOverride || old?.ratingProvenance?.tournament?.manualOverride)
        el(action, 'strong', 'Manual rating override');
      for (const [k, v] of Object.entries(p)) {
        const text =
          (fields[k] || k) +
          ' ' +
          (old && String(old[k] ?? '') !== String(v) ? (old[k] ?? '—') + ' → ' : '') +
          v;
        if (old && !row.errors.length && k !== 'fideId' && String(old[k] ?? '') !== String(v)) {
          check(values, text, row.changes.has(k), (v) => {
            if (v) row.changes.add(k);
            else row.changes.delete(k);
            counts();
          });
        } else el(values, 'span', text + '  ');
      }
      if (row.errors.length) continue;
      const ref = p.fideId ? fideMainDb.get(p.fideId) || fideMainDb.get(idKey(p.fideId)) : null;
      if (ref) {
        el(lookup, 'div', ref.name + ' · ' + ref.fideId);
        const resolution = resolveRating(ref, order);
        const period =
          ref[resolution.source + 'Period'] ||
          lists[resolution.source]?.periodKey ||
          fideCacheMeta?.periodKey ||
          '';
        if (resolution.source)
          el(lookup, 'div', fields[resolution.source] + ' · ' + (period || 'date unknown'));
        const candidate = {
          name: ref.name,
          fed: ref.fed,
          title: ref.title,
          gender: ref.gender,
          std: ref.std,
          rapid: ref.rapid,
          blitz: ref.blitz,
          rating: resolution.value,
        };
        for (const [k, v] of Object.entries(candidate)) {
          if (!v || String(v) === String(p[k] ?? old?.[k] ?? '') || /[<>]/.test(String(v))) continue;
          button(lookup, 'Use ' + fields[k] + ' ' + v, () => {
            p[k] = v;
            row.changes.delete(k);
            if (k === 'rating') {
              row.reference = { ...resolution, period };
            }
            if (k === 'name' && !old) {
              row.selected = false;
              row.conflict = true;
            }
            draw();
          });
        }
      } else if (!p.fideId && fideMainDb.size) {
        button(lookup, 'Look up name', async () => {
          lookup.textContent = 'Searching…';
          const key = nameKey(p.name);
          let i = 0,
            found = 0;
          for (const candidate of fideMainDb.values()) {
            if (++i % 2000 === 0) {
              await new Promise((resolve) => setTimeout(resolve, 0));
              if (!lookup.isConnected) return;
            }
            if (nameKey(candidate.name) !== key) continue;
            if (!found++) lookup.replaceChildren();
            button(lookup, 'Use ' + candidate.name + ' · ' + candidate.fideId + ' · ' + candidate.fed, () => {
              const id = idKey(candidate.fideId);
              if (
                !id ||
                records.some((r) => idKey(r.p.fideId) === id) ||
                t.players.some((r) => idKey(r.fideId) === id)
              )
                throw Error('ID in use. Map this ID in the source to review updates.');
              p.fideId = candidate.fideId;
              draw();
            });
            if (found >= 10) break;
          }
          if (!found) lookup.textContent = 'No name match';
        });
      } else el(lookup, 'span', 'No cached match');
    }
    page.scrollTop = 0;
    range.textContent = visible.length
      ? offset + 1 + '–' + Math.min(offset + 40, visible.length) + ' of ' + visible.length
      : 'No matches';
    back.disabled = !offset;
    next.disabled = offset + 40 >= visible.length;
    counts();
  }
  const back = button(nav, 'Previous', () => {
    offset -= 40;
    draw();
  });
  const range = el(nav, 'span');
  const next = button(nav, 'Next', () => {
    offset += 40;
    draw();
  });
  button(nav, 'Skip all', () => {
    for (const r of records) {
      r.selected = false;
      r.changes.clear();
    }
    draw();
  });
  button(nav, 'Select new without conflicts', () => {
    for (const r of records) if (!r.conflict && r.index === undefined) r.selected = true;
    draw();
  });
  const confirmButton = button(
    nav,
    'Confirm import',
    async () => {
      const n = totals();
      const before = structuredClone(t.players);
      if (
        !(await commit(
          t,
          'Participant import',
          () => {
            if (
              JSON.stringify(t.players) !== previous ||
              t.settings.tournamentRatingType !== type ||
              JSON.stringify(ratingOrder(t.settings)) !== JSON.stringify(order)
            )
              throw Error('Roster or rating type changed. Preview again.');
          },
          () => {
            const players = structuredClone(before);
            for (const row of records.filter(selected)) {
              if (row.index === undefined) {
                const p = { ...normalizeImportedPlayer(row.p), ...row.p };
                if (row.reference) p.importRatingReference = row.reference;
                else if (row.resolution.source)
                  p.importRatingReference = { ...row.resolution, origin: 'spreadsheet' };
                prepareNewPlayerForTournament(p);
                playerKey(p, players.length);
                players.push(p);
              } else {
                const player = players[row.index];
                window.cpBeta52?.ensure(player);
                for (const k of row.changes) player[k] = row.p[k];
                if (row.changes.has('rating')) {
                  if (row.reference) player.importRatingReference = row.reference;
                  else player.importRatingReference = { ...row.resolution, origin: 'spreadsheet' };
                }
                window.cpBeta52?.captureManualEdit(player, before[row.index]);
              }
            }
            t.players = players;
          },
        ))
      )
        return;
      undo = { t, before, after: JSON.stringify(t.players) };
      const summary = Object.entries(n)
        .map(([k, v]) => v + ' ' + k)
        .join(' · ');
      setStatus(summary);
      byId('importInfo').textContent = summary;
      undoButton.hidden = false;
      await appAlert(
        summary +
          '\nReview the starting order before pairing. Undo is available in Registration until the roster changes.',
        'Import complete',
      );
    },
    true,
  );
  filter.onchange = () => {
    offset = 0;
    draw();
  };
  search.oninput = sort.onchange = () =>
    query({ q: search.value.toLowerCase(), order: sort.value }, ++request);
  draw();
  root.scrollIntoView({ block: 'start' });
  return (data) => {
    if (data.request !== request) return;
    ordered = data.indices.map((i) => records[i]);
    offset = 0;
    draw();
  };
}

if (window.cpDesktopWebAllowed) {
  button(
    document.querySelector('#main .tournament-general-box .group-title'),
    'Tournament presets',
    showPresets,
  );
  const files = byId('fileMenu');
  function addCommand(anchor, id, label, action) {
    const command = button(files, '', () => {
      closeFileMenu();
      byId('fileMenuRoot').querySelector('.menu-button').focus();
      action();
    });
    command.id = id;
    el(command, 'span', label);
    el(command, 'span', '');
    files.querySelector(anchor).after(command);
  }
  addCommand('[onclick^="fileNewTournament"]', 'cpMenuPresets', 'Tournament presets…', showPresets);
  addCommand('[onclick^="fileImportTournament"]', 'cpMenuSpreadsheet', 'Import from Excel / CSV…', sheetImport);
  addCommand('[onclick^="fileImportPlayers"]', 'cpMenuReports', 'Spreadsheet reports…', reports);

  const importButton = document.querySelector('button[onclick*="tournamentImportFile"]');
  const launch = button(importButton.parentElement, 'Spreadsheet', () => sheetImport());
  launch.title = 'Import spreadsheet (⌘/Ctrl + Shift + I)';
  launch.dataset.sheetAction = '1';
  undoButton = button(importButton.parentElement, 'Undo import', async () => {
    if (!undo || !confirm('Restore the roster before the last import?')) return;
    const { t, after, before } = undo;
    if (
      await commit(
        t,
        'Undo import',
        () => {
          if (JSON.stringify(t.players) !== after)
            throw Error('Roster changed. Undo blocked to preserve later edits.');
        },
        () => {
          t.players = before;
        },
      )
    ) {
      undo = null;
      undoButton.hidden = true;
      byId('importInfo').textContent = 'Import undone';
    }
  });
  undoButton.hidden = true;
  undoButton.dataset.sheetAction = '1';
  document.addEventListener(
    'change',
    run((e) => {
      const f = e.target.files?.[0];
      if (
        ['fileImportPlayersInput', 'tournamentImportFile'].includes(e.target.id) &&
        /\.(xlsx?|csv|tsv)$/i.test(f?.name)
      ) {
        e.stopImmediatePropagation();
        e.target.value = '';
        sheetImport(f);
      }
    }),
    true,
  );
  document.addEventListener(
    'keydown',
    run((e) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'i' && !panel.open) {
        e.preventDefault();
        sheetImport();
      }
    }),
  );
}

function reports() {
  const t = open('Spreadsheet reports');
  if (!t) return;
  const options = bar(body);
  const kind = control(options, 'List', 'select');
  for (const name of [
    'Starting list',
    'Alphabetical',
    'Standings',
    'Round results',
    'Special prizes',
    'Cross-table',
    'Player card',
  ])
    kind.add(new Option(name, name));
  const person = control(options, 'Player', 'select');
  person.parentElement.hidden = true;
  const columns = bar(body);
  const enabled = new Set(t.settings.reportColumns || optionalColumns);
  const custom = [...new Set(t.players.flatMap((p) => Object.keys(p).filter((k) => k.startsWith('extra:'))))];
  for (const column of [...optionalColumns, ...custom])
    check(columns, column, enabled.has(column), (v) => {
      if (v) enabled.add(column);
      else enabled.delete(column);
      refresh();
    });
  if (custom.length) el(columns, 'small', 'Custom fields are included only for this export session.');
  const remember = button(body, 'Remember columns for this event', async () => {
    if (t !== getCurrentTournament()) throw Error('Tournament changed.');
    t.settings.reportColumns = optionalColumns.filter((k) => enabled.has(k));
    saveData();
    if (await writePersistentState(false, true))
      message.textContent = 'Saved. Update a tournament preset to reuse these columns.';
    else throw Error('Could not persist report settings. Check available storage.');
  });
  const toolbar = bar(body);
  const preview = el(body, 'div', null, 'arb-scroll');
  let rows = [];
  function refresh() {
    if (t !== getCurrentTournament()) throw Error('Tournament changed.');
    const selected = optionalColumns.filter((k) => enabled.has(k));
    const extra = custom.filter((k) => enabled.has(k));
    const list = kind.value;
    const players = getActiveRegistrationPlayers(t);
    rows = [];
    preview.replaceChildren();
    const configurable = ['Starting list', 'Alphabetical', 'Standings'].includes(list);
    columns.style.display = configurable ? 'flex' : 'none';
    remember.hidden = !configurable;
    person.parentElement.hidden = list !== 'Player card';
    if (list === 'Standings') {
      const st = calculateFinalStandings();
      const registered = new Map(t.players.map((p, i) => [playerKey(p, i), p]));
      const data = participantReport(
        st.players.map((p) => registered.get(p.key) || p),
        list,
        selected,
        extra,
      );
      rows = data.map(([n, ...rest], i) => {
        if (!i) return [n, 'Place', ...rest, 'Score', ...st.tieList];
        const player = st.players[i - 1];
        return [
          n,
          player.beta69FinalRank || i,
          ...rest,
          player.score,
          ...st.tieList.map((tie) => formatStandingTie(player, tie)),
        ];
      });
    } else if (list === 'Cross-table' || list === 'Player card') {
      const state = tournamentState();
      const history = roundHistory(state.rows, t.pairings.liveBoards || {}, fidePointsFromRound);
      if (list === 'Cross-table') {
        el(
          preview,
          'p',
          'Opponent starting number, colour and result from each player’s perspective. F indicates forfeit. PAB indicates a pairing-allocated bye.',
        );
        rows = crossTable(calculateFinalStandings().players, history);
      } else {
        const prior = person.value;
        person.replaceChildren();
        for (const p of state.rows) person.add(new Option(p.id + ' · ' + p.name, p.key));
        if (history.byKey.has(prior)) person.value = prior;
        rows = playerCard(person.value, history);
      }
    } else if (list === 'Round results') {
      rows = [['Row', 'Round', 'Board', 'White', 'Result', 'Black']];
      for (const [round, boards] of Object.entries(t.pairings.liveBoards || {})) {
        for (const [i, b] of boards.entries())
          rows.push([
            rows.length,
            Number(round),
            b.board || i + 1,
            getPlayerByStableKey(b.whiteKey)?.name || '',
            b.result || '-',
            getPlayerByStableKey(b.blackKey)?.name || '',
          ]);
      }
    } else if (list === 'Special prizes') {
      rows = [['Row', 'Category', 'Place', 'Name', 'Score']];
      for (const group of calculateSpecialPrizeGroups().groups) {
        group.players.forEach((p, i) => rows.push([rows.length, group.name, i + 1, p.name, p.score]));
      }
    } else rows = participantReport(players, list, selected, extra);
    el(preview, 'p', rows.length - 1 + ' records · preview of first 20');
    const table = el(preview, 'table');
    for (const [i, row] of rows.slice(0, 21).entries()) {
      const tr = el(table, 'tr');
      for (const v of row) el(tr, i ? 'td' : 'th', v);
    }
  }
  kind.onchange = person.onchange = run(refresh);
  button(toolbar, 'Print / PDF', () => {
    refresh();
    const frame = el(body, 'iframe');
    frame.title = 'Printable report';
    frame.style.cssText = 'position:fixed;left:-200vw;top:0;width:100vw;height:100vh;border:0';
    const doc = frame.contentDocument;
    doc.title = kind.value;
    el(
      doc.head,
      'style',
      '@page{size:' +
        (rows[0].length > 7 ? 'landscape' : 'portrait') +
        ';margin:12mm}body{font:10pt system-ui}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:4px;border-bottom:1px solid #bbb;overflow-wrap:anywhere}tr{break-inside:avoid}thead{display:table-header-group}',
    );
    el(doc.body, 'h2', data.currentTournament + ' · ' + kind.value);
    const table = el(doc.body, 'table');
    const header = el(table, 'thead'),
      content = el(table, 'tbody');
    for (const [i, row] of rows.entries()) {
      const tr = el(i ? content : header, 'tr');
      for (const value of row) el(tr, i ? 'td' : 'th', value);
    }
    frame.contentWindow.onafterprint = () => frame.remove();
    frame.contentWindow.print();
  });
  button(toolbar, 'Download CSV', () => {
    refresh();
    download(new Blob([csv(rows)], { type: 'text/csv;charset=utf-8' }), kind.value + '.csv');
  });
  button(
    toolbar,
    'Download Excel',
    () => {
      refresh();
      const filename = kind.value + '.xlsx';
      worker?.terminate();
      worker = new Worker(new URL('./sheet-worker.mjs', import.meta.url), { type: 'module' });
      worker.onmessage = run(({ data }) => {
        if (data.error) throw Error(data.error);
        download(new Blob([data.report]), filename);
      });
      worker.postMessage({ report: rows });
    },
    true,
  );
  refresh();
}
if (window.cpDesktopWebAllowed)
  button(
    document.querySelector('#main .tournament-general-box .group-title'),
    'Spreadsheet reports',
    reports,
  );

function prizeDialog() {
  const t = open('Special prize allocation');
  if (!t) return;
  const config = getSpecialPrizeConfig();
  const before = JSON.stringify(config);
  const draft = structuredClone({ ...config, ...prizeRules(config) });
  el(
    body,
    'p',
    'Categories are filled in priority order, using the current standings. Check shared places against the announced prize rules. Changes do not affect standings.',
  );
  const options = bar(body);
  check(options, 'One special prize per player', draft.exclusive, (v) => {
    draft.exclusive = v;
    draw();
  });
  const reserve = control(options, 'Skip first standings rows');
  Object.assign(reserve, { type: 'number', min: 0, max: 100, value: draft.reserve });
  reserve.oninput = run(() => {
    draft.reserve = reserve.valueAsNumber;
    draw();
  });
  const local = bar(body);
  const field = control(local, 'Local classification', 'select');
  for (const [key, name] of Object.entries({
    club: 'Club',
    fed: 'Federation',
    category: 'Category',
    team: 'Team',
  }))
    field.add(new Option(name, key));
  const value = control(local, 'Exact value');
  value.maxLength = 100;
  button(local, 'Add category', () => {
    const entry = { field: field.value, value: value.value.trim() };
    if (
      draft.local.some((l) => l.field === entry.field && l.value.toLowerCase() === entry.value.toLowerCase())
    )
      throw Error('Category already selected.');
    draft.local = prizeRules({ ...draft, local: [...draft.local, entry] }).local;
    value.value = '';
    draw();
  });
  const result = el(body, 'section');
  function draw() {
    result.replaceChildren();
    message.textContent = '';
    const ages = specialPrizeAgeCategories(draft);
    const sorted = prizeGroups(draft, ages);
    const output = calculateSpecialPrizeGroups(calculateFinalStandings(), draft);
    for (const group of output.groups) if (group.note) el(result, 'p', group.name + ' · ' + group.note);
    if (!sorted.length)
      el(result, 'p', 'Select age, gender or rating categories in Standings or add a local category above.');
    const table = el(result, 'table');
    const header = el(table, 'tr');
    for (const h of ['Priority', 'Category', 'Proposed awards', 'Order']) el(header, 'th', h);
    sorted.forEach(({ id, name, kind }, i) => {
      const row = el(table, 'tr');
      el(row, 'td', i + 1);
      el(row, 'td', name);
      el(row, 'td', output.groups[i].players.map((p) => p.name).join(' · ') || 'No eligible players');
      const cell = el(row, 'td');
      for (const delta of [-1, 1]) {
        const b = button(cell, delta === 1 ? 'Down' : 'Up', () => {
          const ids = sorted.map((g) => g.id);
          ids.splice(i, 1);
          ids.splice(i + delta, 0, id);
          draft.priority = ids;
          draw();
        });
        b.disabled = i + delta < 0 || i + delta >= sorted.length;
        b.setAttribute('aria-label', 'Move ' + name + (delta === 1 ? ' down' : ' up'));
      }
      if (kind === 'local')
        button(cell, 'Remove', () => {
          const index = Number(id.slice(6));
          draft.local.splice(index, 1);
          draft.priority = sorted
            .map((g) => g.id)
            .filter((k) => k !== id)
            .map((k) =>
              k.startsWith('local-') && Number(k.slice(6)) > index ? 'local-' + (Number(k.slice(6)) - 1) : k,
            );
          draw();
        });
    });
    button(
      result,
      'Save allocation rules',
      async () => {
        if (t !== getCurrentTournament() || JSON.stringify(getSpecialPrizeConfig()) !== before)
          throw Error('Prize settings changed. Reopen this preview.');
        if (
          await commit(
            t,
            'Special prize rules',
            () => {
              if (JSON.stringify(getSpecialPrizeConfig()) !== before)
                throw Error('Prize settings changed. Reopen this preview.');
            },
            () => {
              Object.assign(getSpecialPrizeConfig(), prizeRules(draft));
              delete t.specialPrizeResult;
              byId('specialPrizeResultsBox').classList.add('hidden');
            },
            true,
          )
        )
          setStatus('Allocation rules saved. Generate rankings to refresh awards.');
      },
      true,
    );
  }
  draw();
}
if (window.cpDesktopWebAllowed) {
  window.cpPrizeGroups = prizeGroups;
  byId('arbPrizeRules').onclick = run(prizeDialog);
}
