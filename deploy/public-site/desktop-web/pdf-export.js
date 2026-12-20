(() => {
  const legacyPrint = window.printReport;
  const html = value => escapeHtml(String(value ?? ''));
  const reportTitles = { players: 'Starting list', pairings: 'Pairings', standings: 'Standings', prizes: 'Special prizes', general: 'General', program: 'Tournament schedule', regulations: 'Regulations', participants: 'Participants' };
  const fieldLabels = {
    board: 'Board number', sno: 'Start number', title: 'Chess title', rating: 'Rating',
    federation: 'Federation', fideId: 'FIDE ID', gender: 'Gender', birth: 'Birth date / year',
    points: 'Points before round', bold: 'Bold text', signOff: 'Arbiter sign-off', arbiterResultSpace: 'Writable result boxes (arbiter layout)',
  };
  const txtResultModes = [
    ['current', 'Current result'], ['boxes', 'Arbiter boxes (1-0 / ½-½ / 0-1)'],
    ['blank', 'Blank result field'], ['none', 'Hide result area'],
  ];
  const reportDateFormat = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  const MAX_TELEMETRY_ENTRIES = 50;
  const TABLE_CHUNK_THRESHOLD = 100;
  const TABLE_CHUNK_SIZE = 50;
  const PRINT_UNLOCK_FALLBACK_MS = 120000;
  const SAFARI_POST_PRINT_ARM_DELAY_MS = 600;
  const MAX_EXPORT_BYTES = 25 * 1024 * 1024;
  let sharedMeasureCanvas = null;

  function getMeasureContext() {
    try {
      if (!sharedMeasureCanvas) {
        sharedMeasureCanvas = document.createElement('canvas');
        sharedMeasureCanvas.width = 1;
        sharedMeasureCanvas.height = 1;
      }
      return sharedMeasureCanvas.getContext('2d');
    } catch {
      return null;
    }
  }

  function isSafariWebKit() {
    if (typeof window.__cpForceSafariPrintMode === 'boolean') {
      return window.__cpForceSafariPrintMode;
    }
    const ua = String(navigator?.userAgent || '');
    if (!ua) return false;
    const isOtherBrowser = /(Chrome|Chromium|CriOS|Edg|EdgiOS|OPR|OPiOS|Firefox|FxiOS)/i.test(ua);
    const isIOSWebKit = /(iPad|iPhone|iPod)/i.test(ua) && /AppleWebKit/i.test(ua) && !isOtherBrowser;
    const isIPadDesktopUA = navigator?.platform === 'MacIntel' && Number(navigator?.maxTouchPoints || 0) > 1 && /AppleWebKit/i.test(ua) && !isOtherBrowser;
    const isDesktopSafari = /Safari/i.test(ua) && !isOtherBrowser;
    return isIOSWebKit || isIPadDesktopUA || isDesktopSafari;
  }

  function safeHtmlFilename(name) {
    const cleaned = String(name || 'report')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 140);
    return (cleaned || 'report') + '.html';
  }

  function downloadBlobFallback(blob, filename) {
    if (typeof cpSafeDownloadBlob === 'function') {
      return cpSafeDownloadBlob(blob, filename);
    }
    let url = '';
    let link = null;
    try {
      url = URL.createObjectURL(blob);
      link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      const capturedUrl = url;
      const capturedLink = link;
      setTimeout(() => {
        try { capturedLink.remove(); } catch {}
        try { URL.revokeObjectURL(capturedUrl); } catch {}
      }, 60000);
      return true;
    } catch {
      try { link?.remove(); } catch {}
      if (url) try { URL.revokeObjectURL(url); } catch {}
      return false;
    }
  }

  function recordTelemetry(entry) {
    try {
      const record = { ts: new Date().toISOString(), safari: isSafariWebKit(), ...entry };
      const list = Array.isArray(window.__cpExportTelemetry) ? window.__cpExportTelemetry : [];
      list.push(record);
      if (list.length > MAX_TELEMETRY_ENTRIES) list.splice(0, list.length - MAX_TELEMETRY_ENTRIES);
      window.__cpExportTelemetry = list;
      if (typeof CustomEvent === 'function') {
        window.dispatchEvent(new CustomEvent('cp:export-telemetry', { detail: record }));
      }
    } catch {
      // Telemetry must never interrupt user exports.
    }
  }

  function chunkTableBodies(container, chunkSize = TABLE_CHUNK_SIZE) {
    if (!container) return;
    for (const table of container.querySelectorAll('table.cp-exact-table, table.cp-pdf-table')) {
      const bodies = [...table.querySelectorAll(':scope > tbody')];
      if (bodies.length !== 1) continue;
      const rows = [...bodies[0].rows];
      if (rows.length <= TABLE_CHUNK_THRESHOLD) continue;
      const fragment = document.createDocumentFragment();
      for (let i = 0; i < rows.length; i += chunkSize) {
        const tbody = document.createElement('tbody');
        tbody.dataset.cpChunk = String(Math.floor(i / chunkSize) + 1);
        for (let j = i; j < Math.min(i + chunkSize, rows.length); j++) {
          tbody.appendChild(rows[j]);
        }
        fragment.appendChild(tbody);
      }
      bodies[0].replaceWith(fragment);
    }
  }

  function buildPageCssBody(layout, pageLabel) {
    const orientation = layout?.orientation === 'landscape' ? 'landscape' : 'portrait';
    const literalLabel = JSON.stringify(String(pageLabel || 'ChessPublisher').replace(/[\r\n\f]/g, ' '));
    const footer = layout?.pageNumbers !== false
      ? `@bottom-left { content: ${literalLabel}; font: 8pt Arial, sans-serif; } @bottom-right { content: counter(page) " / " counter(pages); font: 8pt Arial, sans-serif; }`
      : '@bottom-left { content: none; } @bottom-right { content: none; }';
    return 'size: A4 ' + orientation + '; margin: 11mm 12mm 15mm; ' + footer;
  }

  function formatReportDate(value) {
    if (!value) return '';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : reportDateFormat.format(date);
  }

  function startingTable(rows, options) {
    const labels = { ...fieldLabels, sno: 'No.', title: 'Title', name: 'Player', fed: 'Fed.', birth: 'Birth' };
    const columns = startingListExportColumns(options);
    const ageCategory = options.ageCategory ? cpStandingsAgeCategoryLookup() : null;
    if (ageCategory) { labels.ageCategory = 'Age cat.'; columns.push({key:'ageCategory'}); }
    return `<table class="cp-exact-table cp-pdf-table cp-pdf-starting"><thead><tr>${columns.map(({ key }) =>
      `<th scope="col" class="cp-pdf-${key}">${html(labels[key])}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((player, index) => `<tr>${columns.map(({ key }) =>
        `<td class="cp-pdf-${key}">${html(key === 'ageCategory' ? ageCategory(player) : startingListExportValue(player, index, key)) || '–'}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }

  function isPairingBye(result) {
    return isByeResult(result) || /^(?:BYE|0[.,]5 BYE)$/i.test(String(result || '').trim());
  }

  function pairingPlayer(row, side, options) {
    if (!row[side] && side === 'black') {
      // Administrative entries have no opponent and no writable game result.
      const label = isPairingBye(row.result) ? 'Bye' : '–';
      const code = row.result && row.result !== '-' && row.result !== 'BYE' ? row.result : '';
      return `<span class="cp-pdf-no-opponent">${label}</span>${code ? `<small class="cp-pdf-player-meta">${html(code)}</small>` : ''}`;
    }
    const title = options.title && row[side + 'Title'];
    const meta = [
      options.sno && row[side + 'SNo'] && `No. ${row[side + 'SNo']}`,
      options.points && row[side + 'Points'] !== '' && `Pts ${cpExactExportPoints(row[side + 'Points'])}`,
      options.rating && row[side + 'Rating'] && `Rtg ${row[side + 'Rating']}`,
      options.federation && String(row[side + 'Fed'] || '').toUpperCase(),
      options.fideId && row[side + 'FideId'] && `FIDE ${row[side + 'FideId']}`,
    ].filter(Boolean);
    return `<span class="cp-pdf-player-name">${title ? `<span class="cp-pdf-title-tag">${html(title)}</span> ` : ''}${html(row[side]) || '–'}</span>
      ${meta.length ? `<small class="cp-pdf-player-meta">${meta.map(item => `<span>${html(item)}</span>`).join('')}</small>` : ''}`;
  }

  function pairingResult(row) {
    if (!row.white || !row.black) return '';
    const result = cpResultVisualState(row.result);
    return result.className === 'result-empty'
      ? '<span class="cp-pdf-score-box" role="img" aria-label="Blank space for handwritten result"></span>'
      : html(result.text);
  }

  function pairingHeader(tournament, round, rows) {
    const settings = tournament.settings || {};
    const start = (tournament.schedule?.rows || []).find(row =>
      scheduleRoundNumberFromEvent(row.event) === Number(round))?.dateTime;
    const details = [
      ['Round start', formatReportDate(start)],
      ['Venue', [...new Set([settings.venue, settings.city].filter(Boolean))].join(', ')],
      ['Time control', settings.timeControl],
    ].filter(([, value]) => value);
    let games = 0;
    let recorded = 0;
    let byes = 0;
    let other = 0;
    for (const row of rows) {
      if (row.white && row.black) {
        games++;
        if (cpResultVisualState(row.result).className !== 'result-empty') recorded++;
      } else if (isPairingBye(row.result)) {
        byes++;
      } else {
        other++;
      }
    }
    return `<header class="cp-pdf-pairings-header">
      <div class="cp-pdf-pairings-heading">
        <div><p class="cp-pdf-tournament cp-exact-tournament">${html(data.currentTournament)}</p><h1 class="cp-exact-report-title">Pairings</h1></div>
        <div class="cp-pdf-round-card"><span>Round</span><strong>${html(round)}</strong></div>
      </div>
      ${details.length ? `<dl class="cp-pdf-round-details">${details.map(([label, value]) =>
        `<div><dt>${label}</dt><dd>${html(value)}</dd></div>`).join('')}</dl>` : ''}
      <div class="cp-pdf-round-summary">
        <span><strong>${games}</strong> ${games === 1 ? 'game' : 'games'}</span>
        <span><strong>${recorded}</strong> recorded</span>
        <span><strong>${games - recorded}</strong> pending</span>
        ${byes ? `<span><strong>${byes}</strong> ${byes === 1 ? 'bye' : 'byes'}</span>` : ''}
        ${other ? `<span><strong>${other}</strong> ${other === 1 ? 'other entry' : 'other entries'}</span>` : ''}
      </div>
    </header>`;
  }

  // Public notices use explicit, mirrored columns. Do not treat zero as missing.
  function pairingNoticeTable(rows, options) {
    const cols = [];
    const add = (label, cls, width, value) => cols.push({label, cls, width, value});
    const number = (row, side, suffix, format = String) => {
      if (!row[side]) return '';
      const value = row[side + suffix];
      return value == null || value === '' ? '–' : html(format(value));
    };
    const name = (row, side) => pairingPlayer(row, side, {...options, sno:false, rating:false, points:false});
    if (options.board) add('Bd.', 'cp-pdf-board', 6, row => html(row.board));
    if (options.sno) add('No.', 'cp-notice-sno', 5, row => number(row, 'white', 'SNo'));
    add('White', 'cp-pdf-white cp-notice-name', 0, row => name(row, 'white'));
    if (options.rating) add('Rtg', 'cp-notice-rating', 7.5, row => number(row, 'white', 'Rating'));
    if (options.points) add('Pts', 'cp-notice-points', 6, row => number(row, 'white', 'Points', cpExactExportPoints));
    add('Result', 'cp-pdf-result', 9, row => {
      if (!row.white || !row.black) return '';
      const result = cpResultVisualState(row.result);
      return result.className === 'result-empty' ? '–' : html(result.text);
    });
    if (options.points) add('Pts', 'cp-notice-points', 6, row => number(row, 'black', 'Points', cpExactExportPoints));
    if (options.rating) add('Rtg', 'cp-notice-rating', 7.5, row => number(row, 'black', 'Rating'));
    add('Black', 'cp-pdf-black cp-notice-name', 0, row => name(row, 'black'));
    if (options.sno) add('No.', 'cp-notice-sno', 5, row => number(row, 'black', 'SNo'));
    const nameWidth = (100 - cols.reduce((sum, col) => sum + col.width, 0)) / 2;
    return `<table class="cp-exact-table cp-pdf-table cp-pdf-pairings cp-pdf-player-notice"><colgroup>${cols.map(col => `<col style="width:${col.width || nameWidth}%">`).join('')}</colgroup><thead><tr>${cols.map(col => `<th scope="col" class="${col.cls}">${col.label}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${cols.map(col => `<td class="${col.cls}">${col.value(row)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }
  // Keep the ordinary public notice rows aligned without abbreviating names.
  // Use the physical A4 content width, not the zoomed/mobile preview width.
  function fitPairingNoticeNames(report, layout) {
    const table = report.querySelector('.cp-pdf-player-notice');
    if (!table) return;
    const ctx = getMeasureContext();
    if (!ctx) return;
    const contentWidth = ((layout.orientation === 'landscape' ? 297 : 210) - 24) * 96 / 25.4;
    const columns = [...table.querySelectorAll('colgroup col')];
    for (const name of table.querySelectorAll('td.cp-notice-name .cp-pdf-player-name')) {
      const col = columns[name.closest('td').cellIndex];
      const available = contentWidth * parseFloat(col.style.width) / 100 - 12;
      const style = getComputedStyle(name);
      const size = parseFloat(style.fontSize);
      if (!Number.isFinite(size) || available <= 0) continue;
      const measure = (text, s, fontSize) => {
        ctx.font = s.fontStyle + ' ' + s.fontWeight + ' ' + fontSize + 'px ' + s.fontFamily;
        return ctx.measureText(text).width;
      };
      let width = 0;
      for (const node of name.childNodes) {
        const s = node.nodeType === Node.ELEMENT_NODE ? getComputedStyle(node) : style;
        width += measure(node.textContent, s, parseFloat(s.fontSize));
      }
      const fitted = Math.floor(Math.min(size, size * available / Math.max(1, width)) * 10) / 10;
      // Exceptional names may wrap rather than be clipped or made illegible.
      if (fitted < 10) continue;
      name.style.fontSize = fitted + 'px';
      name.classList.add('cp-pdf-name-fit');
    }
  }

  function pairingTable(rows, options) {
    if (!options.arbiterResultSpace) return pairingNoticeTable(rows, options);
    return `<table class="cp-exact-table cp-pdf-table cp-pdf-pairings"><thead><tr>
      ${options.board ? '<th scope="col" class="cp-pdf-board">Board</th>' : ''}
      <th scope="col" class="cp-pdf-white"><span class="cp-pdf-piece"></span>White</th>
      <th scope="col" class="cp-pdf-result">Result</th>
      <th scope="col"><span class="cp-pdf-piece cp-pdf-piece-black"></span>Black</th>
      </tr></thead><tbody>${rows.map(row => `<tr>
        ${options.board ? `<td class="cp-pdf-board">${html(row.board)}</td>` : ''}
        <td class="cp-pdf-white">${pairingPlayer(row, 'white', options)}</td>
        <td class="cp-pdf-result">${pairingResult(row)}</td>
        <td class="cp-pdf-black">${pairingPlayer(row, 'black', options)}</td>
      </tr>`).join('')}</tbody></table>`;
  }

  function reportMarkup(kind, rows, options, round) {
    const tournament = getCurrentTournament();
    const settings = tournament.settings || {};
    if (kind === 'pairings') {
      const font = options.fontFamily !== pairingsExportDefaults().fontFamily
        ? ` style="font-family:${html(pairingsExportFontCss(options.fontFamily))}"` : '';
      return `<article class="cp-pdf-report cp-exact-report cp-print-unified${options.bold ? ' cp-pdf-bold' : ''}" lang="en"${font}>
        ${pairingHeader(tournament, round, rows)}
        ${pairingTable(rows, options)}
        ${options.signOff ? `<section class="cp-pdf-sign-off" aria-label="Arbiter sign-off">
          <h2>Arbiter sign-off</h2>
          <div class="cp-pdf-sign-off-fields"><span>Name</span><span>Signature</span><span>Date / time</span></div>
        </section>` : ''}
      </article>`;
    }
    const date = [...new Set([settings.startDate, settings.endDate].map(formatReportDate).filter(Boolean))].join(' – ');
    const meta = [Array.from(new Set([settings.city, settings.venue].filter(Boolean))).join(', '), date, settings.timeControl].filter(Boolean);
    return `<article class="cp-pdf-report cp-exact-report cp-print-unified" lang="en">
      <header class="cp-pdf-report-header">
        <p class="cp-pdf-tournament cp-exact-tournament">${html(data.currentTournament)}</p>
        <h1 class="cp-exact-report-title">Starting list</h1>
        <div class="cp-pdf-report-facts">
          <span class="cp-pdf-count">${rows.length} ${rows.length === 1 ? 'player' : 'players'}</span>
          ${meta.map(value => `<span>${html(value)}</span>`).join('')}
        </div>
      </header>
      ${startingTable(rows, options)}
    </article>`;
  }

  function prizeMarkup(result) {
    const ties = Array.isArray(result.tieList) ? result.tieList : [];
    const formatPlace = typeof cpFormatSpecialPrizePlace === 'function'
      ? cpFormatSpecialPrizePlace
      : p => p?.specialPrizeTied ? `${p.specialPrizePlace}=` : String(p?.specialPrizePlace ?? '');
    const formatRank = typeof cpFormatStandingRank === 'function'
      ? cpFormatStandingRank
      : p => p?.beta69Tied ? `${p.beta69FinalRank}=` : String(p?.beta69FinalRank ?? '');
    const formatPts = typeof cpExactExportPoints === 'function'
      ? cpExactExportPoints
      : v => Number(v || 0).toFixed(1);
    const formatNum = typeof cpExactExportNumber === 'function'
      ? cpExactExportNumber
      : v => String(v ?? '').replace(/,/g, '.');
    const tieLabel = typeof cpExactTieBreakLabel === 'function'
      ? cpExactTieBreakLabel
      : tb => String(tb || '');
    const tieHeaders = ties.map(tb => `<th scope="col" class="cp-pdf-tb">${html(tieLabel(tb))}</th>`).join('');
    return `<article class="cp-pdf-report cp-exact-report cp-print-unified cp-pdf-prizes" lang="en">
      <header class="cp-pdf-report-header">
        <p class="cp-pdf-tournament cp-exact-tournament">${html(data.currentTournament)}</p>
        <h1 class="cp-exact-report-title">Special prizes</h1>
        <div class="cp-pdf-report-facts"><span>Tournament year: ${html(result.year)}</span><span>Places per category: ${html(result.places)}</span></div>
      </header>
      ${result.groups.map(group=>`<section class="cp-pdf-prize-group">
        <h2>${html(group.name)}</h2>
        ${group.note ? `<p class="cp-pdf-prize-note" role="status">${html(group.note)}</p>` : ''}
        ${group.players.length ? `<table class="cp-exact-table cp-pdf-table cp-pdf-prize-table"><thead><tr>
          <th scope="col" class="cp-pdf-sno">Place</th><th scope="col" class="cp-pdf-rank">Rk</th><th scope="col" class="cp-pdf-name">Name</th>
          <th scope="col" class="cp-pdf-rating">Rtg</th><th scope="col" class="cp-pdf-fed">FED</th><th scope="col" class="cp-pdf-result">Pts</th>${tieHeaders}
        </tr></thead><tbody>${group.players.map(p=>`<tr>
          <td class="cp-pdf-sno">${html(formatPlace(p))}</td><td class="cp-pdf-rank">${html(formatRank(p))}</td><td class="cp-pdf-name">${html(p.name)}</td>
          <td class="cp-pdf-rating">${html(Number(p.rating)||0)}</td><td class="cp-pdf-fed">${html(p.fed)}</td>
          <td class="cp-pdf-result">${html(formatPts(p.score||0))}</td>${ties.map(tb=>`<td class="cp-pdf-tb">${html(formatNum(formatStandingTie(p,tb)))}</td>`).join('')}
        </tr>`).join('')}</tbody></table>`:'<p>No eligible players.</p>'}
      </section>`).join('') || '<p>No categories selected.</p>'}
    </article>`;
  }

  // Print preferences are local to the browser and never mutate a tournament.
  const layoutDefaults = { orientation: 'portrait', density: 'standard', pageNumbers: true };
  function readPrintLayout(kind) {
    try {
      const value = JSON.parse(localStorage.getItem('cp.print.layout.' + kind) || '{}');
      return {
        orientation: value.orientation === 'landscape' ? 'landscape' : 'portrait',
        density: ['compact','standard','large'].includes(value.density) ? value.density : 'standard',
        pageNumbers: value.pageNumbers !== false
      };
    } catch { return { ...layoutDefaults }; }
  }
  function savePrintLayout(kind, layout) {
    try { localStorage.setItem('cp.print.layout.' + kind, JSON.stringify(layout)); } catch {}
  }

  // Remember only user-facing controls, independently for each report/format.
  // Local browser preferences do not change tournament data or cloud revisions.
  function readPrintFields(key) {
    try {
      const value = JSON.parse(localStorage.getItem('cp.print.fields.' + key) || '{}');
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch { return {}; }
  }
  function savePrintFields(key, controls) {
    const fields = Object.fromEntries(controls.map(input =>
      [input.name, input.type === 'checkbox' ? input.checked : input.value]));
    try { localStorage.setItem('cp.print.fields.' + key, JSON.stringify(fields)); } catch {}
  }

  function buildStandalonePrintableHtml(markup, filename, pageLabel, layout = null) {
    const pageBody = buildPageCssBody(layout, pageLabel);
    const orientation = layout?.orientation === 'landscape' ? 'landscape' : 'portrait';
    const safeDensity = ['compact', 'standard', 'large'].includes(layout?.density) ? layout.density : 'standard';
    const pageWidth = orientation === 'landscape' ? '297mm' : '210mm';
    const safeTitle = html(filename || 'Chess-Publisher Report');
    const safeLabel = html(pageLabel || filename || 'Chess-Publisher');
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${safeTitle}</title>
<style>
  @page { ${pageBody} }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: #fff;
    color: #000;
    font: 11pt/1.15 Calibri, Arial, sans-serif;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .cp-standalone-toolbar {
    position: sticky;
    top: 0;
    z-index: 10;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 16px;
    background: #f1f5f9;
    border-bottom: 1px solid #cbd5e1;
    font: 13px/1.3 system-ui, -apple-system, sans-serif;
    color: #0f172a;
  }
  .cp-standalone-toolbar-actions { display: flex; gap: 8px; }
  .cp-standalone-btn {
    min-height: 36px;
    padding: 6px 14px;
    border-radius: 7px;
    border: 1px solid #cbd5e1;
    background: #fff;
    color: #0f172a;
    font: 600 13px/1 system-ui, -apple-system, sans-serif;
    cursor: pointer;
  }
  .cp-standalone-btn-primary {
    background: #175d9e;
    border-color: #175d9e;
    color: #fff;
  }
  .cp-standalone-sheet {
    margin: 0 auto;
    padding: 11mm 12mm 15mm;
    max-width: ${pageWidth};
    background: #fff;
  }
  .cp-print-layout {
    --cp-print-size: 11pt;
    --cp-print-meta-size: 9pt;
    --cp-print-row-padding: 2px;
    font-size: var(--cp-print-size);
    max-width: 100%;
  }
  .cp-print-layout[data-density="compact"] { --cp-print-size: 9pt; --cp-print-meta-size: 8pt; --cp-print-row-padding: 1px; }
  .cp-print-layout[data-density="large"] { --cp-print-size: 13pt; --cp-print-meta-size: 10pt; --cp-print-row-padding: 4px; }
  .cp-pdf-report, .cp-exact-report { color: #000; background: #fff; font: var(--cp-print-size, 11pt)/1.12 Calibri, Arial, sans-serif; text-align: left; }
  .cp-pdf-report-header, .cp-pdf-pairings-header { border: 0; padding: 0; margin: 0 0 12px; break-inside: avoid-page; break-after: avoid-page; }
  .cp-pdf-tournament, .cp-exact-tournament { color: #000; font: 400 9pt/1.2 Calibri, Arial, sans-serif; margin: 0 0 10px; white-space: normal; overflow-wrap: anywhere; }
  .cp-exact-report-title, h1 { color: #000; font: 700 12pt/1.2 Calibri, Arial, sans-serif; margin: 0 0 8px; }
  h2 { color: #000; font: 700 11pt/1.2 Calibri, Arial, sans-serif; margin: 10px 0 4px; break-after: avoid-page; }
  .cp-pdf-report-facts, .cp-pdf-round-details dt, .cp-pdf-round-details dd, .cp-pdf-round-summary, .cp-pdf-round-summary strong {
    color: #000; font-size: 9pt; font-weight: 400;
  }
  .cp-pdf-report-facts, .cp-pdf-round-details, .cp-pdf-round-summary { display: flex; flex-wrap: wrap; gap: 4px 16px; margin: 4px 0 0; }
  .cp-pdf-round-details dt { font-weight: 600; }
  .cp-pdf-round-details dd { margin: 0; }
  .cp-pdf-pairings-heading { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
  .cp-pdf-round-card { display: grid; place-items: center; flex: none; min-width: 46px; padding: 3px 8px; border: 1px solid #b7b7b7; background: #fff; color: #000; }
  .cp-pdf-round-card span { font-size: 9pt; font-weight: 700; }
  .cp-pdf-round-card strong { font-size: 15pt; line-height: 1.05; font-variant-numeric: tabular-nums; }
  .cp-pdf-table, .cp-exact-table, .design-player-table, .print-table {
    border-collapse: collapse; width: 100%; max-width: 100%; margin: 0; background: #fff;
    font-size: var(--cp-print-size, 11pt); line-height: 1.08;
  }
  .cp-pdf-table, .cp-pdf-pairings { table-layout: fixed; }
  .cp-standings-pdf-report .cp-exact-table, .cp-pdf-prize-table, .design-player-table { table-layout: auto; }
  th, td {
    box-sizing: border-box;
    border: 1px solid #b7b7b7;
    padding: var(--cp-print-row-padding, 2px) 4px;
    background: #fff;
    color: #000;
    text-align: left;
    vertical-align: middle;
    overflow-wrap: anywhere;
    font-variant-numeric: tabular-nums;
  }
  th { background: #f2f2f2; font-weight: 700; }
  thead { display: table-header-group; }
  tr { break-inside: avoid-page; page-break-inside: avoid; }
  .cp-pdf-sno, .cp-pdf-board { width: 8%; text-align: center; }
  .cp-pdf-rank, .cp-pdf-rating, .cp-pdf-fed, .cp-pdf-result, .cp-pdf-tb, .x-num, .x-center, .x-sno, .x-rating, .x-fed, .x-points {
    white-space: nowrap; text-align: center;
  }
  .cp-pdf-prize-table .cp-pdf-sno, .cp-pdf-prize-table .cp-pdf-rank, .cp-pdf-prize-table .cp-pdf-rating, .cp-pdf-prize-table .cp-pdf-fed, .cp-pdf-prize-table .cp-pdf-result, .cp-pdf-prize-table .cp-pdf-tb {
    width: auto;
  }
  .cp-pdf-player-notice th, .cp-pdf-player-notice td { width: auto; padding-inline: 3px; line-height: 1.18; }
  .cp-pdf-player-notice .cp-notice-name { text-align: left; overflow-wrap: anywhere; }
  .cp-pdf-player-notice .cp-pdf-board, .cp-pdf-player-notice .cp-notice-name .cp-pdf-player-name { font-weight: 700; }
  .cp-pdf-player-notice .cp-pdf-name-fit { display: block; white-space: nowrap; overflow-wrap: normal; }
  .cp-pdf-player-meta { display: flex; flex-wrap: wrap; gap: 1px 5px; margin-top: 1px; font-size: var(--cp-print-meta-size, 9pt); color: #000; }
  .cp-pdf-piece { display: none; }
  .cp-pdf-no-opponent { font-style: italic; }
  .cp-pdf-score-box { display: inline-block; width: min(100%, 23mm); height: 5mm; border: 1px solid #888; background: #fff; vertical-align: middle; }
  .cp-pdf-sign-off { margin-top: 15px; border: 1px solid #aebfc9; padding: 9px 13px 10px; break-inside: avoid-page; break-before: avoid-page; }
  .cp-pdf-sign-off h2 { margin: 0; font: 700 11pt/1.3 Calibri, Arial, sans-serif; }
  .cp-pdf-sign-off-fields { display: grid; grid-template-columns: 2fr 2fr 1fr; gap: 15px; }
  .cp-pdf-sign-off-fields span { border-top: 1px solid #7e929e; margin-top: 21px; padding-top: 3px; font-size: 9pt; color: #000; }
  .cp-pdf-bold .cp-pdf-table td, .cp-pdf-bold .cp-pdf-table th, .cp-pdf-bold .cp-pdf-player-name, .cp-pdf-bold .cp-pdf-title-tag { font-weight: 700; }
  .cp-pdf-prize-group { margin: 0 0 12px; break-inside: auto; }
  .cp-pdf-prize-note { margin: 0 0 4px; font: 9pt/1.25 Calibri, Arial, sans-serif; background: #fffbeb; border: 1px solid #fcd34d; color: #78350f; padding: 4px 6px; break-after: avoid-page; }
  .cp-legacy-print-document { max-width: 100%; overflow-wrap: anywhere; }
  .cp-legacy-print-document .design-hero { padding: 8px 0; border-bottom: 1px solid #999; margin-bottom: 10px; }
  .cp-legacy-print-document .design-hero-title { font-size: 14pt; font-weight: 700; }
  .cp-legacy-print-document .design-hero-sub { font-size: 11pt; }
  .cp-legacy-print-document .design-badges { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
  .cp-legacy-print-document .design-badge { border: 1px solid #bbb; border-radius: 10px; padding: 2px 7px; font-size: 9pt; }
  .cp-legacy-print-document .print-kv { display: grid; grid-template-columns: minmax(0, 34%) minmax(0, 1fr); gap: 4px 8px; }
  .cp-legacy-print-document .print-kv > div { min-width: 0; overflow-wrap: anywhere; }
  .cp-legacy-print-document .design-section-title { font-size: 12pt; font-weight: 700; border-bottom: 1px solid #aaa; margin: 12px 0 6px; padding-bottom: 3px; break-after: avoid-page; }
  .cp-legacy-print-document .print-pre { white-space: pre-wrap; overflow-wrap: anywhere; }
  .final-txt-pre { font: var(--cp-txt-font, 9pt)/1.25 "Courier New", Consolas, monospace; margin: 0; white-space: pre; tab-size: 4; }
  .final-txt-pre.cp-txt-wrap { white-space: pre-wrap; overflow-wrap: anywhere; }
  @media screen {
    body { background: #e2e8f0; }
    .cp-standalone-sheet { margin: 16px auto; box-shadow: 0 2px 14px rgba(15, 23, 42, 0.14); }
  }
  @media print {
    .cp-standalone-toolbar { display: none !important; }
    html, body { background: #fff !important; margin: 0 !important; padding: 0 !important; }
    .cp-standalone-sheet { margin: 0 !important; padding: 0 !important; max-width: none !important; box-shadow: none !important; }
  }
</style>
</head>
<body>
  <div class="cp-standalone-toolbar">
    <span><strong>${safeLabel}</strong> — Choose &ldquo;Save as PDF&rdquo; or a printer in the print dialog.</span>
    <div class="cp-standalone-toolbar-actions">
      <button type="button" class="cp-standalone-btn cp-standalone-btn-primary" onclick="window.print()">Print / Save as PDF</button>
      <button type="button" class="cp-standalone-btn" onclick="window.close()">Close</button>
    </div>
  </div>
  <main class="cp-standalone-sheet" data-density="${safeDensity}">${markup}</main>
</body>
</html>`;
  }

  function openStandalonePrintView(markup, filename, pageLabel, layout = null) {
    let viewWin = null;
    try {
      viewWin = window.open('', '_blank');
    } catch {
      return false;
    }
    if (!viewWin || !viewWin.document) return false;
    try {
      const doc = viewWin.document;
      doc.open();
      doc.write(buildStandalonePrintableHtml(markup, filename, pageLabel, layout));
      doc.close();
      try { viewWin.opener = null; } catch {}
      try { viewWin.focus(); } catch {}
      recordTelemetry({ action: 'print', status: 'opened-standalone', label: filename, mode: 'standalone-printable-page' });
      return true;
    } catch (error) {
      try { if (!viewWin.closed) viewWin.close(); } catch {}
      recordTelemetry({ action: 'print', status: 'error', label: filename, mode: 'standalone-printable-page', error: error?.message || String(error) });
      return false;
    }
  }

  function printReport(markup, filename, pageLabel, layout = null, hooks = {}) {
    const safari = isSafariWebKit();
    const mode = safari ? 'safari-inline-print' : 'standard-inline';
    const root = document.getElementById('screenPrintReport');
    const pageStyle = document.documentElement.style;
    const pageLabelKey = '--cp-pdf-page-label';
    const previousPageLabel = pageStyle.getPropertyValue(pageLabelKey);
    const previousPagePriority = pageStyle.getPropertyPriority(pageLabelKey);
    const previousPageRule = document.getElementById('cpActivePrintPage');
    const pageRule = layout ? document.createElement('style') : null;
    const originalTitle = document.title;
    const previousMarkup = [...root.childNodes];
    let restored = false;
    let fallbackTimer = null;
    let armTimer = null;
    const removeSafariFallbackListeners = () => {
      window.removeEventListener('focus', restore);
      window.removeEventListener('pointerdown', restore);
      window.removeEventListener('keydown', restore);
    };
    const restore = () => {
      if (restored) return;
      restored = true;
      if (fallbackTimer !== null) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      if (armTimer !== null) {
        clearTimeout(armTimer);
        armTimer = null;
      }
      window.removeEventListener('afterprint', restore);
      removeSafariFallbackListeners();
      document.documentElement.classList.remove('cp-printing-active');
      document.body.classList.remove('cp-printing-active');
      root.replaceChildren(...previousMarkup);
      document.title = originalTitle;
      if (previousPageLabel) pageStyle.setProperty(pageLabelKey, previousPageLabel, previousPagePriority);
      else pageStyle.removeProperty(pageLabelKey);
      pageRule?.remove();
      hooks.onDone?.();
    };
    hooks.onBeforeInlinePrint?.();
    try { document.activeElement?.blur?.(); } catch {}
    root.innerHTML = markup;
    document.title = filename;
    document.documentElement.classList.add('cp-printing-active');
    document.body.classList.add('cp-printing-active');
    if (pageLabel) pageStyle.setProperty(pageLabelKey, JSON.stringify(String(pageLabel).replace(/[\r\n\f]/g, ' ')));
    if (pageRule) {
      // Only fixed, allowlisted values and JSON-quoted page label are used to construct CSS.
      const pageBody = buildPageCssBody(layout, pageLabel);
      pageRule.id = 'cpActivePrintPage';
      // Chromium can emit an initial default portrait page when only a child
      // uses a named landscape page. Make the whole print document consistent.
      pageRule.textContent = '@media print { @page { ' + pageBody + ' } @page cp-tournament-report { ' + pageBody + ' } html, body, #screenPrintReport, #screenPrintReport > .cp-print-layout { page: auto !important; } }';
      if (previousPageRule) previousPageRule.remove();
      document.head.append(pageRule);
    }
    void root.offsetHeight;
    window.addEventListener('afterprint', restore, { once: true });
    if (safari) {
      // Some Safari/WebKit versions omit afterprint when canceling or finishing Print.
      // Arm post-sheet recovery only after the native print UI has had time to take focus.
      armTimer = setTimeout(() => {
        armTimer = null;
        if (restored) return;
        window.addEventListener('focus', restore, { once: true });
        window.addEventListener('pointerdown', restore, { once: true });
        window.addEventListener('keydown', restore, { once: true });
      }, SAFARI_POST_PRINT_ARM_DELAY_MS);
    }
    fallbackTimer = setTimeout(restore, PRINT_UNLOCK_FALLBACK_MS);
    try {
      recordTelemetry({ action: 'print', status: 'started', label: filename, mode });
      window.print();
      recordTelemetry({ action: 'print', status: 'completed', label: filename, mode });
      return restore;
    } catch (error) {
      restore();
      recordTelemetry({ action: 'print', status: 'error', label: filename, mode, error: error?.message || String(error) });
      throw error;
    }
  }

  function openExport(kind, format = 'pdf', suppliedText = null) {
    if (document.getElementById('cpPdfDialog')) return;
    const isPlayers = kind === 'players';
    const isPairings = kind === 'pairings';
    const isStandings = kind === 'standings';
    const isPrizes = kind === 'prizes';
    const isParticipants = kind === 'participants';
    const isDocument = ['general','program','regulations','participants'].includes(kind);
    const noSettings = isStandings || isPrizes || isDocument;
    const isTxt = format === 'txt';
    const round = isPairings ? getSelectedPairingRoundNumber() : null;
    const rows = noSettings ? getCurrentTournament().players
      : isPlayers ? startingListExportPlayers() : buildLivePairingsRows();
    const heading = reportTitles[kind];
    if ((!isDocument || isParticipants) && !rows.length) {
      appAlert(isPairings ? 'There are no pairings for the selected round.'
        : 'There are no players to export.', heading, 'warning');
      return;
    }

    const preferenceKey = kind + (isTxt ? '.txt' : '');
    const savedLayout = readPrintLayout(preferenceKey);
    const saved = noSettings ? {} : isPlayers ? {...getStartingListExportOptions(),ageCategory:false} : getPairingsExportOptions();
    const defaults = noSettings ? {} : isPlayers ? startingListExportDefaults() : { ...pairingsExportDefaults(), signOff: false, ...(!isTxt ? { board:true, sno:true, rating:true, points:true, arbiterResultSpace:false } : {}) };
    const presets = noSettings ? [] : isTxt ? [
      ['public', 'Public', defaults],
      ['arbiter', 'Arbiter result sheet', { ...defaults, resultMode: 'boxes' }],
      ['detailed', 'Detailed', {
        ...defaults, federation: true, rating: true, fideId: true, resultMode: 'current',
      }],
      ['minimal', 'Minimal', { ...defaults, sno: false, title: false, points: false }],
    ] : [
      ['standard', isPairings ? 'Player notice' : 'Standard', defaults],
      ['compact', 'Compact', {
        ...defaults, title: false, ...(isPlayers ? { federation: false } : { sno: false, points: false }),
      }],
      ['fide', 'FIDE details', {
        ...defaults, fideId: true, ...(isPlayers ? { gender: true, birth: true } : { federation: true, rating: true }),
      }],
    ];
    if (isPairings && !isTxt) presets.splice(1, 0, ['arbiter', 'Arbiter sheet', { ...defaults, signOff: true, arbiterResultSpace: true }]);
    const keys = isPlayers ? ['sno', 'title', 'rating', 'federation', 'fideId', 'gender', 'birth']
      : ['board', 'sno', 'title', 'points', 'rating', 'federation', 'fideId'];
    if (isPairings && !isTxt) keys.push('bold', 'signOff', 'arbiterResultSpace');
    const fonts = ['Calibri', 'Arial', 'Segoe UI', 'Tahoma', 'Verdana', 'Times New Roman'];
    const trigger = document.activeElement;
    const d = document.createElement('dialog');
    d.id = 'cpPdfDialog';
    d.className = 'cp-pdf-dialog';
    d.lang = 'en';
    d.setAttribute('aria-labelledby', 'cpPdfTitle');
    d.innerHTML = `
      <header class="cp-pdf-dialog-head">
        <div><p>${isTxt ? 'Export TXT' : 'Export PDF'}</p><h2 id="cpPdfTitle" tabindex="-1" autofocus>${heading}</h2></div>
        <button type="button" class="cp-pdf-close" data-close aria-label="Close">×</button>
      </header>
      <div class="cp-pdf-phone-tabs" role="group" aria-label="Report workspace">
        <button type="button" data-phone-panel="settings" aria-pressed="false">Settings</button>
        <button type="button" data-phone-panel="preview" aria-pressed="true">Preview</button>
      </div>
      <div class="cp-pdf-layout" data-phone-panel-active="preview">
        ${`<aside class="cp-pdf-settings">
          ${`<fieldset class="cp-print-layout-controls"><legend>Page layout</legend>
            <label class="cp-pdf-select">Orientation<select data-layout="orientation" aria-label="Orientation"><option value="portrait">A4 portrait</option><option value="landscape">A4 landscape</option></select></label>
            <label class="cp-pdf-select">Text size<select data-layout="density" aria-label="Text size"><option value="compact">Compact · 9 pt</option><option value="standard">Standard · 11 pt</option><option value="large">Large · 13 pt</option></select></label>
            <label class="cp-pdf-page-numbers"><input type="checkbox" data-layout="pageNumbers" aria-label="Page numbers"> Page numbers</label>
          </fieldset>`}
          ${(isStandings || isPlayers || isParticipants) ? `<fieldset><legend>Report fields</legend><div class="cp-pdf-fields"><label><input type="checkbox" name="ageCategory"> Age category</label></div><p class="cp-age-category-help">Uses the tournament year and configured Special Prizes age groups. Unknown birth years are marked.</p></fieldset>` : ''}
          ${noSettings ? '' : `
          <fieldset><legend>Preset</legend>
            <div class="cp-pdf-presets">${presets.map(([key, label]) =>
              `<button type="button" data-preset="${key}" aria-pressed="false">${label}</button>`).join('')}</div>
          </fieldset>
          <details class="cp-pdf-details"><summary>Customize fields</summary>
            <div class="cp-pdf-fields">${keys.map(key =>
              `<label><input type="checkbox" name="${key}">${fieldLabels[key]}</label>`).join('')}</div>
            ${isTxt ? `<label class="cp-pdf-select">Result area
              <select name="resultMode">${txtResultModes.map(([value, label]) =>
                `<option value="${value}">${label}</option>`).join('')}</select></label>` : ''}
            ${isPlayers || isTxt ? '' : `<label class="cp-pdf-select">Font
              <select name="fontFamily">${fonts.map(font =>
                `<option value="${font}">${font === 'Calibri' ? 'Default for PDF' : font}</option>`).join('')}</select></label>`}
          </details>`}
        </aside>`}
        <section class="cp-pdf-preview" aria-label="Document preview">
          <div class="cp-pdf-preview-label"><strong>Preview</strong>
            <div><span data-paper-label>${isTxt ? 'Fixed-width TXT' : 'A4 · Portrait'}</span>
            <button type="button" data-zoom aria-pressed="false" aria-label="Actual size">100%</button></div></div>
          <div class="cp-pdf-preview-scroll" tabindex="0" aria-label="Report content"><div class="cp-pdf-paper${isTxt ? ' cp-txt-paper' : ''}"></div></div>
        </section>
      </div>
      <div class="cp-pdf-error" data-export-error role="alert" hidden></div>
      <footer class="cp-pdf-dialog-foot">
        ${isTxt ? '' : '<p>Choose “Save as PDF” in the print dialog.</p>'}
        <div class="cp-pdf-dialog-actions"><button type="button" data-close>Cancel</button>
        ${isTxt ? '<button type="button" data-print>Print TXT</button><button type="button" data-export data-primary>Export TXT</button>'
          : '<button type="button" data-export-html>Save HTML</button><button type="button" data-print data-primary>Print / Save PDF</button>'}</div>
      </footer>`;
    const controls = [...d.querySelectorAll('[name]')];
    const layoutControls = [...d.querySelectorAll('[data-layout]')];
    const readLayout = () => ({
      ...savedLayout,
      ...Object.fromEntries(layoutControls.map(input => [input.dataset.layout, input.type === 'checkbox' ? input.checked : input.value]))
    });
    layoutControls.forEach(input => {
      if (input.type === 'checkbox') input.checked = savedLayout[input.dataset.layout];
      else input.value = savedLayout[input.dataset.layout];
    });
    const paper = d.querySelector('.cp-pdf-paper');
    const preview = d.querySelector('.cp-pdf-preview-scroll');
    const zoomButton = d.querySelector('[data-zoom]');
    const phoneLayout = d.querySelector('.cp-pdf-layout');
    d.querySelectorAll('[data-phone-panel]').forEach(button => {
      button.addEventListener('click', () => {
        phoneLayout.dataset.phonePanelActive = button.dataset.phonePanel;
        d.querySelectorAll('[data-phone-panel]').forEach(control => {
          control.setAttribute('aria-pressed', String(control === button));
        });
        if (button.dataset.phonePanel === 'preview') requestAnimationFrame(fitPaper);
      });
    });
    const fitPaper = () => {
      if (!paper.offsetWidth || preview.clientWidth <= 24) return;
      const rawZoom = (preview.clientWidth - 24) / paper.offsetWidth;
      const zoom = Math.max(0.25, Math.min(1, rawZoom));
      paper.style.zoom = zoomButton.getAttribute('aria-pressed') === 'true' ? 1 : zoom;
    };
    const txtPreview = isTxt ? document.createElement('pre') : null;
    // Fit fixed-width data to printable width without cutting off columns.
    // Very long lines may wrap rather than becoming illegibly small.
    const txtFontPoints = (text, layout) => {
      const preferred = {compact:9,standard:11,large:13}[layout.density] || 11;
      const available = ((layout.orientation === 'landscape' ? 297 : 210) - 24) * 96 / 25.4 - 4;
      const ctx = getMeasureContext();
      if (!ctx) return { points: preferred, wrap: false };
      ctx.font = preferred + 'pt "Courier New", monospace';
      const longest = String(text).split(/\r?\n/).reduce((max,line)=>Math.max(max,ctx.measureText(line.replace(/\t/g,'    ')).width),0);
      const fit = Math.floor(Math.min(preferred,preferred*available/Math.max(1,longest))*10)/10;
      return { points: Math.max(6,fit), wrap: fit < 6 };
    };
    if (txtPreview) paper.append(txtPreview);
    const buildText = suppliedText !== null ? () => suppliedText : isStandings
      ? options => cpBeta69.buildFixedText(refreshFinalStandings(), getLanguage() === 'bg', options)
      : isPrizes ? () => buildSpecialPrizesText() : isParticipants ? options => cpBuildParticipantsExportText(options) : buildPairingsReadableText;
    const read = () => ({
      ...saved,
      ...Object.fromEntries(controls.map(input => [input.name, input.type === 'checkbox' ? input.checked : input.value])),
    });
    const write = options => controls.forEach(input => {
      if (input.type === 'checkbox') input.checked = Boolean(options[input.name]);
      else {
        input.value = options[input.name];
        if (input.selectedIndex < 0) input.value = defaults[input.name];
        if (input.selectedIndex < 0) input.selectedIndex = 0;
      }
    });
    const draw = () => {
      const options = read();
      for (const [key, , preset] of presets) {
        const matches = controls.filter(input=>input.name!=='ageCategory').every(input => options[input.name] === preset[input.name]);
        d.querySelector(`[data-preset="${key}"]`).setAttribute('aria-pressed', String(matches));
      }
      if (txtPreview) {
        txtPreview.textContent = withExportLanguage(() => buildText(options));
        const layout = readLayout();
        paper.dataset.orientation = layout.orientation;
        txtPreview.dataset.density = layout.density;
        const fit = txtFontPoints(txtPreview.textContent,layout);
        txtPreview.style.fontSize = fit.points+'pt';
        txtPreview.classList.toggle('cp-txt-wrap',fit.wrap);
        d.querySelector('[data-paper-label]').title = fit.wrap ? 'Very wide lines wrap to avoid clipping. Choose landscape for more space.' : '';
        d.querySelector('[data-paper-label]').textContent = 'TXT · A4 ' + (layout.orientation === 'landscape' ? 'landscape' : 'portrait');
        fitPaper();
      } else if (isStandings) {
        paper.innerHTML = withExportLanguage(() => buildPrintReport('standings', options));
        paper.firstElementChild.classList.add('cp-standings-pdf-report');
      } else if (isPrizes) {
        paper.innerHTML = prizeMarkup(calculateSpecialPrizeGroups());
      } else if (isDocument) {
        paper.innerHTML = withExportLanguage(() => buildPrintReport(kind));
        paper.firstElementChild.classList.add('cp-legacy-print-document');
      } else {
        paper.innerHTML = reportMarkup(kind, rows, options, round);
      }
      if (!isTxt) {
        chunkTableBodies(paper);
        const layout = readLayout();
        const report = paper.firstElementChild;
        paper.dataset.orientation = layout.orientation;
        report.classList.add('cp-print-layout');
        report.dataset.density = layout.density;
        report.dataset.orientation = layout.orientation;
        if (isPairings) fitPairingNoticeNames(report, layout);
        d.querySelector('[data-paper-label]').textContent = 'A4 · ' + (layout.orientation === 'landscape' ? 'Landscape' : 'Portrait');
        fitPaper();
      }
    };
    const resize = new ResizeObserver(fitPaper);
    const errorBox = d.querySelector('[data-export-error]');
    const showExportError = message => {
      if (!errorBox) return;
      errorBox.textContent = String(message || 'Export failed. Please try again.');
      errorBox.hidden = false;
    };
    const clearExportError = () => {
      if (!errorBox) return;
      errorBox.textContent = '';
      errorBox.hidden = true;
    };
    const actionButtons = () => [...d.querySelectorAll('[data-print], [data-export], [data-export-html]')];
    let activePrintRestore = null;
    let exportInFlight = false;
    let suspendedForPrint = false;
    let nativeBeforePrintCleanup = null;
    const setBusy = busy => {
      exportInFlight = busy;
      window.__cpPdfPrintInFlight = busy;
      for (const btn of actionButtons()) btn.disabled = busy;
    };
    const currentPrintPayload = () => {
      const reportName = isStandings ? 'Final Standings' : heading;
      const filename = `${data.currentTournament} - ${reportName}${isPairings ? ` - Round ${round}` : ''}`;
      const layout = readLayout();
      if (txtPreview) {
        const safeDensity = ['compact', 'standard', 'large'].includes(layout.density) ? layout.density : 'standard';
        const fit = txtFontPoints(txtPreview.textContent, layout);
        return {
          markup: `<div class="print-doc final-txt-print cp-print-layout" data-density="${safeDensity}"><pre class="final-txt-pre${fit.wrap ? ' cp-txt-wrap' : ''}" style="--cp-txt-font:${fit.points}pt">${html(txtPreview.textContent)}</pre></div>`,
          filename,
          pageLabel: `${data.currentTournament} · ${reportName}`,
          layout,
        };
      }
      return {
        markup: paper.innerHTML,
        filename,
        pageLabel: isPairings ? `${data.currentTournament} · Round ${round}` : `${data.currentTournament} · ${heading}`,
        layout,
      };
    };
    // Support native Cmd+P / Safari File → Print while the export preview dialog is open.
    const handleNativeBeforePrint = () => {
      if (exportInFlight || !d.open) return;
      const root = document.getElementById('screenPrintReport');
      if (!root) return;
      const payload = currentPrintPayload();
      const previousMarkup = [...root.childNodes];
      const previousPageRule = document.getElementById('cpActivePrintPage');
      const originalTitle = document.title;
      const pageStyle = document.documentElement.style;
      const pageLabelKey = '--cp-pdf-page-label';
      const previousPageLabel = pageStyle.getPropertyValue(pageLabelKey);
      const previousPagePriority = pageStyle.getPropertyPriority(pageLabelKey);
      const pageRule = document.createElement('style');
      root.innerHTML = payload.markup;
      document.title = payload.filename;
      document.documentElement.classList.add('cp-printing-active');
      document.body.classList.add('cp-printing-active');
      if (payload.pageLabel) pageStyle.setProperty(pageLabelKey, JSON.stringify(String(payload.pageLabel).replace(/[\r\n\f]/g, ' ')));
      const pageBody = buildPageCssBody(payload.layout, payload.pageLabel);
      pageRule.id = 'cpActivePrintPage';
      pageRule.textContent = '@media print { @page { ' + pageBody + ' } @page cp-tournament-report { ' + pageBody + ' } html, body, #screenPrintReport, #screenPrintReport > .cp-print-layout { page: auto !important; } }';
      if (previousPageRule) previousPageRule.remove();
      document.head.append(pageRule);
      let cleaned = false;
      const cleanNative = () => {
        if (cleaned) return;
        cleaned = true;
        window.removeEventListener('afterprint', cleanNative);
        document.documentElement.classList.remove('cp-printing-active');
        document.body.classList.remove('cp-printing-active');
        root.replaceChildren(...previousMarkup);
        document.title = originalTitle;
        if (previousPageLabel) pageStyle.setProperty(pageLabelKey, previousPageLabel, previousPagePriority);
        else pageStyle.removeProperty(pageLabelKey);
        pageRule.remove();
        nativeBeforePrintCleanup = null;
      };
      nativeBeforePrintCleanup = cleanNative;
      window.addEventListener('afterprint', cleanNative, { once: true });
    };
    window.addEventListener('beforeprint', handleNativeBeforePrint);
    const finishPrintSession = () => {
      if (suspendedForPrint) {
        suspendedForPrint = false;
        try {
          if (d.isConnected && !d.open) d.showModal();
        } catch {}
        fitPaper();
      }
      try { resize.observe(preview); } catch {}
      setBusy(false);
    };
    const rememberFields = () => savePrintFields(preferenceKey, controls);
    d.addEventListener('change', event => {
      if (controls.includes(event.target)) rememberFields();
      if (layoutControls.includes(event.target)) savePrintLayout(preferenceKey, readLayout());
      draw();
    });
    d.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.hasAttribute('data-close')) d.close();
      if (button === zoomButton) {
        zoomButton.setAttribute('aria-pressed', String(zoomButton.getAttribute('aria-pressed') !== 'true'));
        fitPaper();
      }
      const preset = presets.find(([key]) => key === button.dataset.preset);
      if (preset) {
        write({...preset[2],ageCategory:read().ageCategory});
        rememberFields();
        draw();
      }
      if (button.hasAttribute('data-export')) {
        if (exportInFlight || window.__cpPdfPrintInFlight) {
          recordTelemetry({ action: 'download', status: 'blocked-reentrant', label: kind });
          return;
        }
        clearExportError();
        const bytes = new Blob(['\uFEFF', txtPreview.textContent], { type: 'text/plain;charset=utf-8' }).size;
        if (bytes > MAX_EXPORT_BYTES) {
          const message = 'This TXT export exceeds the safe browser limit (25 MB).';
          showExportError(message);
          recordTelemetry({ action: 'download', status: 'error', label: kind, bytes, error: message });
          return;
        }
        try {
          setBusy(true);
          if (isPairings) savePairingsExportOptions(read());
          exportTextFile(txtPreview.textContent, isStandings ? 'Standings' : isPrizes ? 'Special_Prizes' : isDocument ? heading.replace(/ /g,'_') : `Pairings_R${round || ''}`);
          recordTelemetry({ action: 'download', status: 'completed', label: kind, bytes });
          setBusy(false);
          d.close();
        } catch (error) {
          setBusy(false);
          const message = 'Could not export TXT file: ' + (error?.message || String(error));
          showExportError(message);
          recordTelemetry({ action: 'download', status: 'error', label: kind, error: error?.message || String(error) });
        }
      }
      if (button.hasAttribute('data-export-html')) {
        if (exportInFlight || window.__cpPdfPrintInFlight) {
          recordTelemetry({ action: 'download', status: 'blocked-reentrant', label: kind + '-html' });
          return;
        }
        clearExportError();
        try {
          const payload = currentPrintPayload();
          const htmlDoc = buildStandalonePrintableHtml(payload.markup, payload.filename, payload.pageLabel, payload.layout);
          const blob = new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
          if (blob.size > MAX_EXPORT_BYTES) {
            const message = 'This HTML export exceeds the safe browser limit (25 MB).';
            showExportError(message);
            recordTelemetry({ action: 'download', status: 'error', label: kind + '-html', bytes: blob.size, error: message });
            return;
          }
          setBusy(true);
          const ok = downloadBlobFallback(blob, safeHtmlFilename(payload.filename));
          if (!ok) {
            showExportError('Could not download the printable HTML file. Try Print / Save PDF instead.');
          } else {
            recordTelemetry({ action: 'download', status: 'completed', label: kind + '-html', bytes: blob.size });
          }
          setBusy(false);
        } catch (error) {
          setBusy(false);
          const message = 'Could not save printable HTML: ' + (error?.message || String(error));
          showExportError(message);
          recordTelemetry({ action: 'download', status: 'error', label: kind + '-html', error: error?.message || String(error) });
        }
      }
      if (button.hasAttribute('data-print')) {
        if (exportInFlight || window.__cpPdfPrintInFlight) {
          recordTelemetry({ action: 'print', status: 'blocked-reentrant', label: kind });
          return;
        }
        clearExportError();
        nativeBeforePrintCleanup?.();
        activePrintRestore?.();
        activePrintRestore = null;
        setBusy(true);
        resize.disconnect();
        const reportName = isStandings ? 'Final Standings' : heading;
        const filename = `${data.currentTournament} - ${reportName}${isPairings ? ` - Round ${round}` : ''}`;
        const printHooks = {
          onBeforeInlinePrint: () => {
            if (isSafariWebKit() && d.open) {
              suspendedForPrint = true;
              paper.style.zoom = '';
              try { d.close(); } catch {}
            }
          },
          onDone: finishPrintSession,
        };
        try {
          if (txtPreview) {
            const layout = readLayout();
            savePrintLayout(kind+'.txt',layout);
            const safeDensity = ['compact','standard','large'].includes(layout.density) ? layout.density : 'standard';
            const fit = txtFontPoints(txtPreview.textContent,layout);
            activePrintRestore = printReport(`<div class="print-doc final-txt-print cp-print-layout" data-density="${safeDensity}"><pre class="final-txt-pre${fit.wrap ? ' cp-txt-wrap' : ''}" style="--cp-txt-font:${fit.points}pt">${html(txtPreview.textContent)}</pre></div>`, filename, `${data.currentTournament} · ${reportName}`, layout, printHooks);
          } else {
            const options = read();
            if (isStandings) { try { saveAll(); } catch {} }
            else if (isPlayers) { const {ageCategory,...startingOptions}=options; try { saveStartingListExportOptions(startingOptions); } catch {} }
            else if (isPairings) { try { savePairingsExportOptions(options); } catch {} }
            const pageLabel = isPairings ? `${data.currentTournament} · Round ${round}` : `${data.currentTournament} · ${heading}`;
            const layout = readLayout();
            savePrintLayout(kind, layout);
            activePrintRestore = printReport(paper.innerHTML, filename, pageLabel, layout, printHooks);
          }
        } catch (error) {
          finishPrintSession();
          const detail = error?.message || String(error);
          const message = isTxt
            ? 'Could not open the print dialog: ' + detail + ' Use Export TXT instead.'
            : 'Could not open the print / Save as PDF dialog: ' + detail + ' Use Save HTML to download a printable copy and open it in Safari to print or Save as PDF.';
          showExportError(message);
          recordTelemetry({ action: 'print', status: 'error', label: filename, error: detail });
        }
      }
    });
    d.addEventListener('close', () => {
      if (suspendedForPrint) return;
      window.removeEventListener('beforeprint', handleNativeBeforePrint);
      nativeBeforePrintCleanup?.();
      activePrintRestore?.();
      activePrintRestore = null;
      setBusy(false);
      resize.disconnect();
      d.remove();
      trigger?.focus();
    });
    // Public notice is the default; preserve an explicitly saved arbiter
    // sign-off preference and use it to migrate older arbiter print settings.
    const initialFields = isPairings && !isTxt ? {...defaults, ...saved, board:true, sno:true, rating:true, points:true,
      arbiterResultSpace:Boolean(saved.arbiterResultSpace ?? saved.signOff)} : saved;
    const rememberedFields = readPrintFields(preferenceKey);
    // Restore only controls present in this dialog; validate types and selects.
    for (const input of controls) {
      const value = rememberedFields[input.name];
      if (input.type === 'checkbox' ? typeof value === 'boolean'
        : typeof value === 'string' && [...input.options].some(option => option.value === value)) {
        initialFields[input.name] = value;
      }
    }
    write(initialFields);
    document.body.append(d);
    d.showModal();
    draw();
    resize.observe(preview);
  }

  window.openStartingListExportDialog = () => openExport('players');
  window.exportParticipantsTxt = () => openExport('participants','txt');
  window.openPairingsExportDialog = (target = 'pdf') =>
    openExport('pairings', String(target).toLowerCase() === 'txt' ? 'txt' : 'pdf');
  window.openSpecialPrizeExportDialog = (format = 'pdf') => openExport('prizes', format === 'txt' ? 'txt' : 'pdf');
  window.openStandingsTxtExportDialog = () => openExport('standings', 'txt');
  window.printReport = kind => Object.prototype.hasOwnProperty.call(reportTitles, kind) && kind !== 'participants' ? openExport(kind) : legacyPrint(kind);
  window.cpBuildStandalonePrintableHtml = buildStandalonePrintableHtml;
  window.cpOpenStandalonePrintView = openStandalonePrintView;
  // Keep the original text generation, but give every legacy TXT entry
  // the same preview and safe print lifecycle. No report content is rewritten.
  window.printTextReport = (text, title) => {
    const kind = {General:'general',Program:'program',Regulations:'regulations',Participants:'participants','Special Prizes':'prizes'}[title];
    if (kind) return openExport(kind,'txt',String(text??''));
    const layout = readPrintLayout('other.txt');
    return printReport(`<div class="print-doc cp-print-layout final-txt-print"><pre class="final-txt-pre">${html(text)}</pre></div>`, `${data.currentTournament} - ${title}`, String(title), layout);
  };
})();
