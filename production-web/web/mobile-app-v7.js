/* Chess-Publisher Web · Mobile App v7 · Visual Bug Hunt v7.2 · September 2026
 * Phone-only navigation facade. Original production handlers remain authoritative.
 */
(() => {
  'use strict';

  const root = document.documentElement;
  root.dataset.cpMobileApp = '7';
  root.dataset.cpMobileVisualHunt = '7.2';

  const media = window.matchMedia('(max-width: 768px)');
  const $ = (selector, scope = document) => scope.querySelector(selector);

  const PRIMARY = [
    { key: 'main', label: 'Setup', icon: '⌂', tabIds: ['tabMain'], legacyIds: ['main'] },
    { key: 'registration', label: 'Players', icon: '♙', tabIds: ['tabRegistration'], legacyIds: ['registration'] },
    { key: 'pairings', label: 'Pairings', icon: '▦', tabIds: ['tabPairings'], legacyIds: ['pairings'] },
    { key: 'standings', label: 'Standings', icon: '♕', tabIds: ['tabStandings'], legacyIds: ['standings'] }
  ];

  const MORE = [
    { key: 'schedule', label: 'Schedule', description: 'Rounds, dates and playing times', icon: '◷', tabIds: ['tabSchedule'], legacyIds: ['schedule'] },
    { key: 'chessresults', label: 'Chess-Results', description: 'Publish and manage tournament results', icon: '◎', tabIds: ['tabChessResults'], legacyIds: ['chessresults'] },
    { key: 'cloud', label: 'Online & Cloud', description: 'Continue and sync the tournament online', icon: '☁', tabIds: ['tabCloudWorkspace', 'tabHub'], legacyIds: ['cloudWorkspace', 'hub'] },
    { key: 'export', label: 'Export & Print', description: 'Reports, printouts and tournament files', icon: '▤', tabIds: ['tabExport'], legacyIds: ['exportPage'] }
  ];
  const ALL = [...PRIMARY, ...MORE];
  let toastTimer = 0;
  let pageObserver = null;
  let dialogObserver = null;

  function resolveTab(item) {
    for (const id of item.tabIds || []) {
      const node = document.getElementById(id);
      if (node) return node;
    }
    return null;
  }

  function resolvePage(item) {
    for (const id of item.legacyIds || []) {
      const node = document.getElementById(id);
      if (node?.classList.contains('page')) return node;
    }
    return null;
  }

  function isDisabled(tab) {
    return !tab || tab.disabled === true || tab.classList.contains('disabled') || tab.getAttribute('aria-disabled') === 'true';
  }

  function isActive(tab) {
    return Boolean(tab && (tab.classList.contains('active') || tab.getAttribute('aria-selected') === 'true'));
  }

  function navigationSettled(item, tab) {
    if (!isActive(tab)) return false;
    const page = resolvePage(item);
    return !page || page.classList.contains('active');
  }

  function currentItem() {
    return ALL.find(item => {
      const page = resolvePage(item);
      return page ? page.classList.contains('active') : isActive(resolveTab(item));
    }) || PRIMARY[0];
  }

  function isolateLegacyTabsForPhone() {
    const tabs = $('#appWindow > .tabs');
    if (!tabs) return;
    const props = {
      position: 'fixed', left: '-10000px', top: '0', right: 'auto', bottom: 'auto',
      width: '1px', 'min-width': '1px', 'max-width': '1px', height: '1px',
      'min-height': '1px', 'max-height': '1px', padding: '0', margin: '0',
      overflow: 'hidden', opacity: '0', 'pointer-events': 'none', 'box-shadow': 'none', border: '0'
    };
    if (media.matches) {
      Object.entries(props).forEach(([name, value]) => tabs.style.setProperty(name, value, 'important'));
      tabs.dataset.cpMobileLegacyIsolated = '1';
      return;
    }
    if (tabs.dataset.cpMobileLegacyIsolated === '1') {
      Object.keys(props).forEach(name => tabs.style.removeProperty(name));
      delete tabs.dataset.cpMobileLegacyIsolated;
    }
  }

  /* UI v6 can force the Setup page visible even when its active class is gone.
   * Re-establish the original page invariant using inline presentation only.
   * No active class, tournament data, or production function is modified. */
  function syncVisiblePageGuard() {
    document.querySelectorAll('#appWindow > .content > .page').forEach(page => {
      if (!media.matches) {
        if (page.dataset.cpMobileInactiveGuard === '1') {
          page.style.removeProperty('display');
          delete page.dataset.cpMobileInactiveGuard;
        }
        return;
      }
      if (page.classList.contains('active')) {
        if (page.dataset.cpMobileInactiveGuard === '1') {
          page.style.removeProperty('display');
          delete page.dataset.cpMobileInactiveGuard;
        }
      } else {
        page.style.setProperty('display', 'none', 'important');
        page.dataset.cpMobileInactiveGuard = '1';
      }
    });
  }

  function watchPageClasses() {
    pageObserver?.disconnect();
    const content = $('#appWindow > .content');
    if (!content) return;
    pageObserver = new MutationObserver(() => window.requestAnimationFrame(() => {
      syncVisiblePageGuard();
      syncState();
    }));
    pageObserver.observe(content, { subtree: true, attributes: true, attributeFilter: ['class'] });
  }

  function normalizeEscapedDialogText(value) {
    return String(value ?? '')
      .replace(/\\r\\n/g, '\n')
      .replace(/\\n/g, '\n');
  }

  function cleanDialogText(scope = document) {
    if (!media.matches) return;
    const selector = 'dialog,[role="dialog"],[class*="modal"],[class*="dialog"]';
    const dialogs = [];
    if (scope instanceof Element && scope.matches(selector)) dialogs.push(scope);
    scope.querySelectorAll?.(selector).forEach(node => dialogs.push(node));

    dialogs.forEach(dialog => {
      const walker = document.createTreeWalker(dialog, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const value = node.nodeValue || '';
        if (!/\\(?:r\\n|n)/.test(value)) continue;
        node.nodeValue = normalizeEscapedDialogText(value);
        node.parentElement?.style.setProperty('white-space', 'pre-line');
      }
    });
  }

  function watchDialogText() {
    dialogObserver?.disconnect();
    cleanDialogText(document.body);
    dialogObserver = new MutationObserver(mutations => {
      for (const mutation of mutations) {
        if (mutation.type === 'characterData') {
          const parent = mutation.target.parentElement;
          const dialog = parent?.closest?.('dialog,[role="dialog"],[class*="modal"],[class*="dialog"]');
          if (dialog) cleanDialogText(dialog);
          continue;
        }
        mutation.addedNodes.forEach(node => {
          if (node.nodeType === Node.ELEMENT_NODE) cleanDialogText(node);
        });
      }
    });
    dialogObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  function friendlyDisabledMessage(item) {
    if (item.key === 'pairings') return 'Add players first. Pairings will unlock automatically.';
    if (item.key === 'standings') return 'Standings become available after the tournament has results.';
    return `${item.label} is not available at this stage of the tournament.`;
  }

  function dismissToast() {
    const node = $('#cpMobileToast');
    window.clearTimeout(toastTimer);
    toastTimer = 0;
    if (!node) return;
    node.classList.toggle('is-visible', false);
    node.textContent = '';
  }

  function toast(message) {
    const node = $('#cpMobileToast');
    if (!node) return;
    window.clearTimeout(toastTimer);
    node.textContent = message;
    node.classList.add('is-visible');
    toastTimer = window.setTimeout(() => node.classList.toggle('is-visible', false), 2300);
  }

  function closeMore() {
    const sheet = $('#cpMobileMoreSheet');
    const wasOpen = sheet?.classList.contains('is-open');
    if (wasOpen && sheet.contains(document.activeElement)) {
      $('#cpMobileMoreButton')?.focus({ preventScroll: true });
    }
    if (sheet) sheet.inert = true;
    $('#cpMobileMoreBackdrop')?.classList.toggle('is-open', false);
    $('#cpMobileMoreSheet')?.classList.toggle('is-open', false);
    $('#cpMobileMoreSheet')?.setAttribute('aria-hidden', 'true');
    $('#cpMobileMoreButton')?.setAttribute('aria-expanded', 'false');
  }

  function openMore() {
    if (!media.matches) return;
    dismissToast();
    syncState();
    $('#cpMobileMoreBackdrop')?.classList.add('is-open');
    const sheet = $('#cpMobileMoreSheet');
    if (sheet) sheet.inert = false;
    sheet?.classList.add('is-open');
    $('#cpMobileMoreSheet')?.setAttribute('aria-hidden', 'false');
    $('#cpMobileMoreButton')?.setAttribute('aria-expanded', 'true');
    sheet?.querySelector('.cp-mobile-more-close')?.focus({ preventScroll: true });
  }

  function invokeExistingNavigation(item, tab) {
    if (typeof window.showTab === 'function') {
      for (const legacyId of item.legacyIds || []) {
        try {
          window.showTab(legacyId, tab);
          if (navigationSettled(item, tab)) return true;
        } catch { /* use untouched tab handler fallback */ }
      }
    }
    try {
      tab.click();
      if (navigationSettled(item, tab)) return true;
    } catch { /* shell remains authoritative */ }
    return navigationSettled(item, tab);
  }

  function activate(item) {
    if (!media.matches || !item) return false;
    dismissToast();
    const tab = resolveTab(item);
    if (!tab) {
      toast(`${item.label} is not available in this Web workspace.`);
      return false;
    }
    if (isDisabled(tab)) {
      toast(friendlyDisabledMessage(item));
      return false;
    }

    closeMore();
    let activated = invokeExistingNavigation(item, tab);
    syncVisiblePageGuard();

    window.setTimeout(() => {
      isolateLegacyTabsForPhone();
      syncVisiblePageGuard();
      if (!navigationSettled(item, tab) && !isDisabled(tab)) {
        try { tab.click(); } catch { /* original handler only */ }
        syncVisiblePageGuard();
      }
      activated = navigationSettled(item, tab);
      syncState();
      if (!activated && !isDisabled(tab)) {
        toast(`${item.label} could not be opened. Please try again.`);
        return;
      }
      const content = $('#appWindow > .content');
      if (content) content.scrollTop = 0;
      resolvePage(item)?.scrollTo?.({ top: 0, left: 0, behavior: 'auto' });
    }, 60);
    return activated;
  }

  function navButton(item) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cp-mobile-nav-item';
    button.dataset.cpMobileKey = item.key;
    button.setAttribute('aria-label', item.label);
    button.innerHTML = `<span class="cp-mobile-nav-icon" aria-hidden="true">${item.icon}</span><span class="cp-mobile-nav-label">${item.label}</span>`;
    button.addEventListener('click', () => activate(item));
    return button;
  }

  function moreItem(item) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cp-mobile-more-item';
    button.dataset.cpMobileMoreKey = item.key;
    button.innerHTML = `<span class="cp-mobile-more-icon" aria-hidden="true">${item.icon}</span><span class="cp-mobile-more-copy"><strong>${item.label}</strong><small>${item.description}</small></span><span class="cp-mobile-more-arrow" aria-hidden="true">›</span>`;
    button.addEventListener('click', () => activate(item));
    return button;
  }

  function ensureShell() {
    if ($('#cpMobileAppNav')) return;
    const nav = document.createElement('nav');
    nav.id = 'cpMobileAppNav';
    nav.className = 'cp-mobile-app-nav';
    nav.setAttribute('aria-label', 'Mobile tournament navigation');
    PRIMARY.forEach(item => nav.appendChild(navButton(item)));

    const more = document.createElement('button');
    more.id = 'cpMobileMoreButton';
    more.type = 'button';
    more.className = 'cp-mobile-nav-item';
    more.dataset.cpMobileKey = 'more';
    more.setAttribute('aria-label', 'More sections');
    more.setAttribute('aria-controls', 'cpMobileMoreSheet');
    more.setAttribute('aria-expanded', 'false');
    more.innerHTML = '<span class="cp-mobile-nav-icon" aria-hidden="true">☰</span><span class="cp-mobile-nav-label">More</span>';
    more.addEventListener('click', openMore);
    nav.appendChild(more);

    const backdrop = document.createElement('button');
    backdrop.id = 'cpMobileMoreBackdrop';
    backdrop.type = 'button';
    backdrop.tabIndex = -1;
    backdrop.className = 'cp-mobile-more-backdrop';
    backdrop.setAttribute('aria-label', 'Close more sections');
    backdrop.addEventListener('click', closeMore);

    const sheet = document.createElement('section');
    sheet.id = 'cpMobileMoreSheet';
    sheet.className = 'cp-mobile-more-sheet';
    sheet.inert = true;
    sheet.setAttribute('aria-label', 'More tournament sections');
    sheet.setAttribute('aria-hidden', 'true');
    sheet.innerHTML = '<div class="cp-mobile-more-handle" aria-hidden="true"></div><div class="cp-mobile-more-head"><strong>More</strong><button type="button" class="cp-mobile-more-close" aria-label="Close">×</button></div><div class="cp-mobile-more-list"></div>';
    sheet.querySelector('.cp-mobile-more-close')?.addEventListener('click', closeMore);
    MORE.forEach(item => sheet.querySelector('.cp-mobile-more-list')?.appendChild(moreItem(item)));

    const toastNode = document.createElement('div');
    toastNode.id = 'cpMobileToast';
    toastNode.className = 'cp-mobile-toast';
    toastNode.setAttribute('role', 'status');
    toastNode.setAttribute('aria-live', 'polite');
    document.body.append(nav, backdrop, sheet, toastNode);
  }

  function syncState() {
    if (!$('#cpMobileAppNav')) return;
    const current = currentItem();
    const secondaryActive = MORE.some(item => item.key === current.key);
    PRIMARY.forEach(item => {
      const button = $(`[data-cp-mobile-key="${item.key}"]`);
      const locked = isDisabled(resolveTab(item));
      button?.classList.toggle('is-active', item.key === current.key);
      button?.classList.toggle('is-disabled', locked);
      button?.setAttribute('aria-current', item.key === current.key ? 'page' : 'false');
      button?.setAttribute('aria-label', locked ? `${item.label}, currently locked. Tap for details.` : item.label);
      button?.removeAttribute('aria-disabled');
    });
    $('#cpMobileMoreButton')?.classList.toggle('is-active', secondaryActive);
    $('#cpMobileMoreButton')?.setAttribute('aria-current', secondaryActive ? 'page' : 'false');
    MORE.forEach(item => {
      const button = $(`[data-cp-mobile-more-key="${item.key}"]`);
      const tab = resolveTab(item);
      if (button) button.hidden = !tab;
      const locked = isDisabled(tab);
      button?.classList.toggle('is-active', item.key === current.key);
      button?.classList.toggle('is-disabled', locked);
      button?.setAttribute('aria-label', locked ? `${item.label}, currently locked. Tap for details.` : item.label);
      button?.removeAttribute('aria-disabled');
    });
  }


  // Phone-only workflow shortcuts. The existing row and result handlers
  // remain the sole owners of player selection and result changes.
  function enhanceFideRows() {
    const list = $('#fideResults');
    if (!list) return;
    list.querySelectorAll('.fide-item').forEach(row => {
      if (row.querySelector('.cp-mobile-fide-add') || typeof row.ondblclick !== 'function') return;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'cp-mobile-fide-add';
      button.textContent = 'Add';
      button.setAttribute('aria-label', 'Add ' + (row.querySelector('.fide-name')?.textContent || 'player'));
      button.addEventListener('click', event => {
        event.stopPropagation();
        if (!media.matches) return;
        row.dispatchEvent(new MouseEvent('dblclick', { bubbles: false, cancelable: true }));
      });
      button.addEventListener('dblclick', event => event.stopPropagation());
      row.appendChild(button);
    });
  }

  function updateFideHeading() {
    const heading = $('#registration .fide-results-title > span:first-child');
    if (!heading) return;
    if (!heading.dataset.cpMobileOriginalLabel) heading.dataset.cpMobileOriginalLabel = heading.textContent;
    heading.textContent = media.matches ? 'FIDE database results (tap Add)' : heading.dataset.cpMobileOriginalLabel;
  }

  function installMobileWorkflow() {
    const list = $('#fideResults');
    if (list) {
      enhanceFideRows();
      new MutationObserver(enhanceFideRows).observe(list, { childList: true });
    }
    updateFideHeading();
    const palette = $('#pairings .result-palette');
    if (palette && !palette.querySelector('.cp-mobile-back-to-boards')) {
      const back = document.createElement('button');
      back.type = 'button';
      back.className = 'cp-mobile-back-to-boards';
      back.textContent = 'Back to boards';
      back.addEventListener('click', () => {
        if (!media.matches) return;
        const board = $('#livePairingsBody tr.live-selected') || $('#pairings .live-pairing-table-wrap');
        board?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'auto' });
      });
      palette.prepend(back);
    }
    document.addEventListener('click', event => {
      if (!media.matches || !event.target?.closest?.('#livePairingsBody .result-display')) return;
      window.requestAnimationFrame(() => {
        if (!media.matches) return;
        $('#pairings .result-main-grid')?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
      });
    }, true);
  }

  function updateMobileKeyboard() {
    const viewport = window.visualViewport;
    const field = document.activeElement;
    const editing = field?.matches?.('textarea,input:not([type]),input[type="text"],input[type="search"],input[type="number"],input[type="email"],input[type="tel"],input[type="password"],input[type="url"],[contenteditable="true"]');
    const keyboard = media.matches && editing && viewport && Math.abs(viewport.scale - 1) < 0.02 && window.innerHeight - viewport.height > 120;
    if (keyboard) {
      root.dataset.cpMobileKeyboard = '1';
      root.style.setProperty('--cpm-visible-height', Math.floor(viewport.height) + 'px');
    } else {
      delete root.dataset.cpMobileKeyboard;
      root.style.removeProperty('--cpm-visible-height');
    }
  }

  function handleViewportChange() {
    updateFideHeading();
    updateMobileKeyboard();
    ensureShell();
    isolateLegacyTabsForPhone();
    syncVisiblePageGuard();
    cleanDialogText(document.body);
    if (!media.matches) {
      closeMore();
      dismissToast();
    }
    syncState();
  }

  function start() {
    ensureShell();
    isolateLegacyTabsForPhone();
    syncVisiblePageGuard();
    syncState();
    watchPageClasses();
    watchDialogText();
    installMobileWorkflow();
    window.visualViewport?.addEventListener('resize', updateMobileKeyboard);
    window.addEventListener('resize', updateMobileKeyboard);
    document.addEventListener('focusin', updateMobileKeyboard);
    document.addEventListener('focusout', () => window.requestAnimationFrame(updateMobileKeyboard));
    document.addEventListener('click', event => {
      if (!media.matches || !event.target?.closest?.('#appWindow > .tabs > .tab')) return;
      window.setTimeout(() => {
        isolateLegacyTabsForPhone();
        syncVisiblePageGuard();
        syncState();
      }, 30);
    }, false);
    document.addEventListener('keydown', event => {
      if (!media.matches) return;
      if (event.key === 'Escape') {
        closeMore();
        dismissToast();
      }
    });
    media.addEventListener?.('change', handleViewportChange);
    window.setInterval(() => {
      if (!media.matches) return;
      isolateLegacyTabsForPhone();
      syncVisiblePageGuard();
      cleanDialogText(document.body);
      syncState();
    }, 900);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
