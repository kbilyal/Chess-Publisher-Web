/* hub-enhancements-v1: Alphabetical list, Special Prizes, Final Standings badge & Live Broadcast link. */
(() => {
  'use strict';

  const core = {
    safeHttpUrl(raw) {
      const value = String(raw ?? '').trim();
      if (!value) return '';
      try {
        const parsed = new URL(value, 'https://chess-publisher.org');
        return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : '';
      } catch (_) {
        return '';
      }
    },

    sortPlayersAlphabetically(players) {
      return [...(Array.isArray(players) ? players : [])].sort((a, b) => {
        const na = String(a?.name ?? '').trim();
        const nb = String(b?.name ?? '').trim();
        const cmp = na.localeCompare(nb, 'en', { sensitivity: 'base' });
        if (cmp !== 0) return cmp;
        return Number(a?.startNo ?? a?.rank ?? 0) - Number(b?.startNo ?? b?.rank ?? 0);
      });
    },

    extractSpecialPrizeGroups(data) {
      if (!data || typeof data !== 'object') return [];
      const candidates = [
        data.specialPrizes,
        data.specialPrizeGroups,
        data.regulations?.specialPrizeGroups,
        data.tournament?.regulations?.specialPrizeGroups
      ];
      for (const c of candidates) {
        if (Array.isArray(c) && c.length > 0) return c;
      }
      return [];
    },

    isFinalStandings(data) {
      if (!data || typeof data !== 'object') return false;
      if (data.standingsFinal === true) return true;
      if (data.standings?.final === true) return true;
      if (data.regulations?.finalStandings === true) return true;
      if (data.tournament?.regulations?.finalStandings === true) return true;
      const status = String(data.status || '').toLowerCase();
      return status === 'completed' || status === 'finished';
    },

    fideEventUrl(id) {
      const clean = String(id ?? '').trim();
      if (!/^\d{1,20}$/.test(clean)) return '';
      return `https://ratings.fide.com/tournament_information.phtml?event=${encodeURIComponent(clean)}`;
    },

    extractPinBoard(data) {
      if (!data || typeof data !== 'object') return null;
      const candidates = [
        data.pinBoard,
        data.tournament?.pinBoard,
        data.regulations?.pinBoard,
        data.tournament?.regulations?.pinBoard
      ];
      for (const candidate of candidates) {
        if (!candidate) continue;
        if (typeof candidate === 'string') {
          const text = candidate.replace(/^\s*#+\s*/, '').trim();
          if (text) return { text, updatedAt: null };
          continue;
        }
        if (typeof candidate === 'object' && !Array.isArray(candidate)) {
          if (candidate.enabled === false) continue;
          const text = String(candidate.text ?? '').replace(/^\s*#+\s*/, '').trim();
          if (text) {
            return {
              text,
              updatedAt: typeof candidate.updatedAt === 'string' && candidate.updatedAt.trim() ? candidate.updatedAt.trim() : null
            };
          }
        }
      }
      return null;
    },

    formatPinBoardHtml(rawText) {
      const escaped = core.esc(String(rawText ?? ''));
      return escaped.replace(/\bhttps?:\/\/[^\s<>"']+/gi, match => {
        const trimmed = match.replace(/[.,;:!?)]+$/, '');
        const trailing = match.slice(trimmed.length);
        const safe = core.safeHttpUrl(trimmed);
        if (!safe) return match;
        return `<a href="${core.esc(safe)}" target="_blank" rel="noopener noreferrer">${trimmed} ↗</a>${trailing}`;
      });
    },

    esc(value) {
      return String(value ?? '').replace(/[&<>"']/g, ch => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      }[ch]));
    }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = core;
    return;
  }
  if (typeof window === 'undefined') {
    globalThis.__cpHubEnhancementsCore = core;
    return;
  }

  if (!/^\/tournaments(?:\.html)?$/.test(window.location.pathname)) return;
  if (!new URLSearchParams(window.location.search).get('id')) return;

  let currentData = null;
  let activeExtraTab = null; // 'alphabetical' | 'special-prizes' | null
  let alphaFilter = '';
  let renderQueued = false;

  const esc = core.esc;
  const historyName = (player, data, name) => {
    const key = player?.key;
    if (key == null || !data.players?.some(p => String(p.key) === String(key))) return esc(name);
    return `<button class="player-link" type="button" data-cp-history-key="${esc(key)}">${esc(name)}</button>`;
  };
  document.addEventListener('click', event => {
    const button = event.target.closest?.('[data-cp-history-key]');
    if (!button) return;
    document.dispatchEvent(new CustomEvent('cp:hub-player-selected', { detail: { key: button.dataset.cpHistoryKey } }));
  });


  const formatPts = value => {
    const num = Number(value);
    if (!Number.isFinite(num)) return '0';
    return Number.isInteger(num) ? String(num) : String(Math.round(num * 100) / 100);
  };

  const renderLiveBroadcastBadge = data => {
    const liveUrl = core.safeHttpUrl(data?.links?.live || data?.tournament?.links?.live);
    const existing = document.querySelector('[data-cp-hub-live-btn]');
    if (!liveUrl) {
      existing?.remove();
      return;
    }
    if (existing) {
      existing.href = liveUrl;
      return;
    }
    const headings = [...document.querySelectorAll('main h1, main h2, h1')];
    const title = headings.find(node => {
      const text = (node.textContent || '').trim().toLowerCase();
      return text && !text.includes('tournament hub') && !text.includes('tournaments');
    }) || headings[0];
    const host = title?.parentElement;
    if (!host) return;

    const btn = document.createElement('a');
    btn.dataset.cpHubLiveBtn = 'true';
    btn.className = 'cp-hub-live-btn';
    btn.href = liveUrl;
    btn.target = '_blank';
    btn.rel = 'noopener noreferrer';
    btn.innerHTML = '<span class="cp-hub-live-dot" aria-hidden="true"></span>Live Broadcast <span aria-hidden="true">↗</span>';
    host.appendChild(btn);
  };

  const renderPinBoardBanner = data => {
    const pin = core.extractPinBoard(data);
    const existing = document.querySelector('[data-cp-hub-pin-board]');
    if (!pin) {
      existing?.remove();
      return;
    }
    const header = document.querySelector('#tournamentDetail .detail-header');
    if (!header || !header.parentElement) return;
    if (existing && existing.dataset.cpPinText === pin.text) return;

    const section = existing || document.createElement('section');
    section.dataset.cpHubPinBoard = 'v1';
    section.dataset.cpPinText = pin.text;
    section.className = 'cp-hub-pinboard';
    section.setAttribute('role', 'region');
    section.setAttribute('aria-label', 'Pin board');
    section.innerHTML = `
      <div class="cp-hub-pinboard-head">
        <span class="cp-hub-pinboard-icon" aria-hidden="true">📌</span>
        <strong>Pin Board</strong>
      </div>
      <div class="cp-hub-pinboard-body" dir="auto">${core.formatPinBoardHtml(pin.text)}</div>
    `;
    if (!existing) {
      header.insertAdjacentElement('afterend', section);
    }
  };

  const renderFinalStandingsBadge = data => {
    const panel = document.getElementById('detailPanel');
    if (!panel) return;
    const h2 = panel.querySelector('h2');
    if (!h2) return;
    const isStandingsHeading = /standings/i.test(h2.textContent || '');
    const existing = h2.querySelector('[data-cp-hub-final-pill]');
    if (!isStandingsHeading || !core.isFinalStandings(data)) {
      existing?.remove();
      return;
    }
    if (!existing) {
      const pill = document.createElement('span');
      pill.dataset.cpHubFinalPill = 'true';
      pill.className = 'cp-hub-final-pill';
      pill.textContent = 'Final Standings';
      h2.appendChild(pill);
    }
  };

  const renderAlphabeticalPanel = (panel, data) => {
    const players = core.sortPlayersAlphabetically(data.players || []);
    const q = alphaFilter.trim().toLowerCase();
    const filtered = q
      ? players.filter(p => [p.name, p.title, p.federation, p.fideId, p.startNo].filter(Boolean).join(' ').toLowerCase().includes(q))
      : players;

    const rows = filtered.map(p => {
      const fullName = p.title ? `${p.title} ${p.name}` : (p.name || '');
      const fideCell = p.fideId && /^\d+$/.test(String(p.fideId))
        ? `<a href="https://ratings.fide.com/profile/${encodeURIComponent(p.fideId)}" target="_blank" rel="noopener noreferrer">${esc(p.fideId)}</a>`
        : '—';
      return `<tr>
        <td class="num">${esc(p.startNo ?? '—')}</td>
        <td><strong>${historyName(p,data,fullName)}</strong></td>
        <td>${esc(p.federation || 'FID')}</td>
        <td class="num">${Number(p.rating) > 0 ? esc(p.rating) : 'Unrated'}</td>
        <td>${fideCell}</td>
        <td class="num">${esc(formatPts(p.points))}</td>
      </tr>`;
    }).join('');

    const mobileRows = filtered.map(p => {
      const fullName = p.title ? `${p.title} ${p.name}` : (p.name || '');
      const fideCell = p.fideId && /^\d+$/.test(String(p.fideId))
        ? ` · <a href="https://ratings.fide.com/profile/${encodeURIComponent(p.fideId)}" target="_blank" rel="noopener noreferrer">FIDE ${esc(p.fideId)}</a>`
        : '';
      return `<div class="cp-compact-row" role="listitem">
        <span class="cp-compact-number">${esc(p.startNo ?? '—')}</span>
        <div class="cp-compact-primary"><strong dir="auto">${historyName(p,data,fullName)}</strong><span class="cp-compact-meta">${esc(p.federation || 'FID')} · ${Number(p.rating) > 0 ? esc(p.rating) : 'Unrated'}${fideCell}</span></div>
        <span class="cp-compact-score" aria-label="${esc(formatPts(p.points))} points">${esc(formatPts(p.points))}</span>
      </div>`;
    }).join('');

    panel.innerHTML = `
      <div class="cp-hub-ext-section">
        <div class="cp-hub-alpha-search">
          <div>
            <h2 style="margin:0">Alphabetical Player List</h2>
            <p style="margin:2px 0 0 0;font-size:13px;color:#64748b">${filtered.length} of ${players.length} players sorted A–Z</p>
          </div>
          <input type="search" id="cpHubAlphaSearch" placeholder="Search player, federation, FIDE ID…" value="${esc(alphaFilter)}" aria-label="Search alphabetical player list">
        </div>
        <div class="cp-hub-ext-table-wrap cp-compact-desktop">
          <table class="cp-hub-ext-table">
            <thead>
              <tr>
                <th class="num">No.</th>
                <th>Player</th>
                <th>Fed.</th>
                <th class="num">Rating</th>
                <th>FIDE ID</th>
                <th class="num">Pts</th>
              </tr>
            </thead>
            <tbody>${rows || '<tr><td colspan="6" style="text-align:center;color:#64748b;padding:18px">No players match this search.</td></tr>'}</tbody>
          </table>
        </div>
        <div class="cp-compact-mobile" role="list" aria-label="Alphabetical players">${mobileRows || '<p class="cp-compact-empty">No players match this search.</p>'}</div>
      </div>`;

    const input = panel.querySelector('#cpHubAlphaSearch');
    if (input) {
      input.addEventListener('input', event => {
        alphaFilter = event.target.value;
        renderAlphabeticalPanel(panel, data);
        const refocused = panel.querySelector('#cpHubAlphaSearch');
        if (refocused) {
          refocused.focus();
          refocused.setSelectionRange(alphaFilter.length, alphaFilter.length);
        }
      });
    }
  };

  const renderSpecialPrizesPanel = (panel, data) => {
    const groups = core.extractSpecialPrizeGroups(data);
    if (!groups.length) {
      panel.innerHTML = '<div class="cp-hub-ext-section"><p>No special prize categories have been published for this tournament.</p></div>';
      return;
    }

    const cards = groups.map(group => {
      const rows = (Array.isArray(group.players) ? group.players : []).map(p => {
        const place = p.tied ? `=${p.place}` : String(p.place ?? '');
        const fullName = p.title ? `${p.title} ${p.name}` : (p.name || '');
        return `<tr>
          <td class="num"><strong>${esc(place)}</strong></td>
          <td>${historyName(p,data,fullName)}</td>
          <td>${esc(p.federation || 'FID')}</td>
          <td class="num">${Number(p.rating) > 0 ? esc(p.rating) : '—'}</td>
          <td class="num"><strong>${esc(formatPts(p.points))}</strong></td>
        </tr>`;
      }).join('');
      const mobileRows = (Array.isArray(group.players) ? group.players : []).map(p => {
        const place = p.tied ? `=${p.place}` : String(p.place ?? '');
        const fullName = p.title ? `${p.title} ${p.name}` : (p.name || '');
        return `<div class="cp-compact-row" role="listitem">
          <span class="cp-compact-number">${esc(place)}</span>
          <div class="cp-compact-primary"><strong dir="auto">${historyName(p,data,fullName)}</strong><span class="cp-compact-meta">${esc(p.federation || 'FID')} · ${Number(p.rating) > 0 ? esc(p.rating) : '—'}</span></div>
          <span class="cp-compact-score" aria-label="${esc(formatPts(p.points))} points">${esc(formatPts(p.points))}</span>
        </div>`;
      }).join('');
      const note = group.note ? `<p class="cp-hub-prize-note">${esc(group.note)}</p>` : '';
      return `<article class="cp-hub-prize-card">
        <h3>${esc(group.name || 'Category')}</h3>
        ${note}
        <div class="cp-hub-ext-table-wrap cp-compact-desktop">
          <table class="cp-hub-ext-table">
            <thead><tr><th class="num">Place</th><th>Player</th><th>Fed.</th><th class="num">Rating</th><th class="num">Pts</th></tr></thead>
            <tbody>${rows || '<tr><td colspan="5" style="text-align:center;color:#64748b">No eligible players.</td></tr>'}</tbody>
          </table>
        </div>
        <div class="cp-compact-mobile" role="list" aria-label="${esc(group.name || 'Category')}">${mobileRows || '<p class="cp-compact-empty">No eligible players.</p>'}</div>
      </article>`;
    }).join('');

    panel.innerHTML = `
      <div class="cp-hub-ext-section">
        <h2 style="margin:0 0 4px 0">Special Prizes &amp; Categories</h2>
        <p style="margin:0;font-size:13px;color:#64748b">${groups.length} published ${groups.length === 1 ? 'category' : 'categories'}</p>
        <div class="cp-hub-prize-grid">${cards}</div>
      </div>`;
  };

  const ensureExtraTabs = data => {
    const nav = document.querySelector('.detail-tabs');
    if (!nav) return;

    const addTab = (id, label) => {
      if (nav.querySelector(`[data-cp-extra-tab="${id}"]`)) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'detail-tab';
      btn.setAttribute('role', 'tab');
      btn.dataset.cpExtraTab = id;
      btn.textContent = label;
      btn.addEventListener('click', () => {
        activeExtraTab = id;
        nav.querySelectorAll('.detail-tab').forEach(el => {
          const isMatch = el.dataset.cpExtraTab === id;
          el.classList.toggle('active', isMatch);
          el.setAttribute('aria-selected', isMatch ? 'true' : 'false');
        });
        const panel = document.getElementById('detailPanel');
        if (!panel) return;
        if (id === 'alphabetical') renderAlphabeticalPanel(panel, currentData);
        if (id === 'special-prizes') renderSpecialPrizesPanel(panel, currentData);
      });
      nav.appendChild(btn);
    };

    if (Array.isArray(data.players) && data.players.length > 0) {
      addTab('alphabetical', 'Alphabetical');
    }
    if (core.extractSpecialPrizeGroups(data).length > 0) {
      addTab('special-prizes', 'Special Prizes');
    }

    if (!nav.dataset.cpNativeTabListener) {
      nav.dataset.cpNativeTabListener = 'true';
      nav.addEventListener('click', event => {
        const nativeBtn = event.target.closest('[data-tab]');
        if (!nativeBtn) return;
        activeExtraTab = null;
        nav.querySelectorAll('[data-cp-extra-tab]').forEach(el => {
          el.classList.remove('active');
          el.setAttribute('aria-selected', 'false');
        });
      });
    }
  };

  const render = () => {
    renderQueued = false;
    if (!currentData) return;
    renderLiveBroadcastBadge(currentData);
    renderPinBoardBanner(currentData);
    ensureExtraTabs(currentData);
    if (!activeExtraTab) {
      renderFinalStandingsBadge(currentData);
    }
  };

  const queueRender = () => {
    if (renderQueued) return;
    renderQueued = true;
    window.requestAnimationFrame(render);
  };

  const capture = payload => {
    if (!payload || typeof payload !== 'object') return;
    if (Array.isArray(payload.players) && (payload.slug || payload.hubTournamentId || payload.name)) {
      currentData = payload;
      queueRender();
    }
  };

  const nativeFetch = window.fetch?.bind(window);
  if (nativeFetch) {
    window.fetch = async (...args) => {
      const response = await nativeFetch(...args);
      try {
        const clone = response.clone();
        const type = clone.headers.get('content-type') || '';
        if (type.includes('json')) clone.json().then(capture).catch(() => {});
      } catch (_) {}
      return response;
    };
  }

  const observer = new MutationObserver(queueRender);
  const beginObserve = () => {
    if (!document.documentElement) return;
    observer.observe(document.documentElement, { childList: true, subtree: true });
    queueRender();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', beginObserve, { once: true });
  } else {
    beginObserve();
  }
})();
