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

    splitOfficials(raw) {
      const value = String(raw ?? '').trim();
      if (!value) return [];
      return value
        .split(/[;\n\r]+/)
        .map(s => s.trim())
        .filter(Boolean);
    },

    // Keep the result vocabulary and finality checks aligned with the public header.
    isFinishedResult(result) {
      const value=String(result??'').toUpperCase().replace(/\s+/g,'').replace(/1\/2|0\.5/g,'½').replace(/:/g,'-');
      return ['1-0','0-1','½-½','½-0','0-½','0-0','1F-0F','0F-1F','0F-0F','+--','--+','PAB','1BYE','½BYE','0BYE'].includes(value);
    },

    isFinalStandings(data) {
      if(!data||typeof data!=='object')return false;
      if(data.schemaVersion==='team-1.0'&&data.team&&typeof data.team==='object'){
        const total=Number(data.team.roundCount)||0;
        const rounds=Array.isArray(data.team.rounds)?data.team.rounds:[];
        return Number.isSafeInteger(total)&&total>=1&&total<=99
          &&rounds.length===total&&rounds.every(r=>r&&r.closed===true)
          &&Number(data.team.rankingRound)===total
          &&Array.isArray(data.team.standings)&&data.team.standings.length>0;
      }
      if([data.standingsFinal,data.standings?.final,data.regulations?.finalStandings,data.tournament?.regulations?.finalStandings].includes(false))return false;
      const total=Number(data.rounds);
      if(!Number.isSafeInteger(total)||total<1||total>99)return false;
      const pairings=data.pairings||{};
      const published=Object.keys(pairings).filter(key=>/^[1-9]\d*$/.test(key)&&Number.isSafeInteger(Number(key))&&Array.isArray(pairings[key])&&pairings[key].length>0);
      if(published.length!==total)return false;
      for(let round=1;round<=total;round++){
        const pairs=pairings[String(round)];
        if(!Array.isArray(pairs)||!pairs.length||!pairs.every(p=>core.isFinishedResult(p?.result)))return false;
      }
      const standingsRound=Number(data.standings?.round??data.currentRound);
      return standingsRound===total&&Array.isArray(data.players)&&data.players.some(p=>/^=?[1-9]\d*$/.test(String(p?.rank??'').trim()));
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
        data.team?.pinBoard,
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

  if (!/^\/(?:index\.html|tournaments(?:\.html)?)?$/.test(window.location.pathname)) return;
  if (!new URLSearchParams(window.location.search).get('id')) return;

  let currentData = null;
  let activeExtraTab = null; // 'alphabetical' | 'special-prizes' | 'info' | null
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
    if (button) {
      document.dispatchEvent(new CustomEvent('cp:hub-player-selected', { detail: { key: button.dataset.cpHistoryKey } }));
      return;
    }
    const openInfo = event.target.closest?.('[data-cp-open-info]');
    if (openInfo) {
      const infoTab = document.querySelector('.detail-tabs [data-cp-extra-tab="info"]');
      if (infoTab) {
        infoTab.click();
        document.getElementById('detailPanel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        const extra = document.querySelector('.cp-detail-extra');
        if (extra) extra.open = true;
      }
    }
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
    const isStandingsHeading = document.querySelector('[data-tab="standings"]')?.getAttribute('aria-selected') === 'true';
    const existing = h2.querySelector('[data-cp-hub-final-pill]');
    if (!isStandingsHeading || !core.isFinalStandings(data)) {
      existing?.remove();
      return;
    }
    if (!existing) {
      const pill = document.createElement('span');
      pill.dataset.cpHubFinalPill = 'true';
      pill.className = 'cp-hub-final-pill';
      pill.textContent = 'Final';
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

  const renderInfoPanel = (panel, data) => {
    const staff = data?.staff && typeof data.staff === 'object' ? data.staff : {};
    const reg = data?.regulations && typeof data.regulations === 'object' ? data.regulations : {};
    const schedInfo = data?.scheduleInfo && typeof data.scheduleInfo === 'object' ? data.scheduleInfo : {};
    const contact = data?.contact && typeof data.contact === 'object' ? data.contact : {};
    const links = data?.links && typeof data.links === 'object' ? data.links : {};
    const isTeam = data?.schemaVersion === 'team-1.0' && data?.team && typeof data.team === 'object';
    const pairings = data?.pairings && typeof data.pairings === 'object' ? data.pairings : {};
    const publishedRounds = isTeam
      ? (Array.isArray(data.team.rounds) ? data.team.rounds.length : 0)
      : Object.keys(pairings).filter(k => /^\d+$/.test(k) && Array.isArray(pairings[k]) && pairings[k].length > 0).length;
    const totalRounds = Number(isTeam ? data.team.roundCount : data?.rounds) || 0;
    const roundsSummary = totalRounds
      ? `${publishedRounds || Number(data?.currentRound) || 0} / ${totalRounds} published`
      : (publishedRounds ? `${publishedRounds} published` : '—');

    const fideId = String(reg.fideEventId ?? data?.fideEventId ?? '').trim();
    const fideUrl = core.fideEventUrl(fideId);
    const websiteUrl = core.safeHttpUrl(links.website || data?.website || data?.url);
    const liveUrl = core.safeHttpUrl(links.live || data?.tournament?.links?.live);
    const email = String(contact.email || data?.email || '').trim();
    const phone = String(contact.phone || data?.phone || '').trim();
    const pin = core.extractPinBoard(data);

    const dlRows = items => items
      .filter(([, val]) => val !== null && val !== undefined && String(val).trim() !== '')
      .map(([label, val, rawHtml]) => `<div class="cp-info-row"><dt>${esc(label)}</dt><dd dir="auto">${rawHtml ? val : esc(val)}</dd></div>`)
      .join('');

    const overviewRows = dlRows([
      ['Tournament', data?.name],
      ['Location', data?.location ? `<a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(data.location)}" target="_blank" rel="noopener noreferrer">${esc(data.location)} ↗</a>` : '', true],
      ['Dates', data?.date],
      ['Federation', data?.federation],
      ...(isTeam ? [
        ['Teams', data.team.teams?.length ?? ''],
        ['Boards per match', data.team.boardCount ?? ''],
        ['Players', data?.playerCount ?? (data.team.teams || []).reduce((n, t) => n + (t.roster?.length || 0), 0)]
      ] : [
        ['Players', data?.playerCount ?? data?.players?.length ?? '']
      ]),
      ['Rounds', roundsSummary],
      ['Format', data?.format || reg.format],
      ['Pairing system', data?.pairingSystem || reg.pairingSystem],
      ['Rating type', data?.ratingType],
      ['FIDE rating', data?.fideRated === true ? 'FIDE Rated' : (reg.rating || '')],
      ['FIDE Event ID', fideUrl ? `<a href="${esc(fideUrl)}" target="_blank" rel="noopener noreferrer">${esc(fideId)} ↗</a>` : '', true],
      ['Time control', data?.timeControl || reg.timeControl],
      ['Default time', reg.defaultTime],
      ['Pairing-allocated bye', reg.pabPoints ? `${reg.pabPoints} pt` : '']
    ]);

    const tieBreakLabels = Array.isArray(data?.tieBreaks) && data.tieBreaks.length
      ? data.tieBreaks.map(tb => (typeof tb === 'string' ? tb : tb?.label)).filter(Boolean)
      : (Array.isArray(reg.tieBreaks) ? reg.tieBreaks.filter(Boolean) : []);
    const tieBreaksHtml = tieBreakLabels.length
      ? `<div class="cp-info-tb"><span class="cp-info-sublabel">Tie-breaks</span><div class="tiebreak-chips">${tieBreakLabels.map((label, i) => `<span>${i + 1}. ${esc(label)}</span>`).join('')}</div></div>`
      : '';

    const deputies = core.splitOfficials(staff.deputyArbiter || staff.deputyChiefArbiter);
    const arbiters = core.splitOfficials(staff.arbiter || staff.arbiters);
    const keyOfficialsRows = dlRows([
      ['Organizer', staff.organizer],
      ['Tournament director', staff.director],
      ['Chief arbiter', staff.chiefArbiter],
      ['Deputy chief arbiter', deputies.length > 1
        ? `<ul class="cp-official-list">${deputies.map(d => `<li dir="auto">${esc(d)}</li>`).join('')}</ul>`
        : (deputies[0] || ''), deputies.length > 1]
    ]);
    const arbitersHtml = arbiters.length
      ? `<div class="cp-info-arbiters"><span class="cp-info-sublabel">Arbiters (${arbiters.length})</span><ul class="cp-arbiter-grid">${arbiters.map(a => `<li class="cp-arbiter-item" dir="auto">${esc(a)}</li>`).join('')}</ul></div>`
      : '';
    const hasOfficials = Boolean(keyOfficialsRows || arbitersHtml);

    const contactRows = dlRows([
      ['Official website', websiteUrl ? `<a href="${esc(websiteUrl)}" target="_blank" rel="noopener noreferrer">${esc(websiteUrl)} ↗</a>` : '', true],
      ['Live broadcast', liveUrl ? `<a href="${esc(liveUrl)}" target="_blank" rel="noopener noreferrer">${esc(liveUrl)} ↗</a>` : '', true],
      ['Email', email ? `<a href="mailto:${esc(email)}">${esc(email)}</a>` : '', true],
      ['Phone', phone],
      ['Registration opens', schedInfo.registrationOpens],
      ['Registration closes', schedInfo.registrationCloses || reg.registrationDeadline],
      ['Entry fee', reg.entryFee],
      ['Maximum players', reg.maximumPlayers]
    ]);

    panel.innerHTML = `
      <div class="cp-hub-ext-section cp-info-panel">
        <div class="panel-heading"><div><h2>Tournament information</h2></div></div>
        <div class="cp-info-grid">
          <article class="cp-info-card">
            <h3>Event details</h3>
            <dl class="cp-info-dl">${overviewRows}</dl>
            ${tieBreaksHtml}
          </article>
          ${contactRows ? `<article class="cp-info-card"><h3>Contact &amp; links</h3><dl class="cp-info-dl">${contactRows}</dl></article>` : ''}
        </div>
        ${hasOfficials ? `<article class="cp-info-card cp-info-card-wide"><h3>Officials</h3>${keyOfficialsRows ? `<dl class="cp-info-dl cp-info-dl-officials">${keyOfficialsRows}</dl>` : ''}${arbitersHtml}</article>` : ''}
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
        if (id === 'info') renderInfoPanel(panel, currentData);
      });
      nav.appendChild(btn);
    };

    if (Array.isArray(data.players) && data.players.length > 0) {
      addTab('alphabetical', 'Alphabetical');
    }
    if (core.extractSpecialPrizeGroups(data).length > 0) {
      addTab('special-prizes', 'Special Prizes');
    }
    addTab('info', 'Info');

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
    const isTeam = payload.schemaVersion === 'team-1.0' && payload.team && typeof payload.team === 'object';
    if ((Array.isArray(payload.players) || isTeam) && (payload.slug || payload.hubTournamentId || payload.name)) {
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
