#!/usr/bin/env python3
"""Add native Team Tournament Hub support (schemaVersion === 'team-1.0') to site/tournaments.js.

- Normalizes both minimal and metadata-enriched team-1.0 API payloads cleanly.
- Renders Teams & Rosters, Team Match Pairings + Board-by-Board Results, Team Standings,
  Team Schedule (with lineup deadlines), Regulations (with official attachment download),
  Pin Board, Officials, and Contact on https://chess-publisher.org/tournaments?id=<slug>.
- Keeps all Individual tournament rendering paths untouched and runs idempotently.
"""
from pathlib import Path
import sys

MARKER = "// hub-team-tournaments-v1"

TEAM_HELPERS = r"""  // hub-team-tournaments-v1
  function isTeamTournament(data){
    return Boolean(data&&data.schemaVersion==='team-1.0'&&data.team&&typeof data.team==='object');
  }

  function teamFormatResult(code){
    switch(String(code||'')){
      case 'whiteWin':return '1 – 0';
      case 'blackWin':return '0 – 1';
      case 'draw':return '½ – ½';
      case 'whiteForfeitWin':case 'whiteVacancyWin':return '+ – -';
      case 'blackForfeitWin':case 'blackVacancyWin':return '- – +';
      case 'doubleForfeit':case 'bothVacant':return '0F – 0F';
      default:return '—';
    }
  }

  function teamPlayerScoreContribution(code,isWhite){
    switch(String(code||'')){
      case 'whiteWin':case 'whiteForfeitWin':case 'whiteVacancyWin':return isWhite?1:0;
      case 'blackWin':case 'blackForfeitWin':case 'blackVacancyWin':return isWhite?0:1;
      case 'draw':return 0.5;
      case 'doubleForfeit':case 'bothVacant':return 0;
      default:return null;
    }
  }

  function teamFormatHalves(halves){
    const n=Number(halves);
    if(!Number.isFinite(n))return '0';
    return Number.isInteger(n/2)?String(n/2):(n/2).toFixed(1);
  }

  function teamFormatMatchScore(score,primary){
    if(!score||!score.first||!score.second)return 'Pending';
    const mp=`${esc(score.first.matchPoints)} – ${esc(score.second.matchPoints)} MP`;
    const gp=`${esc(teamFormatHalves(score.first.gameHalves))} – ${esc(teamFormatHalves(score.second.gameHalves))} GP`;
    return primary==='gamePoints'?`${gp} · ${mp}`:`${mp} · ${gp}`;
  }

  function teamFormatDateRange(start,end){
    const s=logDateOnly(start);
    const e=logDateOnly(end);
    if(s&&e&&s!==e)return `${s} – ${e}`;
    return s||'';
  }

  function teamUnpairedLabel(reason){
    return ({swissBye:'Pairing bye',rest:'Rest (odd field)',absent:'Absent',withdrawn:'Withdrawn'}[String(reason||'')]||String(reason||'Unpaired'));
  }

  function teamIsTrulyFinal(data){
    if(!isTeamTournament(data))return false;
    const team=data.team;
    const total=Number(team.roundCount)||0;
    if(!Number.isSafeInteger(total)||total<1||total>99)return false;
    const rounds=Array.isArray(team.rounds)?team.rounds:[];
    if(rounds.length!==total||!rounds.every(r=>r&&r.closed===true))return false;
    return Number(team.rankingRound)===total&&Array.isArray(team.standings)&&team.standings.length>0;
  }

  function normalizeTeamTournamentData(data){
    if(!isTeamTournament(data))return data;
    const team=data.team;
    const teams=Array.isArray(team.teams)?team.teams:[];
    const rounds=Array.isArray(team.rounds)?team.rounds:[];
    const boardCount=Number(team.boardCount)||0;
    const rosterCount=teams.reduce((sum,item)=>sum+(Array.isArray(item.roster)?item.roster.length:0),0);

    data.teamCount=teams.length;
    data.boardCount=boardCount;
    data.playerCount=rosterCount;
    data.rounds=Number(team.roundCount)||Number(data.rounds)||0;
    if(!Number(data.currentRound)&&rounds.length){
      data.currentRound=rounds[rounds.length-1].number;
    }
    if(team.federation&&(!data.federation||data.federation==='FID'))data.federation=team.federation;
    if(!data.location&&team.location){
      const parts=[team.location.city,team.location.venue].filter(hasValue);
      if(parts.length)data.location=parts.join(', ');
    }
    if(!data.timeControl&&hasValue(team.timeControl))data.timeControl=team.timeControl;
    if(!data.ratingType&&hasValue(team.ratingType))data.ratingType=team.ratingType;
    if(data.fideRated===undefined&&typeof team.fideRated==='boolean')data.fideRated=team.fideRated;
    if(!data.fideEventId&&hasValue(team.fideEventID))data.fideEventId=team.fideEventID;
    if(!data.startDate&&hasValue(team.start))data.startDate=team.start;
    if(!data.endDate&&hasValue(team.end))data.endDate=team.end;
    if(!hasValue(data.date)||team.end){
      const range=teamFormatDateRange(team.start,team.end);
      if(range)data.date=range;
    }
    if(!data.format){
      data.format=team.format?.swiss?'Team Swiss':(team.format?.roundRobin?.cycles===2?'Double Team Round Robin':'Team Round Robin');
    }
    if(!data.pairingSystem){
      data.pairingSystem=team.format?.swiss?'FIDE Team Swiss (C.04.6)':'Berger tables';
    }
    if(!data.pinBoard&&hasValue(team.pinBoard)){
      data.pinBoard={enabled:true,text:team.pinBoard,updatedAt:data.updatedAt||null};
    }
    if(!data.staff&&team.staff&&typeof team.staff==='object')data.staff=team.staff;
    if(!data.contact&&team.contact&&typeof team.contact==='object')data.contact=team.contact;
    if(!data.links&&team.contact?.website)data.links={website:team.contact.website};
    if(!data.website&&team.contact?.website)data.website=team.contact.website;

    const tieBreakLabels=Array.isArray(team.tieBreakLabels)&&team.tieBreakLabels.length
      ?team.tieBreakLabels
      :Array.isArray(data.tieBreaks)&&data.tieBreaks.length?data.tieBreaks:[];
    if(tieBreakLabels.length){
      data.tieBreaks=tieBreakLabels.map((label,index)=>typeof label==='string'?{key:'tb'+index,label}:label);
    }

    if(!Array.isArray(data.schedule)&&team.schedule&&typeof team.schedule==='object'){
      const schedRounds=Array.isArray(team.schedule.rounds)?team.schedule.rounds:[];
      data.schedule=schedRounds.map((slot,idx)=>{
        const deadlineText=hasValue(slot.lineupDeadline)?`Lineup deadline: ${scheduleTime(slot.lineupDeadline)}`:'';
        const desc=[deadlineText,hasValue(slot.note)?String(slot.note).trim():''].filter(Boolean).join('\n');
        return {no:slot.round||idx+1,event:`Round ${slot.round||idx+1}`,dateTime:slot.start,description:desc};
      });
      data.scheduleInfo={
        registrationOpens:team.schedule.registrationOpens||'',
        registrationCloses:team.schedule.registrationCloses||'',
        technicalMeeting:team.schedule.technicalMeeting||'',
        openingCeremony:team.schedule.openingCeremony||'',
        closingCeremony:team.schedule.closingCeremony||'',
        awardCeremony:team.schedule.awardCeremony||'',
        notes:team.schedule.notes||''
      };
    }

    if(!data.regulations&&(team.regulations||tieBreakLabels.length||hasValue(team.fideEventID))){
      const r=team.regulations&&typeof team.regulations==='object'?team.regulations:{};
      data.regulations={
        eligibility:r.eligibility||'',
        registrationDeadline:r.registrationDeadline||'',
        defaultTime:r.defaultTime||'',
        drawRules:r.drawRules||'',
        additional:r.additional||'',
        totalPrizeFund:r.prizeFund||'',
        entryFee:r.entryFee||'',
        mainPrizes:r.mainPrizes||'',
        specialPrizes:r.specialPrizes||'',
        fideEventId:team.fideEventID||'',
        tieBreaks:tieBreakLabels.map(tb=>typeof tb==='string'?tb:tb?.label).filter(Boolean),
        ...(r.attachment?{attachment:r.attachment}:{})
      };
    }

    // Aggregate individual roster player scores for alphabetical search and overview stats.
    const statsByPlayer=new Map();
    for(const round of rounds){
      for(const match of (round.matches||[])){
        for(const board of (match.boards||[])){
          const add=(player,isWhite)=>{
            if(!player||!player.id)return;
            const entry=statsByPlayer.get(player.id)||{points:0,games:0};
            const pts=teamPlayerScoreContribution(board.result,isWhite);
            if(pts!==null){entry.points+=pts;entry.games+=1;}
            statsByPlayer.set(player.id,entry);
          };
          add(board.white,true);
          add(board.black,false);
        }
      }
    }
    const flatPlayers=[];
    let startIndex=1;
    for(const item of teams){
      (item.roster||[]).forEach((member,idx)=>{
        const st=statsByPlayer.get(member.id)||{points:0,games:0};
        flatPlayers.push({
          key:member.id,
          startNo:startIndex++,
          name:member.name,
          federation:member.federation,
          rating:member.rating||0,
          fideId:member.fideID?String(member.fideID):'',
          points:st.points,
          games:st.games,
          teamName:item.name,
          boardLabel:idx<boardCount?`Bd ${idx+1}`:`R${idx-boardCount+1}`
        });
      });
    }
    data.players=flatPlayers;
    return data;
  }

  function renderTeamRostersPanel(data){
    const team=data.team;
    const teams=Array.isArray(team.teams)?team.teams:[];
    const boardCount=Number(team.boardCount)||0;
    if(!teams.length)return emptyPanel('No teams published','Registered teams and rosters will appear here once published.');
    const totalPlayers=teams.reduce((sum,t)=>sum+(t.roster?.length||0),0);
    const feds=new Set(teams.map(t=>fedCode(t.federation)).filter(Boolean));
    const summary=`<div class="starting-summary"><div><span>Teams</span><strong>${esc(teams.length)}</strong></div><div><span>Boards</span><strong>${esc(boardCount||'—')}</strong></div><div><span>Players</span><strong>${esc(totalPlayers)}</strong></div>${feds.size?`<div><span>Federations</span><strong>${esc(feds.size)}</strong></div>`:''}</div>`;

    const cards=teams.map(item=>{
      const roster=Array.isArray(item.roster)?item.roster:[];
      const rated=roster.filter(p=>Number(p.rating)>0);
      const avg=rated.length?Math.round(rated.reduce((s,p)=>s+Number(p.rating),0)/rated.length):null;
      const searchText=[item.number,item.name,item.federation,...roster.flatMap(p=>[p.name,p.federation,p.fideID])].filter(Boolean).join(' ').toLowerCase();
      const rows=roster.map((player,idx)=>{
        const slot=idx<boardCount?`Board ${idx+1}`:`Reserve ${idx-boardCount+1}`;
        const fide=player.fideID&&/^\d+$/.test(String(player.fideID))
          ?`<a class="fide-id-link" href="https://ratings.fide.com/profile/${encodeURIComponent(player.fideID)}" target="_blank" rel="noopener noreferrer">${esc(player.fideID)} ↗</a>`
          :'—';
        return `<tr><td class="num">${esc(slot)}</td><td><strong dir="auto">${esc(player.name)}</strong></td><td>${federationInline(player.federation)}</td><td class="num">${Number(player.rating)>0?esc(player.rating):'Unrated'}</td><td>${fide}</td></tr>`;
      }).join('');
      return `<article class="cp-team-card" data-search-row="${esc(searchText)}">
        <div class="cp-team-card-head">
          <div class="cp-team-card-title"><span class="cp-team-no">#${esc(item.number)}</span><h3 dir="auto">${esc(item.name)}</h3>${federationBadge(item.federation,'fed-badge-mini')}</div>
          <div class="cp-team-card-meta"><span>${esc(roster.length)} players</span>${avg?`<span>Avg ${esc(avg)}</span>`:''}</div>
        </div>
        <div class="cp-team-table-wrap"><table class="cp-team-table"><thead><tr><th class="num">Slot</th><th>Player</th><th>Fed</th><th class="num">Rating</th><th>FIDE ID</th></tr></thead><tbody>${rows||'<tr><td colspan="5">No roster members listed.</td></tr>'}</tbody></table></div>
      </article>`;
    }).join('');

    return `<div class="panel-heading"><div><h2>Teams &amp; Rosters</h2></div>${tableSearch('Search teams or players','Search team, player, FIDE ID…','teamRostersList')}</div>${summary}<div id="teamRostersList" class="cp-team-roster-grid">${cards}<div class="table-empty" hidden>No teams or players match this search.</div></div>`;
  }

  function renderTeamPairingsPanel(data){
    const team=data.team;
    const rounds=availableRounds(data);
    if(!rounds.length)return emptyPanel('No pairings published','Team pairings and board results will appear here when a round is published.');
    if(!pairingRound||!rounds.includes(pairingRound))pairingRound=rounds.includes(Number(data.currentRound))?Number(data.currentRound):rounds[0];
    const round=(team.rounds||[]).find(r=>Number(r.number)===Number(pairingRound));
    if(!round)return emptyPanel('Round unavailable','This round has not been published yet.');

    const teamById=new Map((team.teams||[]).map(t=>[t.id,t]));
    const matches=Array.isArray(round.matches)?round.matches:[];
    const completed=matches.filter(m=>m.score!=null).length;
    const pending=Math.max(0,matches.length-completed);

    const matchCards=matches.map(match=>{
      const fx=match.fixture||{};
      const first=teamById.get(fx.first)||{name:'Team 1',federation:'FID'};
      const second=teamById.get(fx.second)||{name:'Team 2',federation:'FID'};
      const boards=Array.isArray(match.boards)?match.boards:[];
      const searchText=[fx.table,first.name,second.name,...boards.flatMap(b=>[b.white?.name,b.black?.name,b.white?.fideID,b.black?.fideID])].filter(Boolean).join(' ').toLowerCase();
      const scoreHtml=match.score
        ?`<span class="cp-team-match-score is-final">${teamFormatMatchScore(match.score,team.primary)}</span>`
        :`<span class="cp-team-match-score is-pending">Pending</span>`;
      const boardRows=boards.length?boards.map(b=>{
        const wName=b.white?esc(b.white.name):'<em>Vacant</em>';
        const bName=b.black?esc(b.black.name):'<em>Vacant</em>';
        const wMeta=b.white&&Number(b.white.rating)>0?` <small>${esc(b.white.rating)}</small>`:'';
        const bMeta=b.black&&Number(b.black.rating)>0?` <small>${esc(b.black.rating)}</small>`:'';
        const res=teamFormatResult(b.result);
        return `<tr><td class="num">${esc(b.number)}</td><td dir="auto">${wName}${wMeta}</td><td class="cp-board-res"><strong>${esc(res)}</strong></td><td dir="auto">${bName}${bMeta}</td></tr>`;
      }).join(''):'<tr><td colspan="4" class="cp-boards-pending">Lineups not yet released.</td></tr>';
      return `<article class="cp-team-match-card" data-search-row="${esc(searchText)}">
        <div class="cp-team-match-head">
          <div class="cp-team-match-teams">
            <span class="cp-team-table-badge">Table ${esc(fx.table)}</span>
            <strong dir="auto">${esc(first.name)}</strong>
            <span class="cp-team-vs">vs</span>
            <strong dir="auto">${esc(second.name)}</strong>
          </div>
          ${scoreHtml}
        </div>
        <div class="cp-team-table-wrap"><table class="cp-team-table cp-team-boards-table"><thead><tr><th class="num">Bd</th><th>White</th><th class="cp-board-res">Result</th><th>Black</th></tr></thead><tbody>${boardRows}</tbody></table></div>
      </article>`;
    }).join('');

    const unpaired=Array.isArray(round.unpaired)?round.unpaired:[];
    const unpairedHtml=unpaired.length?`<section class="cp-team-unpaired"><h3>Unpaired teams</h3><ul>${unpaired.map(u=>{
      const t=teamById.get(u.team);
      const byeNote=u.reason==='swissBye'&&team.swissBye?` (${esc(team.swissBye.matchPoints)} MP · ${esc(teamFormatHalves(team.swissBye.gameHalves))} GP)`:'';
      return `<li><strong dir="auto">${esc(t?.name||u.team)}</strong><span>${esc(teamUnpairedLabel(u.reason))}${byeNote}</span></li>`;
    }).join('')}</ul></section>`:'';

    return `<div class="pairing-round-select"><div><span class="section-kicker">Team pairings &amp; board results</span><h2>Round ${esc(pairingRound)}${round.closed?' · Closed':''}</h2><p class="pairing-round-meta"><strong>${completed}/${matches.length}</strong> matches finished${pending?` · ${pending} pending`:''}</p></div>${roundSelector(rounds,pairingRound,'pairing')}</div>${pairingScheduleCard(data,pairingRound)}<div class="pairings-search-row">${tableSearch('Search matches or players','Search team or board player…','teamPairingsList')}</div><div id="teamPairingsList" class="cp-team-match-list">${matchCards}${unpairedHtml}<div class="table-empty" hidden>No matches match this search.</div></div>`;
  }

  function renderTeamStandingsPanel(data){
    const team=data.team;
    const rows=Array.isArray(team.standings)?team.standings:[];
    if(!rows.length)return emptyPanel('Standings not published yet','Team standings will appear after the first completed round is published.');
    const teamById=new Map((team.teams||[]).map(t=>[t.id,t]));
    const tbCount=Math.max(0,...rows.map(r=>Array.isArray(r.tieBreakValues)?r.tieBreakValues.length:0));
    const labels=Array.isArray(team.tieBreakLabels)?team.tieBreakLabels:[];
    const primaryIsMP=team.primary!=='gamePoints';
    const tbIndices=[];
    for(let i=0;i<tbCount;i++){
      const lbl=labels[i]||`TB${i+1}`;
      if((primaryIsMP&&lbl==='GP')||(!primaryIsMP&&lbl==='MP'))continue;
      tbIndices.push({i,label:lbl});
    }
    const fmtTB=v=>v===null||v===undefined||!Number.isFinite(Number(v))?'—':(Number.isInteger(Number(v))?String(v):Number(v).toFixed(2).replace(/\.?0+$/,''));

    const bodyRows=rows.map(row=>{
      const t=teamById.get(row.teamID)||{name:row.teamID,federation:'FID',number:''};
      const rankLabel=`${row.rank}${row.tied?'=':''}`;
      const mp=esc(row.points?.matchPoints??0);
      const gp=esc(teamFormatHalves(row.points?.gameHalves??0));
      const searchText=[rankLabel,t.name,t.federation].filter(Boolean).join(' ').toLowerCase();
      const tbCells=tbIndices.map(({i})=>`<td class="num">${esc(fmtTB(row.tieBreakValues?.[i]))}</td>`).join('');
      return `<tr data-search-row="${esc(searchText)}">
        <td class="num"><strong>${esc(rankLabel)}</strong></td>
        <td><strong dir="auto">${esc(t.name)}</strong></td>
        <td>${federationInline(t.federation)}</td>
        <td class="num">${primaryIsMP?`<strong>${mp}</strong>`:mp}</td>
        <td class="num">${primaryIsMP?gp:`<strong>${gp}</strong>`}</td>
        ${tbCells}
      </tr>`;
    }).join('');

    const mobileRows=rows.map(row=>{
      const t=teamById.get(row.teamID)||{name:row.teamID,federation:'FID'};
      const rankLabel=`${row.rank}${row.tied?'=':''}`;
      const mp=row.points?.matchPoints??0;
      const gp=teamFormatHalves(row.points?.gameHalves??0);
      const searchText=[rankLabel,t.name,t.federation].filter(Boolean).join(' ').toLowerCase();
      return `<div class="cp-compact-row" role="listitem" data-search-row="${esc(searchText)}">
        <span class="cp-compact-number">${esc(rankLabel)}</span>
        <div class="cp-compact-primary"><strong dir="auto">${esc(t.name)}</strong><span class="cp-compact-meta">${federationInline(t.federation)} · ${primaryIsMP?`${esc(gp)} GP`:`${esc(mp)} MP`}</span></div>
        <span class="cp-compact-score">${primaryIsMP?`${esc(mp)} MP`:`${esc(gp)} GP`}</span>
      </div>`;
    }).join('');

    const subtitle=team.rankingRound>0?`Through round ${team.rankingRound} of ${team.roundCount}`:'Preliminary';
    return `<div class="panel-heading"><div><h2>Team Standings${teamIsTrulyFinal(data)?' <span class="cp-hub-final-pill" data-cp-hub-final-pill="true">Final</span>':''}</h2><p class="pairing-round-meta">${esc(subtitle)}</p></div>${tableSearch('Search teams','Search team or federation…','teamStandingsWrap')}</div>
      <div id="teamStandingsWrap">
        <div class="cp-compact-desktop cp-team-table-wrap"><table class="cp-team-table"><thead><tr><th class="num">Rk</th><th>Team</th><th>Fed</th><th class="num">MP</th><th class="num">GP</th>${tbIndices.map(x=>`<th class="num">${esc(x.label)}</th>`).join('')}</tr></thead><tbody>${bodyRows}</tbody></table></div>
        <div class="cp-compact-mobile" role="list" aria-label="Team standings">${mobileRows}</div>
        <div class="table-empty" hidden>No teams match this search.</div>
      </div>`;
  }

  function renderTeamPanel(panel,data){
    if(detailTab==='overview'||detailTab==='players')panel.innerHTML=renderTeamRostersPanel(data);
    else if(detailTab==='pairings')panel.innerHTML=renderTeamPairingsPanel(data);
    else if(detailTab==='standings')panel.innerHTML=renderTeamStandingsPanel(data);
    else if(detailTab==='schedule')panel.innerHTML=scheduleView(data);
    else if(detailTab==='regulations')panel.innerHTML=regulationsView(data);
  }
"""


def patch(path: Path) -> None:
    text = path.read_text(encoding="utf-8")
    if MARKER in text:
        print(f"{path}: already patched ({MARKER})")
        return

    # 1. Insert team helpers right before availableRounds(data)
    anchor_helpers = "  function availableRounds(data){"
    assert anchor_helpers in text, "Missing availableRounds anchor"
    text = text.replace(anchor_helpers, TEAM_HELPERS + "\n" + anchor_helpers, 1)

    # 2. Teach availableRounds(data) about team-1.0 rounds
    old_avail = (
        "  function availableRounds(data){\n"
        "    return Object.keys(data.pairings||{}).filter(key=>/^[1-9]\\d*$/.test(key)&&Number.isSafeInteger(Number(key))&&Array.isArray(data.pairings[key])&&data.pairings[key].length>0).map(Number).sort((a,b)=>b-a);\n"
        "  }"
    )
    new_avail = (
        "  function availableRounds(data){\n"
        "    if(data&&data.schemaVersion==='team-1.0'&&data.team&&typeof data.team==='object')return (data.team.rounds||[]).map(r=>Number(r.number)).filter(n=>Number.isSafeInteger(n)&&n>=1).sort((a,b)=>b-a);\n"
        "    return Object.keys(data.pairings||{}).filter(key=>/^[1-9]\\d*$/.test(key)&&Number.isSafeInteger(Number(key))&&Array.isArray(data.pairings[key])&&data.pairings[key].length>0).map(Number).sort((a,b)=>b-a);\n"
        "  }"
    )
    assert old_avail in text, "Missing availableRounds body anchor"
    text = text.replace(old_avail, new_avail, 1)

    # 3. Normalize team data when loading a tournament detail
    old_load = (
        "      const data=await fetchJson(API_BASE?`${API_BASE}/tournaments/${encodeURIComponent(id)}`:`tournaments/${encodeURIComponent(id)}.json`);\n"
        "      hubApplyCalendarStatus(data);"
    )
    new_load = (
        "      const data=await fetchJson(API_BASE?`${API_BASE}/tournaments/${encodeURIComponent(id)}`:`tournaments/${encodeURIComponent(id)}.json`);\n"
        "      if(isTeamTournament(data))normalizeTeamTournamentData(data);\n"
        "      hubApplyCalendarStatus(data);"
    )
    assert old_load in text, "Missing loadTournament anchor"
    text = text.replace(old_load, new_load, 1)

    # 4. Teach hubIsTrulyFinal(data) about team-1.0
    old_final = "  function hubIsTrulyFinal(data){\n    if(!data||typeof data!=='object')return false;"
    new_final = (
        "  function hubIsTrulyFinal(data){\n"
        "    if(!data||typeof data!=='object')return false;\n"
        "    if(data.schemaVersion==='team-1.0'&&data.team&&typeof data.team==='object'){const total=Number(data.team.roundCount)||0;const rounds=Array.isArray(data.team.rounds)?data.team.rounds:[];return Number.isSafeInteger(total)&&total>=1&&total<=99&&rounds.length===total&&rounds.every(r=>r&&r.closed===true)&&Number(data.team.rankingRound)===total&&Array.isArray(data.team.standings)&&data.team.standings.length>0;}"
    )
    assert old_final in text, "Missing hubIsTrulyFinal anchor"
    text = text.replace(old_final, new_final, 1)

    # 5. Teach tabLabelData(data) about Teams & Rosters tab
    old_tabs = "      starting:`Starting list <span class=\"tab-count\">${esc(players)}</span>`,"
    new_tabs = "      starting:isTeamTournament(data)?`Teams &amp; Rosters <span class=\"tab-count\">${esc(data.team.teams?.length??0)}</span>`:`Starting list <span class=\"tab-count\">${esc(players)}</span>`,"
    assert old_tabs in text, "Missing tabLabelData starting anchor"
    text = text.replace(old_tabs, new_tabs, 1)

    # 6. Show Teams + Boards cleanly in header meta grid
    old_meta = (
        "        <div class=\"detail-meta-grid\">\n"
        "          <div><span>Players</span><strong>${esc(players)}</strong></div>\n"
        "          <div><span>Format</span><strong>${esc(formatDisplayValue(data))}</strong></div>"
    )
    new_meta = (
        "        <div class=\"detail-meta-grid\">\n"
        "          <div><span>${isTeamTournament(data)?'Teams':'Players'}</span><strong>${isTeamTournament(data)?`${esc(data.team.teams?.length??0)} · ${esc(players)} players`:esc(players)}</strong></div>\n"
        "          <div><span>Format</span><strong>${esc(formatDisplayValue(data))}${isTeamTournament(data)&&data.team.boardCount?` · ${esc(data.team.boardCount)} boards`:''}</strong></div>"
    )
    assert old_meta in text, "Missing detail-meta-grid anchor"
    text = text.replace(old_meta, new_meta, 1)

    # 7. Dispatch renderPanel(data) to renderTeamPanel for team-1.0
    old_panel = (
        "    if(detailTab==='overview')panel.innerHTML=playerTable(data.players||[]);\n"
        "    if(detailTab==='players')panel.innerHTML=playerTable(data.players||[]);"
    )
    new_panel = (
        "    if(isTeamTournament(data)){renderTeamPanel(panel,data);bindPanelEvents(data);return;}\n"
        "    if(detailTab==='overview')panel.innerHTML=playerTable(data.players||[]);\n"
        "    if(detailTab==='players')panel.innerHTML=playerTable(data.players||[]);"
    )
    assert old_panel in text, "Missing renderPanel anchor"
    text = text.replace(old_panel, new_panel, 1)

    # 8. Teach pairingScheduleCard(data, round) about team-1.0 round completion status (self-contained for isolated tests)
    old_sched_status = "    const publishedPairs=data.pairings?.[String(round)]||[];\n    const status=publishedPairs.length&&publishedPairs.every(p=>isFinishedResult(p?.result))?'Completed':publishedPairs.length&&round===current&&String(data?.status||'').toLowerCase()==='live'?'Current round':publishedPairs.some(p=>isFinishedResult(p?.result))?'Results recorded':publishedPairs.length?'Pending results':'Scheduled';"
    new_sched_status = (
        "    const teamRound=data?.schemaVersion==='team-1.0'&&Array.isArray(data?.team?.rounds)?data.team.rounds.find(r=>Number(r?.number)===Number(round)):null;\n"
        "    const publishedPairs=data.pairings?.[String(round)]||[];\n"
        "    const status=teamRound?(teamRound.closed?'Completed':(Array.isArray(teamRound.matches)&&teamRound.matches.length&&teamRound.matches.every(m=>m?.score!=null)?'Completed':(Array.isArray(teamRound.matches)&&teamRound.matches.some(m=>m?.score!=null)?'Results recorded':(Number(round)===current&&String(data?.status||'').toLowerCase()==='live'?'Current round':'Pending results')))):(publishedPairs.length&&publishedPairs.every(p=>isFinishedResult(p?.result))?'Completed':publishedPairs.length&&round===current&&String(data?.status||'').toLowerCase()==='live'?'Current round':publishedPairs.some(p=>isFinishedResult(p?.result))?'Results recorded':publishedPairs.length?'Pending results':'Scheduled');"
    )
    assert old_sched_status in text, "Missing pairingScheduleCard status anchor"
    text = text.replace(old_sched_status, new_sched_status, 1)

    path.write_text(text, encoding="utf-8")
    print(f"{path}: patched ({MARKER})")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: patch-hub-team-tournaments.py <path/to/tournaments.js>")
    patch(Path(sys.argv[1]))
