#!/usr/bin/env python3
"""Compact public player history, retaining the existing published results/rating analysis."""
from pathlib import Path
import sys

MARKER = "// hub-player-performance-v1"
HISTORY_OLD = '    content.innerHTML=`\n      <div class="player-modal-head">'
HISTORY_NEW = '''    // hub-player-performance-v1
    const mobileHistory=history.length?history.map((item,index)=>{
      const opp=item.opponent||{};
      const name=String(opp.name||'BYE');
      const bye=name.toUpperCase()==='BYE';
      const delta=ratingHistoryCell(ratingAnalysis?.games?.[index]||null,ratingAnalysis);
      return `<div class="cp-player-round" role="listitem">
        <div class="cp-player-round-number"><strong>R${esc(item.round)}</strong><small>${bye?'Bye':`Board ${esc(item.board||'—')}`}</small></div>
        <div class="cp-player-round-opponent"><strong>${opp.key?playerButton(opp):esc(name)}</strong><span>${bye?'':`<i class="piece-dot ${item.color.toLowerCase()}" aria-hidden="true"></i> ${esc(item.color)} · ${federationInline(opp.federation)} · ${Number(opp.rating)>0?esc(opp.rating):'Unrated'}`}</span></div>
        <div class="cp-player-round-score"><span class="history-result history-${esc(item.result.kind)}">${esc(item.result.label)}</span><small>FIDE ${delta}</small></div>
      </div>`;
    }).join(''):'<p class="cp-player-round-empty">No published games yet.</p>';
    content.innerHTML=`
      <div class="player-modal-head">'''
TABLE_OLD = '<div class="player-history-table-wrap"><table class="player-history-table"><thead><tr><th>Rnd</th><th>Board</th><th>Color</th><th>Opponent</th><th>Result</th><th>FIDE</th></tr></thead><tbody>${rows}</tbody></table></div>`;'
TABLE_NEW = '<section class="cp-player-history" aria-label="Round-by-round history"><h3>Round-by-round history</h3><div class="player-history-table-wrap"><table class="player-history-table"><thead><tr><th>Rnd</th><th>Board</th><th>Color</th><th>Opponent</th><th>Result</th><th>FIDE</th></tr></thead><tbody>${rows}</tbody></table></div><div class="cp-player-history-mobile" role="list" aria-label="Published rounds">${mobileHistory}</div></section>`;'
TITLE_OLD = '<span class="section-kicker">Player tournament history</span>'
TITLE_NEW = '<span class="section-kicker">Tournament performance</span>'
RANK_OLD = '<div class="player-modal-rank"><span>Rank</span><strong>${esc(player.rank||\'—\')}</strong><small>${formatPoints(player.points)} pts</small></div>'
RANK_NEW = '<div class="player-modal-rank"><div><span>Rank</span><strong>${esc(player.rank||\'—\')}</strong></div><div><span>Points</span><strong>${formatPoints(player.points)}</strong></div></div>'
KEY_OLD = "    modal.hidden=false;\n    document.body.classList.add('player-modal-open');"
KEY_NEW = "    modal.hidden=false;\n    modal.querySelector('.player-modal')?.scrollTo(0,0);\n    document.body.classList.add('player-modal-open');"
EVENT_OLD = "  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!document.getElementById('playerHistoryModal')?.hidden)closePlayerModal();});"
EVENT_NEW = EVENT_OLD + "\n  document.addEventListener('cp:hub-player-selected',event=>{if(detailData&&event.detail?.key)openPlayerModal(detailData,event.detail.key);});"
INITIAL_OLD = 'const hasInitial=Number.isFinite(Number(analysis.initialRating));'
INITIAL_NEW = 'const hasInitial=analysis.initialRating!=null&&Number.isFinite(Number(analysis.initialRating));'
REPLACEMENTS = [(HISTORY_OLD,HISTORY_NEW),(TABLE_OLD,TABLE_NEW),(TITLE_OLD,TITLE_NEW),(RANK_OLD,RANK_NEW),(KEY_OLD,KEY_NEW),(EVENT_OLD,EVENT_NEW),(INITIAL_OLD,INITIAL_NEW)]

def patch(source):
    if MARKER in source:
        for _, new in REPLACEMENTS:
            if source.count(new)!=1: raise ValueError('Incomplete player performance patch')
        return source
    for old,new in REPLACEMENTS:
        if source.count(old)!=1: raise ValueError('Unknown player history anchor: '+old[:100])
        source=source.replace(old,new,1)
    return source

if __name__=='__main__':
    path=Path(sys.argv[1])
    text=patch(path.read_text(encoding='utf-8'))
    assert patch(text)==text
    path.write_text(text,encoding='utf-8')
    print('Public Hub player performance layout installed')
