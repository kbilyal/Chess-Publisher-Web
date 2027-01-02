#!/usr/bin/env python3
"""Redesign the public Tournament Hub detail header (hub-header-v2).

- Replaces the redundant STATUS / FINAL hero box with truthful round progress
  (Rounds published / Current round / Scheduled rounds), distinguishing calendar
  status from publication progress and never labelling incomplete rounds final.
- Surfaces key Officials (Organizer, Chief arbiter, Deputy chief arbiter,
  Arbiter count) and Contact/Website directly inside the header card without
  requiring a click, while formatting multi-entry official lists cleanly.
- Renders published Pin Board notices synchronously between the header card
  and view tabs (with zero flash and privacy-preserving suppression when unset).

Runs idempotently after patch-hub-schedule-info.py.
"""
from pathlib import Path
import re
import sys

MARKER = "// hub-header-v2"

SMART_ROUND_BLOCK = r"""  // hub-header-v2
  function hubSplitOfficials(raw){
    if(!hasValue(raw))return [];
    return String(raw)
      .split(/[;\n\r]+/)
      .map(s=>s.trim())
      .filter(Boolean);
  }

  // hub-publication-accuracy-v3: public snapshots, not organizer counters.
  function hubPublishedRounds(data){
    return availableRounds(data);
  }

  function hubIsTrulyFinal(data){
    if(!data||typeof data!=='object')return false;
    if([data.standingsFinal,data.standings?.final,data.regulations?.finalStandings,data.tournament?.regulations?.finalStandings].includes(false))return false;
    const total=Number(data.rounds);
    if(!Number.isSafeInteger(total)||total<1||total>99)return false;
    const published=hubPublishedRounds(data);
    if(published.length!==total)return false;
    for(let round=1;round<=total;round++){
      const pairs=data.pairings?.[String(round)];
      if(!Array.isArray(pairs)||!pairs.length||!pairs.every(p=>isFinishedResult(p?.result)))return false;
    }
    const standingsRound=Number(data.standings?.round??data.currentRound);
    return standingsRound===total&&Array.isArray(data.players)&&data.players.some(p=>/^=?[1-9]\d*$/.test(String(p?.rank??'').trim()));
  }

  function hubDetailStatusLabel(data){
    const st=statusClass(data?.status);
    if(st==='completed')return hubIsTrulyFinal(data)?'Completed':'Ended';
    return statusLabel(data?.status);
  }

  function hubSafeHttpUrl(raw){
    const value=String(raw??'').trim();
    if(!value)return '';
    try{
      const parsed=new URL(value,'https://chess-publisher.org');
      return parsed.protocol==='https:'||parsed.protocol==='http:'?parsed.href:'';
    }catch(_){return '';}
  }

  function hubShortHost(url){
    try{
      const u=new URL(url);
      return u.hostname.replace(/^www\./i,'')+(u.pathname&&u.pathname!=='/'?u.pathname.replace(/\/$/,''):'');
    }catch(_){return url;}
  }

  function hubExtractPinBoard(data){
    if(!data||typeof data!=='object')return null;
    const candidates=[
      data.pinBoard,
      data.tournament?.pinBoard,
      data.regulations?.pinBoard,
      data.tournament?.regulations?.pinBoard
    ];
    for(const candidate of candidates){
      if(!candidate)continue;
      if(typeof candidate==='string'){
        const text=candidate.replace(/^\s*#+\s*/,'').trim();
        if(text)return {text,updatedAt:null};
        continue;
      }
      if(typeof candidate==='object'&&!Array.isArray(candidate)){
        if(candidate.enabled===false)continue;
        const text=String(candidate.text??'').replace(/^\s*#+\s*/,'').trim();
        if(text){
          return {
            text,
            updatedAt:typeof candidate.updatedAt==='string'&&candidate.updatedAt.trim()?candidate.updatedAt.trim():null
          };
        }
      }
    }
    return null;
  }

  function hubFormatPinBoardHtml(rawText){
    const escaped=esc(String(rawText??''));
    return escaped.replace(/\bhttps?:\/\/[^\s<>"']+/gi,match=>{
      const trimmed=match.replace(/[.,;:!?)]+$/,'');
      const trailing=match.slice(trimmed.length);
      const safe=hubSafeHttpUrl(trimmed);
      if(!safe)return match;
      return `<a href="${esc(safe)}" target="_blank" rel="noopener noreferrer">${trimmed} ↗</a>${trailing}`;
    });
  }

  function renderPinBoardHtml(data){
    const pin=hubExtractPinBoard(data);
    if(!pin)return '';
    const updated=pin.updatedAt?`<span class="cp-hub-pinboard-time">Updated ${esc(relativeTime(pin.updatedAt))}</span>`:'';
    return `<section class="cp-hub-pinboard" data-cp-hub-pin-board="v1" data-cp-pin-text="${esc(pin.text)}" role="region" aria-label="Pin board">
      <div class="cp-hub-pinboard-head">
        <span class="cp-hub-pinboard-title"><span class="cp-hub-pinboard-icon" aria-hidden="true">📌</span><strong>Pin Board</strong></span>
        ${updated}
      </div>
      <div class="cp-hub-pinboard-body" dir="auto">${hubFormatPinBoardHtml(pin.text)}</div>
    </section>`;
  }

  function formatDisplayValue(data){
    const fmt=String(data?.format||'').trim();
    const rating=String(data?.ratingType||'').trim();
    if(fmt&&rating&&!fmt.toLowerCase().includes(rating.toLowerCase())){
      return `${fmt} · ${rating}`;
    }
    return fmt||rating||'—';
  }

  function mobileRoundPillHtml(data){
    const status=statusClass(data?.status);
    const total=Number(data?.rounds)||0;
    const published=hubPublishedRounds(data).length;
    const current=Number(data?.currentRound)||0;
    if(status==='live'&&current>0){
      return `<span class="cp-mobile-round-pill">Round <strong>${esc(current)}${total?` / ${esc(total)}`:''}</strong></span>`;
    }
    if(status==='upcoming'&&!published&&total){
      return `<span class="cp-mobile-round-pill"><strong>${esc(total)}</strong> rounds</span>`;
    }
    if(published||total){
      return `<span class="cp-mobile-round-pill">Published <strong>${esc(published)}${total?` / ${esc(total)}`:''}</strong></span>`;
    }
    return '';
  }

  function headerQuickInfoBar(data){
    const s=data?.staff&&typeof data.staff==='object'?data.staff:{};
    const organizer=String(s.organizer||'').trim();
    const chief=String(s.chiefArbiter||'').trim();
    const deputies=hubSplitOfficials(s.deputyArbiter||s.deputyChiefArbiter);
    const arbiters=hubSplitOfficials(s.arbiter||s.arbiters);
    const website=hubSafeHttpUrl(data?.website||data?.url||data?.links?.website);
    const email=String(data?.contact?.email||data?.email||'').trim();
    const items=[];
    if(organizer){
      items.push(`<div class="cp-qi-item cp-qi-primary"><span>Organizer</span><strong dir="auto">${esc(organizer)}</strong></div>`);
    }
    if(chief){
      items.push(`<div class="cp-qi-item cp-qi-primary"><span>Chief arbiter</span><strong dir="auto">${esc(chief)}</strong></div>`);
    }
    if(deputies.length){
      const label=deputies.length>1?`${deputies[0]} (+${deputies.length-1})`:deputies[0];
      items.push(`<div class="cp-qi-item cp-qi-secondary"><span>Deputy arbiter</span><strong dir="auto" title="${esc(deputies.join('; '))}">${esc(label)}</strong></div>`);
    }
    if(arbiters.length){
      items.push(`<div class="cp-qi-item cp-qi-secondary"><span>Arbiters</span><strong><button type="button" class="cp-qi-jump" data-cp-open-info="true">${esc(arbiters.length)} listed ›</button></strong></div>`);
    }
    if(website){
      items.push(`<div class="cp-qi-item cp-qi-secondary"><span>Website</span><strong><a href="${esc(website)}" target="_blank" rel="noopener noreferrer">${esc(hubShortHost(website))} ↗</a></strong></div>`);
    }
    if(email){
      items.push(`<div class="cp-qi-item cp-qi-secondary"><span>Contact</span><strong><a href="mailto:${esc(email)}">${esc(email)}</a></strong></div>`);
    }
    if(!items.length)return '';
    return `<div class="cp-header-info-bar" aria-label="Tournament key information">${items.join('')}</div>`;
  }

  function smartRoundBox(data){
    const status=statusClass(data.status);
    const published=hubPublishedRounds(data).length;
    const current=Number(data.currentRound)||0;
    const total=Number(data.rounds)||0;
    if(status==='live'&&current>0){
      const main=total?`${esc(current||'—')} / ${esc(total)}`:`${esc(current||'—')}`;
      return `<div class="detail-round detail-round-smart detail-round-live"><span>Current round</span><strong>${main}</strong><small><i class="cp-round-live-dot" aria-hidden="true"></i>Live tournament</small></div>`;
    }
    if(published>0||status==='completed'&&total>0){
      const shown=published;
      const main=total?`${esc(shown)} / ${esc(total)}`:`${esc(shown)}`;
      let caption='<small>Published</small>';
      if(!published){
        caption='<small>No rounds published</small>';
      }else if(hubIsTrulyFinal(data)){
        caption='<small class="cp-round-state-complete">All rounds completed</small>';
      }else if(total>0&&shown<total&&status==='completed'){
        caption='<small class="cp-round-state-partial">Partial results</small>';
      }else if(total>0&&shown<total){
        caption='<small>In progress</small>';
      }
      return `<div class="detail-round detail-round-smart"><span>Rounds published</span><strong>${main}</strong>${caption}</div>`;
    }
    return `<div class="detail-round detail-round-smart"><span>Scheduled rounds</span><strong>${total?esc(total):'—'}</strong><small>${status==='completed'?'No rounds published':status==='upcoming'?'Not started':esc(statusLabel(data.status))}</small></div>`;
  }

"""

HEADER_INFO_OLD = """      const main=kind==='contact'?linkOrText(item.value,item.value):kind==='location'?locationLink(item.value):`<span>${esc(item.value)}</span>`;
      return `<li><span>${esc(item.label)}</span><strong>${main}</strong></li>`;"""

HEADER_INFO_NEW = """      let main;
      if(kind==='contact'){
        main=linkOrText(item.value,item.value);
      }else if(kind==='location'){
        main=locationLink(item.value);
      }else{
        const parts=typeof hubSplitOfficials==='function'?hubSplitOfficials(item.value):[];
        main=parts.length>1?`<ul class="cp-official-list">${parts.map(p=>`<li dir="auto">${esc(p)}</li>`).join('')}</ul>`:`<span>${esc(item.value)}</span>`;
      }
      return `<li><span>${esc(item.label)}</span><strong>${main}</strong></li>`;"""

RENDER_HEADER_OLD = """      <section class="detail-header status-theme-${status}">
        <div class="detail-header-main">
          <div>
            <div class="detail-status-row"><span class="status-badge status-${status}">${status==='live'?'<i class="status-pulse"></i>':''}${esc(statusLabel(data.status))}</span>${status==='live'?`<span class="detail-status-text">${esc(detailStatusText(data))}</span>`:''}</div>
            <h1>${esc(display.title||data.name)}</h1>
            ${display.subtitle?`<p class="detail-event-subtitle">${esc(display.subtitle)}</p>`:''}
            <div class="detail-event-context">${hasValue(data.location)?locationLink(data.location):''}${hasValue(data.location)&&hasValue(data.date)?' <span class="meta-separator">·</span> ':''}${hasValue(data.date)?`<span>${esc(data.date)}</span>`:''}</div>
            <div class="event-chips">${headerBadges(data,display.subtitle)}</div>
          </div>
          ${smartRoundBox(data)}
        </div>
        <div class="detail-meta-grid">
          <div><span>Players</span><strong>${esc(players)}</strong></div>
          <div><span>Format</span><strong>${esc(data.format||'—')}</strong></div>
          <div><span>Time control</span><strong>${esc(data.timeControl||'—')}</strong></div>
          <div><span>Federation</span><strong>${federationBadge(data.federation,'fed-badge-header')}</strong></div>
        </div>
        ${headerExtraSections(data)}
      </section>
      <div class="detail-tabs-wrap">"""

RENDER_HEADER_NEW = """      <section class="detail-header cp-header-v2 status-theme-${status}">
        <div class="detail-header-main">
          <div class="detail-header-identity">
            <div class="detail-status-row"><span class="status-badge status-${status}">${status==='live'?'<i class="status-pulse"></i>':''}${esc(hubDetailStatusLabel(data))}</span>${status==='live'?`<span class="detail-status-text">${esc(detailStatusText(data))}</span>`:''}${mobileRoundPillHtml(data)}</div>
            <h1>${esc(display.title||data.name)}</h1>
            ${display.subtitle?`<p class="detail-event-subtitle">${esc(display.subtitle)}</p>`:''}
            <div class="detail-event-context">${hasValue(data.location)?locationLink(data.location):''}${hasValue(data.location)&&hasValue(data.date)?' <span class="meta-separator">·</span> ':''}${hasValue(data.date)?`<span>${esc(data.date)}</span>`:''}</div>
            <div class="event-chips">${headerBadges(data,display.subtitle)}</div>
          </div>
          ${smartRoundBox(data)}
        </div>
        <div class="detail-meta-grid">
          <div><span>Players</span><strong>${esc(players)}</strong></div>
          <div><span>Format</span><strong>${esc(formatDisplayValue(data))}</strong></div>
          <div><span>Time control</span><strong>${esc(data.timeControl||'—')}</strong></div>
          <div><span>Federation</span><strong>${federationBadge(data.federation,'fed-badge-header')}</strong></div>
        </div>
        ${headerQuickInfoBar(data)}
        ${headerExtraSections(data)}
      </section>
      ${renderPinBoardHtml(data)}
      <div class="detail-tabs-wrap">"""
# Live redeploys already include the team-aware header meta written by patch-hub-team-tournaments.py.
RENDER_HEADER_TEAM = RENDER_HEADER_NEW.replace(
    "          <div><span>Players</span><strong>${esc(players)}</strong></div>\n"
    "          <div><span>Format</span><strong>${esc(formatDisplayValue(data))}</strong></div>",
    "          <div><span>${isTeamTournament(data)?'Teams':'Players'}</span><strong>${isTeamTournament(data)?`${esc(data.team.teams?.length??0)} · ${esc(players)} players`:esc(players)}</strong></div>\n"
    "          <div><span>Format</span><strong>${esc(formatDisplayValue(data))}${isTeamTournament(data)&&data.team.boardCount?` · ${esc(data.team.boardCount)} boards`:''}</strong></div>",
    1,
)


def patch(source: str) -> str:
    # 1. Replace smartRoundBox block (idempotent across v1 and v2)
    smart_pattern = re.compile(
        r"^  (?:// hub-header-v2\n)?[\s\S]*?function smartRoundBox\(data\)\{[\s\S]*?(?=^  function startingListSummary\(players\)\{)",
        re.M,
    )
    # Narrow the search specifically starting from either // hub-header-v2 or function smartRoundBox(data){
    if MARKER in source:
        start_idx = source.index("  " + MARKER)
    else:
        start_idx = source.index("  function smartRoundBox(data){")
    end_idx = source.index("  function startingListSummary(players){", start_idx)
    source = source[:start_idx] + SMART_ROUND_BLOCK + source[end_idx:]

    # 2. Format multi-entry officials inside headerInfoSection
    if HEADER_INFO_NEW not in source:
        if source.count(HEADER_INFO_OLD) != 1:
            raise ValueError("Expected exactly one headerInfoSection formatting anchor")
        source = source.replace(HEADER_INFO_OLD, HEADER_INFO_NEW, 1)

    # 3. Upgrade renderTournament header card + synchronous Pin Board
    if RENDER_HEADER_NEW not in source and RENDER_HEADER_TEAM not in source:
        if source.count(RENDER_HEADER_OLD) != 1:
            raise ValueError("Expected exactly one renderTournament detail-header anchor")
        source = source.replace(RENDER_HEADER_OLD, RENDER_HEADER_NEW, 1)

    # Verify markers and zero redundant STATUS FINAL box
    if source.count(MARKER) != 1:
        raise ValueError("Expected exactly one hub-header-v2 marker")
    if "<span>Status</span><strong>FINAL</strong>" in source:
        raise ValueError("Redundant STATUS FINAL block must not remain")
    return source


if __name__ == "__main__":
    p = Path(sys.argv[1])
    updated = patch(p.read_text(encoding="utf-8"))
    if patch(updated) != updated:
        raise SystemExit("Header redesign patch is not idempotent")
    p.write_text(updated, encoding="utf-8")
    print("Public Hub header v2 redesign, quick info bar, and synchronous Pin Board installed or updated")
