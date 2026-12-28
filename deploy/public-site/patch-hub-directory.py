#!/usr/bin/env python3
"""Install the compact directory into the materialized Hub script.

Only the public directory renderer and its empty state are replaced. Detail,
calendar, API, refresh, search, filters and deep links remain authoritative.
Repeated application is deterministic; unknown baselines fail closed.
"""
from pathlib import Path
import re
import sys

RENDERER = r"""  // hub-compact-directory-v1
  function renderTournamentCard(t){
    const status=statusClass(t.status);
    const name=t.name||'Untitled tournament';
    const fed=String(t.federation||'').trim();
    const meta=[fed?federationBadge(fed,'fed-badge-log'):'',t.location?'<span dir="auto">'+esc(t.location)+'</span>':'',t.format?'<span>'+esc(t.format)+'</span>':'',t.timeControl?'<span>'+esc(t.timeControl)+'</span>':''].filter(Boolean).join('<span class="cp-directory-separator" aria-hidden="true">·</span>');
    const players=t.playerCount??t.players?.length;
    const playerText=players==null||players===''?'—':esc(players);
    const rounds=roundsText(t);
    const date=tournamentDateBlock(t).replace(/<span>/g,' – ').replace(/<\/span>/g,'');
    const updated=logDateTime(t.updatedAt||t.lastUpdatedAt||t.publishedAt||t.createdAt);
    const properties=propertyBadges(t);
    return `<a class="cp-directory-row status-${status}" href="/tournaments?id=${encodeURIComponent(t.id||t.slug)}">
      <div class="cp-directory-name"><strong dir="auto">${esc(name)}</strong>${meta?`<small>${meta}</small>`:''}</div>
      <div class="cp-directory-date"><span>${date==='—'?'Date not set':date}</span>${updated==='—'?'':`<small title="Last updated">Updated ${esc(updated)}</small>`}</div>
      <div class="cp-directory-stats"><span><strong>${playerText}</strong> players</span><span>${rounds==='—'?'Rounds not set':`Round <strong>${rounds}</strong>`}</span></div>
      <div class="cp-directory-state"><span class="cp-directory-status status-${status}">${esc(statusLabel(status))}</span><div class="cp-directory-properties">${properties}</div></div>
      <span class="cp-directory-chevron" aria-hidden="true">›</span>
    </a>`;
  }

"""

EMPTY = '''      listEl.innerHTML=`<div class="empty-tournaments cp-directory-empty"><h3>${tournaments.length?'No tournaments match this selection.':'No public tournaments yet.'}</h3><p>${tournaments.length?'Try changing your search or filters.':'Published tournaments will appear here.'}</p>${tournaments.length?'<button class="button button-secondary" type="button" data-clear-federation-empty>Clear filters</button>':''}</div>`;
      listEl.querySelector('[data-clear-federation-empty]')?.addEventListener('click',()=>{activeFederation='';activeFilter='all';if(search)search.value='';filterButtons.forEach(b=>b.classList.toggle('active',b.dataset.filter==='all'));updateFederationUrl('');renderDirectory();});'''

LIST = '''    listEl.innerHTML=`<div class="cp-directory-list"><div class="cp-directory-head" aria-hidden="true"><div>Tournament</div><div>Dates / updated</div><div>Players / rounds</div><div>Status</div><div></div></div><div class="cp-directory-body">${shown.map(renderTournamentCard).join('')}</div></div>`;'''

def patch(source):
    start = re.compile(r'^  (?:// hub-compact-directory-v1\n  )?function renderTournamentCard\(t\)\{.*?(?=^  function tournamentUpdatedValue\(t\)\{)',re.M|re.S)
    source, n = start.subn(lambda _: RENDERER, source)
    if n != 1:
        raise ValueError(f'Expected exactly one directory renderer; found {n}')
    source, n = re.subn(
        r'^      listEl\.innerHTML=`<div class="empty-tournaments(?: cp-directory-empty)?">.*?^      listEl\.querySelector\(\'\[data-clear-federation-empty\]\'\).*?;(?=\n      return;)',
        lambda _:EMPTY, source, flags=re.M|re.S)
    if n != 1:
        raise ValueError(f'Expected exactly one empty directory renderer; found {n}')
    source, n = re.subn(
        r'^    listEl\.innerHTML=`<div class="(?:tournament-log|cp-directory-list)">[^\n]*\$\{shown\.map\(renderTournamentCard\)\.join\(\'\'\)\}[^\n]*`;',
        lambda _:LIST, source, flags=re.M)
    if n != 1:
        raise ValueError(f'Expected exactly one directory list; found {n}')
    return source

if __name__ == '__main__':
    path = Path(sys.argv[1])
    source = patch(path.read_text(encoding='utf-8'))
    if patch(source) != source:
        raise SystemExit('Compact directory patch is not idempotent')
    path.write_text(source, encoding='utf-8')
    print('Public Hub compact directory installed or updated')
