/* Independent phone application chrome, opt-in preview only.
 * Existing tournament operations and persistence remain authoritative. */
(() => {
  'use strict';
  if (new URLSearchParams(location.search).get('mobileShell') !== 'preview') return;
  const phone = matchMedia('(max-width: 768px)');
  const screens = [
    { tab: 'tabMain', page: 'main', name: 'Setup', icon: 'settings' },
    { tab: 'tabRegistration', page: 'registration', name: 'Players', icon: 'players' },
    { tab: 'tabPairings', page: 'pairings', name: 'Pairings', icon: 'pairings' },
    { tab: 'tabStandings', page: 'standings', name: 'Standings', icon: 'standings' },
    { tab: 'tabSchedule', page: 'schedule', name: 'Schedule', icon: 'schedule' },
    { tab: 'tabExport', page: 'exportPage', name: 'Export & print', icon: 'export' },
    { tab: 'tabChessResults', page: 'chessresults', name: 'Chess-Results', icon: 'publish' }
  ];
  const paths = {
    settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2',
    players: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-4m-2-12a4 4 0 0 1 0 8',
    pairings: 'M3 4h18v16H3zM3 9h18M3 15h18M9 4v16m6-16v16',
    standings: 'M8 3h8v9a4 4 0 0 1-8 0zM8 5H3v3a5 5 0 0 0 5 5m8-8h5v3a5 5 0 0 1-5 5M12 16v5m-4 0h8',
    schedule: 'M3 6h18v15H3zM7 3v6m10-6v6M3 11h18',
    export: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
    publish: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2c5 5 5 15 0 20-5-5-5-15 0-20',
    more: 'M4 6h16M4 12h16M4 18h16'
  };
  const make = (tag, cls, label) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (label) node.textContent = label;
    return node;
  };
  const icon = key => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', paths[key]);
    svg.append(path);
    return svg;
  };
  // Dedicated round screen. The source rows and existing result controls
  // remain the authoritative bridge; no pairing or persistence logic here.
  function installRoundScreen(app) {
    const page = document.getElementById('pairings');
    const body = document.getElementById('livePairingsBody');
    const sourceRound = document.getElementById('pairingsRound');
    if (!page || !body || !sourceRound || page.querySelector('.cp-mf-round')) return;
    const screen = make('section', 'cp-mf-round');
    const top = make('div', 'cp-mf-round-top');
    const roundLabel = make('label', 'cp-mf-round-field', 'Round');
    const round = make('select', 'cp-mf-round-select');
    round.setAttribute('aria-label', 'Round history');
    roundLabel.append(round);
    const advanced = make('button', 'cp-mf-round-advanced', 'Round tools');
    advanced.type = 'button';
    advanced.setAttribute('aria-expanded', 'false');
    advanced.addEventListener('click', () => {
      const open = page.classList.toggle('cp-mf-round-tools-open');
      advanced.textContent = open ? 'Hide tools' : 'Round tools';
      advanced.setAttribute('aria-expanded', String(open));
    });
    top.append(roundLabel, advanced);
    const summary = make('div', 'cp-mf-round-summary');
    summary.setAttribute('role', 'status');
    const filter = make('div', 'cp-mf-round-filter');
    const query = make('input', 'cp-mf-round-search');
    query.type = 'search';
    query.placeholder = 'Find board or player';
    query.setAttribute('aria-label', 'Find board or player');
    const missing = make('button', 'cp-mf-missing', 'Missing only');
    missing.type = 'button';
    missing.setAttribute('aria-pressed', 'false');
    filter.append(query, missing);
    const cards = make('div', 'cp-mf-board-list');
    screen.append(top, summary, filter, cards);
    page.prepend(screen);

    function sourceRows() {
      return Array.from(body.querySelectorAll('tr[data-board-index]'));
    }
    function cleanName(cell) {
      return cell?.querySelector('.locked-player')?.textContent?.trim() || '';
    }
    function snapshot(row) {
      return [row.dataset.boardIndex, row.querySelector('.board-cell')?.textContent?.trim(),
        cleanName(row.querySelector('.white-player-cell')), cleanName(row.querySelector('.black-player-cell')),
        row.querySelector('.result-display')?.textContent?.trim()].join('|');
    }
    // Do not call getLivePairingBoards() while rendering the preview: the
    // legacy getter normalizes board ordering. Rendering must be read-only.
    function currentBoard(row) {
      if (typeof getCurrentTournament !== 'function' || typeof getSelectedPairingRoundNumber !== 'function') return null;
      const boards = getCurrentTournament()?.pairings?.liveBoards?.[String(getSelectedPairingRoundNumber())];
      return Array.isArray(boards) ? boards[Number(row.dataset.boardIndex)] : null;
    }
    function rowMatchesBoard(row,board) {
      if (!board || typeof resolveRegisteredPlayer !== 'function' || typeof cpResultVisualState !== 'function') return false;
      const readPlayer = color => {
        const node = row.querySelector('.'+color+'-player-cell .locked-player');
        return node ? Array.from(node.childNodes).filter(n=>n.nodeType === 3).map(n=>n.textContent).join('').trim() : '';
      };
      return String(board.board || Number(row.dataset.boardIndex)+1) === row.querySelector('.board-cell')?.textContent?.trim() &&
        readPlayer('white') === String(resolveRegisteredPlayer(board.whiteKey)?.name || '').trim() &&
        readPlayer('black') === String(resolveRegisteredPlayer(board.blackKey)?.name || '').trim() &&
        cpResultVisualState(board.result).text === row.querySelector('.result-display')?.textContent?.trim();
    }
    function canEdit(row) {
      if (!row?.isConnected || !page.classList.contains('active') || !phone.matches ||
          !app.classList.contains('cp-mf-preview')) return false;
      if (typeof isSelectedRoundEditable !== 'function' || !isSelectedRoundEditable()) return false;
      if (typeof manualPairingMode !== 'undefined' && manualPairingMode) return false;
      if (typeof isRealPairingBoard !== 'function') return false;
      const board = currentBoard(row);
      return Boolean(board && isRealPairingBoard(board) && rowMatchesBoard(row,board));
    }
    let pending = false;
    let lastSignature = '';
    function render() {
      pending = false;
      if (!phone.matches || !page.classList.contains('active')) return;
      const options = Array.from(sourceRound.options);
      const optionSignature = JSON.stringify(options.map(o => [o.value,o.text,o.disabled]));
      if (round.dataset.cpOptions !== optionSignature) {
        round.replaceChildren(...options.map(o => {
          const option = new Option(o.text,o.value);
          option.disabled = o.disabled;
          return option;
        }));
        round.dataset.cpOptions = optionSignature;
      }
      round.value = sourceRound.value;
      round.disabled = sourceRound.disabled;
      const rows = sourceRows();
      const incomplete = rows.filter(row => row.querySelector('.result-display')?.classList.contains('result-empty')).length;
      const onlyMissing = missing.getAttribute('aria-pressed') === 'true';
      const needle = query.value.trim().toLocaleLowerCase();
      const visible = rows.filter(row => {
        if (onlyMissing && !row.querySelector('.result-display')?.classList.contains('result-empty')) return false;
        return !needle || [row.querySelector('.board-cell')?.textContent,
          cleanName(row.querySelector('.white-player-cell')), cleanName(row.querySelector('.black-player-cell'))]
          .join(' ').toLocaleLowerCase().includes(needle);
      });
      const manual = typeof manualPairingMode !== 'undefined' && manualPairingMode;
      page.classList.toggle('cp-mf-round-manual', Boolean(manual));
      const editable = typeof isSelectedRoundEditable === 'function' && isSelectedRoundEditable();
      summary.textContent = rows.length ? (rows.length-incomplete) + ' / ' + rows.length + ' results entered' +
        (editable ? '' : ' · Read only') : 'No pairings for this round. Open Round tools to generate.';
      // Re-render when the source DOM is replaced even if the data is identical.
      const signature = JSON.stringify([sourceRound.value, editable, manual, needle, onlyMissing, rows.map(snapshot)]);
      if (lastSignature === signature && visible.every((row,i) => cards.children[i]?._cpSourceRow === row)) return;
      lastSignature = signature;
      cards.replaceChildren();
      if (!visible.length) {
        cards.append(make('p','cp-mf-round-empty',rows.length ? 'No matching boards.' : 'Generate or select a round.'));
        return;
      }
      visible.forEach(row => {
        const card = make('article','cp-mf-board-card');
        card._cpSourceRow = row;
        const boardNo = row.querySelector('.board-cell')?.textContent?.trim() || '—';
        const current = row.querySelector('.result-display');
        const captured = snapshot(row);
        const capturedRound = sourceRound.value;
        const capturedTournament = typeof getCurrentTournament === 'function' ? getCurrentTournament() : null;
        const capturedBoard = currentBoard(row);
        const capturedGame = capturedBoard ? JSON.stringify([capturedBoard.board,capturedBoard.whiteKey,capturedBoard.blackKey,capturedBoard.result]) : '';

        const heading = make('div','cp-mf-board-head');
        heading.append(make('strong',null,'Board '+boardNo),make('span','cp-mf-board-score',current?.textContent?.trim() || '—'));
        const players = make('div','cp-mf-board-players');
        ['white','black'].forEach(color => {
          const block = make('div','cp-mf-board-player');
          block.append(make('span','cp-mf-board-color',color === 'white' ? 'White' : 'Black'),
            make('strong',null,cleanName(row.querySelector('.'+color+'-player-cell')) || '—'));
          players.append(block);
        });
        card.append(heading,players);
        if (canEdit(row)) {
          const actions = make('div','cp-mf-board-actions');
          ['1 : 0','½ : ½','0 : 1'].forEach((label,index) => {
            const button = make('button','cp-mf-board-result',label);
            button.type = 'button';
            button.setAttribute('aria-label','Board '+boardNo+' result '+label);
            button.addEventListener('click', () => {
              // Fail closed on stale row, round switch, read-only or manual mode.
              const liveBoard = currentBoard(row);
              const liveGame = liveBoard ? JSON.stringify([liveBoard.board,liveBoard.whiteKey,liveBoard.blackKey,liveBoard.result]) : '';
              if (!canEdit(row) || sourceRound.value !== capturedRound || snapshot(row) !== captured ||
                  getCurrentTournament() !== capturedTournament || liveBoard !== capturedBoard || liveGame !== capturedGame) {
                lastSignature = ''; render(); return;
              }
              row.click();
              const original = page.querySelectorAll('aside.result-palette .result-main-action')[index];
              if (!original || original.disabled || !row.classList.contains('live-selected')) return;
              original.click();
              lastSignature = ''; schedule();
            });
            actions.append(button);
          });
          card.append(actions);
        }
        cards.append(card);
      });
    }
    function schedule() {
      if (!pending) { pending = true; requestAnimationFrame(render); }
    }
    round.addEventListener('change', () => {
      if (!sourceRound.disabled) {
        sourceRound.value = round.value;
        sourceRound.dispatchEvent(new Event('change', {bubbles:true}));
      }
      schedule();
    });
    query.addEventListener('input',schedule);
    missing.addEventListener('click', () => {
      const selected = missing.getAttribute('aria-pressed') !== 'true';
      missing.setAttribute('aria-pressed',String(selected)); schedule();
    });
    new MutationObserver(schedule).observe(body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['class']});
    new MutationObserver(schedule).observe(sourceRound,{childList:true,subtree:true,attributes:true});
    new MutationObserver(schedule).observe(page,{attributes:true,attributeFilter:['class']});
    phone.addEventListener('change',schedule);
    schedule();
  }

  // Independent roster screen, backed by the authoritative registration rows.
  function installPlayersScreen(app) {
    const page = document.getElementById('registration');
    const body = document.getElementById('registeredBody');
    const sourceSearch = document.getElementById('startingRankSearch');
    if (!page || !body || !sourceSearch || page.querySelector('.cp-mf-players')) return;
    const screen = make('section','cp-mf-players');
    const tools = make('div','cp-mf-player-tools');
    const add = make('button','cp-mf-player-add','Add player');
    const advanced = make('button','cp-mf-player-advanced','Player tools');
    add.type = advanced.type = 'button';
    advanced.setAttribute('aria-expanded','false');
    function showTools(open) {
      page.classList.toggle('cp-mf-player-tools-open',open);
      advanced.setAttribute('aria-expanded',String(open));
      advanced.textContent = open ? 'Hide tools' : 'Player tools';
    }
    advanced.addEventListener('click',()=>showTools(!page.classList.contains('cp-mf-player-tools-open')));
    add.addEventListener('click',()=>{
      showTools(true);
      requestAnimationFrame(()=>{
        const fide = document.getElementById('fideSearch');
        if (fide) { fide.scrollIntoView({block:'center'}); fide.focus({preventScroll:true}); }
      });
    });
    tools.append(add,advanced);
    const search = make('input','cp-mf-player-query');
    search.type = 'search';
    search.placeholder = 'Find registered player';
    search.setAttribute('aria-label','Find registered player');
    const summary = make('div','cp-mf-player-summary');
    summary.setAttribute('role','status');
    const list = make('div','cp-mf-player-list');
    screen.append(tools,search,summary,list);
    page.prepend(screen);
    const rowData = row => Array.from(row.cells).map(cell=>cell.textContent.trim());
    const signature = row => JSON.stringify([rowData(row),row.querySelector('.attendance-btn.present')?.getAttribute('aria-pressed'),row.querySelector('.attendance-btn.absent')?.getAttribute('aria-pressed')]);
    let queued = false;
    function schedule() {
      if (!queued) { queued = true; requestAnimationFrame(render); }
    }
    function render() {
      queued = false;
      if (!phone.matches || !page.classList.contains('active')) return;
      if (search.value !== sourceSearch.value) search.value = sourceSearch.value;
      const rows = Array.from(body.rows).filter(row=>row.cells.length === 8);
      const present = rows.filter(row=>row.querySelector('.attendance-btn.present')?.getAttribute('aria-pressed')==='true').length;
      const absent = rows.filter(row=>row.querySelector('.attendance-btn.absent')?.getAttribute('aria-pressed')==='true').length;
      summary.textContent = rows.length+' shown · '+present+' present · '+absent+' absent';
      const tournament = typeof getCurrentTournament==='function' ? getCurrentTournament() : null;
      list.replaceChildren();
      if (!rows.length) { list.append(make('p','cp-mf-round-empty','No matching players.')); return; }
      rows.forEach(row=>{
        const values = rowData(row);
        const captured = signature(row);
        const originalButton = row.querySelector('.attendance-btn.present');
        const match = originalButton?.getAttribute('onclick')?.match(/setPlayerAttendance\((\d+),/);
        const index = match ? Number(match[1]) : -1;
        const player = tournament?.players?.[index];
        function current() {
          return phone.matches && app.classList.contains('cp-mf-preview') && page.classList.contains('active') &&
            row.isConnected && signature(row)===captured && getCurrentTournament()===tournament &&
            Boolean(player && tournament.players[index]===player);
        }
        const card = make('article','cp-mf-player-card');
        const heading = make('div','cp-mf-player-head');
        const name = make('div','cp-mf-player-name');
        name.append(make('span','cp-mf-player-no','No. '+values[0]),make('strong',null,values[2]));
        const edit = make('button','cp-mf-player-edit','Edit');
        edit.type='button';
        edit.setAttribute('aria-label','Edit '+values[2]);
        edit.disabled = !player;
        edit.addEventListener('click',()=>{
          if (!current()) { schedule(); return; }
          row.dispatchEvent(new MouseEvent('dblclick',{bubbles:false,cancelable:true}));
        });
        heading.append(name,edit);
        const meta = make('div','cp-mf-player-meta');
        meta.textContent = [values[3]?'Rating '+values[3]:'',values[4],values[5]?'FIDE '+values[5]:'',values[7]].filter(Boolean).join(' · ');
        const actions = make('div','cp-mf-player-actions');
        ['present','absent'].forEach(status=>{
          const original = row.querySelector('.attendance-btn.'+status);
          const btn = make('button','cp-mf-player-status',status==='present'?'Present':'Absent');
          btn.type='button';
          btn.dataset.status=status;
          btn.setAttribute('aria-label',values[2]+' '+status);
          btn.setAttribute('aria-pressed',String(original?.getAttribute('aria-pressed')==='true'));
          btn.disabled=!player || !original || original.disabled;
          btn.addEventListener('click',()=>{
            if (!current() || !original || original.disabled || !original.isConnected) { schedule(); return; }
            original.click();
            schedule();
          });
          actions.append(btn);
        });
        card.append(heading,meta,actions);
        list.append(card);
      });
    }
    search.addEventListener('input',()=>{
      sourceSearch.value=search.value;
      sourceSearch.dispatchEvent(new Event('input',{bubbles:true}));
      schedule();
    });
    sourceSearch.addEventListener('input',schedule);
    new MutationObserver(schedule).observe(body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['class','aria-pressed','disabled']});
    new MutationObserver(schedule).observe(page,{attributes:true,attributeFilter:['class']});
    phone.addEventListener('change',schedule);
    schedule();
  }

  // Standings are a read-only projection of the authoritative ranking table.
  // Never recalculate, round, reorder, or infer a rank or tie-break here.
  function installStandingsScreen(app) {
    const page = document.getElementById('standings');
    const body = document.getElementById('finalStandingsBody');
    const head = document.getElementById('finalStandingsHead');
    if (!page || !body || !head || page.querySelector('.cp-mf-standings')) return;
    const screen = make('section','cp-mf-standings');
    const toolbar = make('div','cp-mf-standing-tools');
    const print = make('button','cp-mf-standing-print','PDF / Print');
    const tools = make('button','cp-mf-standing-advanced','Ranking tools');
    print.type = tools.type = 'button';
    tools.setAttribute('aria-expanded','false');
    tools.addEventListener('click',()=>{
      const open = page.classList.toggle('cp-mf-standing-tools-open');
      tools.setAttribute('aria-expanded',String(open));
      tools.textContent = open ? 'Hide tools' : 'Ranking tools';
    });
    print.addEventListener('click',()=>{
      if (!phone.matches || !page.classList.contains('active') || !app.classList.contains('cp-mf-preview')) return;
      const original = page.querySelector('button[onclick*="printReport(\'standings\')"]');
      if (original && !original.disabled) original.click();
    });
    toolbar.append(print,tools);
    const summary = make('div','cp-mf-standing-summary');
    summary.setAttribute('role','status');
    const search = make('input','cp-mf-standing-search');
    search.type = 'search';
    search.placeholder = 'Find player or rank';
    search.setAttribute('aria-label','Find player or rank');
    const list = make('div','cp-mf-standing-list');
    screen.append(toolbar,summary,search,list);
    page.prepend(screen);

    function value(cell) { return cell?.textContent?.trim() || ''; }
    function rowData(row) { return Array.from(row.cells).map(value); }
    function rowSignature(row) { return JSON.stringify(rowData(row)); }
    let pending = false;
    let last = '';
    function schedule() {
      if (!pending) { pending = true; requestAnimationFrame(render); }
    }
    function render() {
      pending = false;
      if (!phone.matches || !page.classList.contains('active')) return;
      const headers = Array.from(head.querySelectorAll('tr:last-child th')).map(value);
      const rows = Array.from(body.rows).filter(row=>row.cells.length === headers.length &&
        row.cells.length >= 6 && row.querySelector('.final-name-col') && row.querySelector('.final-points'));
      const needle = search.value.trim().toLocaleLowerCase();
      const visible = rows.filter(row=>!needle || [value(row.querySelector('.final-place')),value(row.querySelector('.final-name-col'))]
        .join(' ').toLocaleLowerCase().includes(needle));
      const state = document.getElementById('standingsStateLine');
      const title = document.getElementById('standingsMainTitle');
      summary.textContent = [title?.textContent?.trim(),state?.textContent?.trim(),visible.length+' of '+rows.length+' players'].filter(Boolean).join(' · ');
      const tournament = typeof getCurrentTournament==='function' ? getCurrentTournament() : null;
      const key = JSON.stringify([headers,needle,visible.map(rowData)]);
      if (key===last && visible.length===list.querySelectorAll('.cp-mf-standing-card').length &&
          visible.every((row,index)=>list.children[index]?._cpSourceRow===row)) return;
      last = key;
      list.replaceChildren();
      if (!visible.length) {
        list.append(make('p','cp-mf-round-empty',rows.length?'No matching players.':'No standings available.'));
        return;
      }
      visible.forEach(row=>{
        const captured = rowSignature(row);
        const card = make('article','cp-mf-standing-card');
        card._cpSourceRow = row;
        const rank = value(row.querySelector('.final-place'));
        const name = value(row.querySelector('.final-name-col'));
        const score = value(row.querySelector('.final-points'));
        const top = make('div','cp-mf-standing-head');
        const rankBox = make('div','cp-mf-standing-rank',rank);
        rankBox.setAttribute('aria-label','Rank '+rank);
        const player = make('div','cp-mf-standing-player');
        player.append(make('strong',null,name));
        const meta = Array.from(row.cells).slice(2,5).map(value).filter(v=>v && v!=='—');
        player.append(make('span','cp-mf-standing-meta',meta.join(' · ')));
        const points = make('div','cp-mf-standing-points');
        points.append(make('strong',null,score),make('span',null,'Points'));
        top.append(rankBox,player,points);
        card.append(top);
        // Keep the original configured tie-break order and text representation,
        // including shared places, blank cells and nonnumeric values.
        const ties = Array.from(row.cells).map((cell,index)=>({cell,index})).filter(({cell})=>cell.classList.contains('final-tie'));
        if (ties.length) {
          const grid = make('div','cp-mf-standing-ties');
          ties.forEach(({cell,index})=>{
            const item = make('div','cp-mf-standing-tie');
            item.append(make('span',null,headers[index]),make('strong',null,value(cell)));
            grid.append(item);
          });
          card.append(grid);
        }
        const history = make('button','cp-mf-standing-history','Games by round');
        history.type='button';
        history.setAttribute('aria-label','Games by round for '+name);
        history.disabled=typeof row.ondblclick!=='function';
        history.addEventListener('click',()=>{
          if (!phone.matches || !page.classList.contains('active') || !app.classList.contains('cp-mf-preview') ||
              !row.isConnected || getCurrentTournament()!==tournament || rowSignature(row)!==captured) {
            last=''; schedule(); return;
          }
          row.dispatchEvent(new MouseEvent('dblclick',{bubbles:false,cancelable:true}));
        });
        card.append(history);
        list.append(card);
      });
    }
    search.addEventListener('input',schedule);
    const observer = new MutationObserver(schedule);
    observer.observe(body,{childList:true,subtree:true,characterData:true});
    observer.observe(head,{childList:true,subtree:true,characterData:true});
    for (const id of ['standingsStateLine','standingsMainTitle']) {
      const node = document.getElementById(id);
      if (node) observer.observe(node,{childList:true,subtree:true,characterData:true});
    }
    observer.observe(page,{attributes:true,attributeFilter:['class']});
    phone.addEventListener('change',schedule);
    schedule();
  }

  function start() {
    const app = document.getElementById('appWindow');
    const tabs = app?.querySelector(':scope > .tabs');
    if (!app || !tabs || app.querySelector('.cp-mf-nav')) return;
    const header = make('header', 'cp-mf-header');
    const titleBlock = make('div', 'cp-mf-heading');
    const title = make('strong', 'cp-mf-title', 'Setup');
    const tournament = make('span', 'cp-mf-tournament', 'ChessPublisher');
    titleBlock.append(title, tournament);
    const tools = make('button', 'cp-mf-tools', 'Tools');
    tools.type = 'button';
    tools.setAttribute('aria-expanded', 'false');
    tools.addEventListener('click', () => {
      const open = app.classList.toggle('cp-mf-tools-open');
      tools.setAttribute('aria-expanded', String(open));
    });
    header.append(titleBlock, tools);
    app.prepend(header);

    const nav = make('nav', 'cp-mf-nav');
    nav.setAttribute('aria-label', 'Mobile tournament navigation');
    const sheet = make('dialog', 'cp-mf-sheet');
    sheet.setAttribute('aria-label', 'More tournament tools');
    const sheetHeader = make('div', 'cp-mf-sheet-header');
    sheetHeader.append(make('strong', null, 'Tournament tools'));
    const close = make('button', 'cp-mf-close', 'Close');
    close.type = 'button';
    close.addEventListener('click', () => sheet.close());
    sheetHeader.append(close);
    sheet.append(sheetHeader);
    document.body.append(sheet);

    const buttons = new Map();
    function screenButton(screen, primary) {
      const button = make('button', primary ? 'cp-mf-nav-btn' : 'cp-mf-sheet-btn');
      button.type = 'button';
      button.dataset.cpMfPage = screen.page;
      button.append(icon(screen.icon), make('span', null, screen.name));
      button.addEventListener('click', () => {
        const original = document.getElementById(screen.tab);
        if (!original || original.classList.contains('disabled')) return;
        original.click();
        if (sheet.open) sheet.close();
      });
      buttons.set(screen.page, button);
      return button;
    }
    screens.slice(0,4).forEach(s => nav.append(screenButton(s, true)));
    const more = make('button', 'cp-mf-nav-btn');
    more.type = 'button';
    more.append(icon('more'), make('span', null, 'More'));
    more.setAttribute('aria-haspopup', 'dialog');
    more.addEventListener('click', () => { if (!sheet.open) sheet.showModal(); });
    nav.append(more);
    screens.slice(4).forEach(s => sheet.append(screenButton(s, false)));
    app.append(nav);

    function sync() {
      const enabled = phone.matches;
      app.classList.toggle('cp-mf-preview', enabled);
      if (!enabled && sheet.open) sheet.close();
      const active = screens.find(s => document.getElementById(s.page)?.classList.contains('active')) || screens[0];
      title.textContent = active.name;
      const name = document.getElementById('mainTournamentSelect')?.selectedOptions?.[0]?.textContent?.trim();
      tournament.textContent = name || 'ChessPublisher';
      tournament.title = tournament.textContent;
      screens.forEach(screen => {
        const original = document.getElementById(screen.tab);
        const button = buttons.get(screen.page);
        button.disabled = !original || original.classList.contains('disabled');
        if (screen.page === active.page) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
      });
      if (screens.slice(4).some(s => s.page === active.page)) more.setAttribute('aria-current', 'page');
      else more.removeAttribute('aria-current');
    }
    new MutationObserver(sync).observe(tabs, { subtree: true, attributes: true, attributeFilter: ['class'] });
    const mainSelect = document.getElementById('mainTournamentSelect');
    if (mainSelect) {
      mainSelect.addEventListener('change', sync);
      new MutationObserver(sync).observe(mainSelect, { childList: true, subtree: true, characterData: true });
    }
    phone.addEventListener('change', sync);
    sync();
    installRoundScreen(app);
    installPlayersScreen(app);
    installStandingsScreen(app);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(start, 0), { once: true });
  else setTimeout(start, 0);
})();
