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
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(start, 0), { once: true });
  else setTimeout(start, 0);
})();
