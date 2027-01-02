#!/usr/bin/env python3
"""Add responsive schedule rows and concise, publication-aware detail labels.

The public detail response, chess values, desktop rows, and existing event
handlers are unchanged. Strict exact anchors and repeat application checks
prevent an unknown production baseline from being silently overwritten.
"""
from pathlib import Path
import sys

MARKER = "// hub-compact-detail-v1"
SCHEDULE_ANCHOR = "    return `<div class=\"panel-heading\"><div><span class=\"section-kicker\">Tournament program</span><h2>Schedule</h2><p>Published directly from Chess-Publisher.</p></div></div>${keyHtml}${table}${hasValue(meta.notes)?"
SCHEDULE_NEW = '''    // hub-compact-detail-v1
    const mobile=rows.length?`<div class="cp-compact-mobile cp-schedule-list" role="list" aria-label="Tournament schedule">${rows.map((row,index)=>`<div class="cp-compact-row cp-schedule-row" role="listitem"><span class="cp-compact-number">${esc(row.no||index+1)}</span><div class="cp-compact-primary"><strong dir="auto">${esc(row.event||'—')}</strong><time>${esc(scheduleTime(row.dateTime))}</time>${hasValue(row.description)?preformatted(row.description):''}</div></div>`).join('')}</div>`:'';
    return `<div class="panel-heading"><div><h2>Schedule</h2></div></div>${keyHtml}<div class="cp-compact-desktop">${table}</div>${mobile}${hasValue(meta.notes)?'''

PAIRS_OLD = "    const status=round<current?'Completed':round===current&&String(data?.status||'').toLowerCase()==='live'?'Current round':'Scheduled';"
PAIRS_LEGACY = """    const publishedPairs=data.pairings?.[String(round)]||[];
    const status=publishedPairs.length&&publishedPairs.every(p=>isFinishedResult(p.result))?'Completed':round<current?'Completed':round===current&&String(data?.status||'').toLowerCase()==='live'?'Current round':publishedPairs.some(p=>isFinishedResult(p.result))?'Results recorded':'Scheduled';"""
PAIRS_NEW = """    const publishedPairs=data.pairings?.[String(round)]||[];
    const status=publishedPairs.length&&publishedPairs.every(p=>isFinishedResult(p?.result))?'Completed':publishedPairs.length&&round===current&&String(data?.status||'').toLowerCase()==='live'?'Current round':publishedPairs.some(p=>isFinishedResult(p?.result))?'Results recorded':publishedPairs.length?'Pending results':'Scheduled';"""
# Live redeploys already include the team-aware status written by patch-hub-team-tournaments.py.
PAIRS_TEAM = """    const teamRound=data?.schemaVersion==='team-1.0'&&Array.isArray(data?.team?.rounds)?data.team.rounds.find(r=>Number(r?.number)===Number(round)):null;
    const publishedPairs=data.pairings?.[String(round)]||[];
    const status=teamRound?(teamRound.closed?'Completed':(Array.isArray(teamRound.matches)&&teamRound.matches.length&&teamRound.matches.every(m=>m?.score!=null)?'Completed':(Array.isArray(teamRound.matches)&&teamRound.matches.some(m=>m?.score!=null)?'Results recorded':(Number(round)===current&&String(data?.status||'').toLowerCase()==='live'?'Current round':'Pending results')))):(publishedPairs.length&&publishedPairs.every(p=>isFinishedResult(p?.result))?'Completed':publishedPairs.length&&round===current&&String(data?.status||'').toLowerCase()==='live'?'Current round':publishedPairs.some(p=>isFinishedResult(p?.result))?'Results recorded':publishedPairs.length?'Pending results':'Scheduled');"""
AVAILABLE_OLD = """  function availableRounds(data){
    return Object.keys(data.pairings||{}).map(Number).filter(Number.isFinite).sort((a,b)=>b-a);
  }"""
AVAILABLE_NEW = r"""  function availableRounds(data){
    return Object.keys(data.pairings||{}).filter(key=>/^[1-9]\d*$/.test(key)&&Number.isSafeInteger(Number(key))&&Array.isArray(data.pairings[key])&&data.pairings[key].length>0).map(Number).sort((a,b)=>b-a);
  }"""
AVAILABLE_TEAM = r"""  function availableRounds(data){
    if(data&&data.schemaVersion==='team-1.0'&&data.team&&typeof data.team==='object')return (data.team.rounds||[]).map(r=>Number(r.number)).filter(n=>Number.isSafeInteger(n)&&n>=1).sort((a,b)=>b-a);
    return Object.keys(data.pairings||{}).filter(key=>/^[1-9]\d*$/.test(key)&&Number.isSafeInteger(Number(key))&&Array.isArray(data.pairings[key])&&data.pairings[key].length>0).map(Number).sort((a,b)=>b-a);
  }"""
LABEL_OLD = "completed:'Completed',published:'Published'"
LABEL_NEW = "completed:'Ended',published:'Published'"
RESULT_OLD = "  const isFinishedResult=value=>{const v=String(value??'').trim();return v&&v!=='-'&&v!=='*';};"
RESULT_NEW = r"""  const isFinishedResult=value=>{
    const v=String(value??'').toUpperCase().replace(/\s+/g,'').replace(/1\/2|0\.5/g,'½').replace(/:/g,'-');
    return ['1-0','0-1','½-½','½-0','0-½','0-0','1F-0F','0F-1F','0F-0F','+--','--+','PAB','1BYE','½BYE','0BYE'].includes(v);
  };"""
ROUND_OLD = "if(status==='completed')return `<div class=\"detail-round detail-round-smart\"><span>Status</span><strong>FINAL</strong><small>${total?`${esc(total)} / ${esc(total)} rounds`:'Completed'}</small></div>`;"
ROUND_NEW = "if(status==='completed')return `<div class=\"detail-round detail-round-smart\"><span>Status</span><strong>FINAL</strong><small>${total?`${esc(availableRounds(data).length)} / ${esc(total)} rounds published`:'Completed'}</small></div>`;"

REGS_OLD='<span class="section-kicker">Published by organizer</span><h2>Regulations</h2><p>Unicode text, Cyrillic and emoji are preserved exactly as published.</p>'
REGS_NEW='<h2>Regulations</h2>'
PAIR_COPY_OLD=" · results update in this view</p>"
PAIR_COPY_NEW="</p>"

EXTRA_OLD = """    const locationItems=hasValue(data?.location)?[{label:'Location',value:String(data.location)}]:[];
    const sections=[
      headerInfoSection('Location',locationItems,{kind:'location'}),"""
EXTRA_NEW = """    const sections=["""
DETAILS_OLD = """return `<div class="detail-extra-grid">${sections.join('')}</div>`;"""
DETAILS_NEW = """return `<details class="cp-detail-extra"><summary>Tournament information</summary><div class="detail-extra-grid">${sections.join('')}</div></details>`;"""
DETAIL_STATUS_OLD = '<span class="detail-status-text">${esc(detailStatusText(data))}</span>'
DETAIL_STATUS_NEW = "${status==='live'?`<span class=\"detail-status-text\">${esc(detailStatusText(data))}</span>`:''}"
SEARCH_OLD = "'Search player, board, federation or result'"
SEARCH_NEW = "'Search pairings'"
PAIR_STATUS_OLD = "status==='Current round'?'current':status.toLowerCase()"
PAIR_STATUS_LEGACY = "status==='Current round'?'current':status==='Results recorded'?'recorded':status.toLowerCase()"
PAIR_STATUS_NEW = "status==='Current round'?'current':status==='Results recorded'?'recorded':status==='Pending results'?'scheduled':status.toLowerCase()"
INFO_HEAD_OLD = '<span class="section-kicker">Tournament info</span><h3>${esc(title)}</h3>'
INFO_HEAD_NEW = '<h3>${esc(title)}</h3>'

def once(source, old, new):
    if source.count(old)!=1:
        raise ValueError(f'Expected exactly one detail layout anchor: {old[:110]!r}')
    return source.replace(old,new,1)

def migrate(source, old, legacy, new):
    if source.count(new)==1:
        return source
    # Later team patches rewrite pairing status and availableRounds. Leave those live forms intact.
    if new==PAIRS_NEW and source.count(PAIRS_TEAM)==1:
        return source
    if new==AVAILABLE_NEW and source.count(AVAILABLE_TEAM)==1:
        return source
    for anchor in (legacy,old):
        if anchor and source.count(anchor)==1:
            return once(source,anchor,new)
    raise ValueError(f'Unknown publication accuracy anchor: {old[:110]!r}')

def patch(source):
    for old,legacy,new in [
        (PAIRS_OLD,PAIRS_LEGACY,PAIRS_NEW),
        (PAIR_STATUS_OLD,PAIR_STATUS_LEGACY,PAIR_STATUS_NEW),
        (RESULT_OLD,None,RESULT_NEW),
        (AVAILABLE_OLD,None,AVAILABLE_NEW),
        (LABEL_OLD,None,LABEL_NEW),
    ]:
        source=migrate(source,old,legacy,new)
    if MARKER in source:
        required = (
            [SCHEDULE_NEW, PAIR_STATUS_NEW, INFO_HEAD_NEW]
            if "// hub-header-v2" in source
            else [SCHEDULE_NEW, ROUND_NEW, DETAILS_NEW, DETAIL_STATUS_NEW, PAIR_STATUS_NEW, INFO_HEAD_NEW]
        )
        if source.count(PAIRS_NEW)+source.count(PAIRS_TEAM)!=1:
            raise ValueError("Existing detail patch is incomplete or duplicated")
        for expected in required:
            if source.count(expected)!=1:
                raise ValueError("Existing detail patch is incomplete or duplicated")
        return source
    for old,new in [(SCHEDULE_ANCHOR,SCHEDULE_NEW),(ROUND_OLD,ROUND_NEW),(REGS_OLD,REGS_NEW),(PAIR_COPY_OLD,PAIR_COPY_NEW),(EXTRA_OLD,EXTRA_NEW),(DETAILS_OLD,DETAILS_NEW),(DETAIL_STATUS_OLD,DETAIL_STATUS_NEW),(SEARCH_OLD,SEARCH_NEW),(INFO_HEAD_OLD,INFO_HEAD_NEW)]:
        source=once(source,old,new)
    # The same instruction appears in both player tables, intentionally retained:
    # player history is useful and not obvious to every visitor.
    return source

if __name__=='__main__':
    p=Path(sys.argv[1])
    s=patch(p.read_text(encoding='utf-8'))
    if patch(s)!=s: raise SystemExit('Detail layout patch is not idempotent')
    p.write_text(s,encoding='utf-8')
    print('Public Hub compact detail views installed or updated')
