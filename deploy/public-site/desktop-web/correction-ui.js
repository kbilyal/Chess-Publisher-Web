(() => {
  const c=cpCorrections, el=id=>document.getElementById(id);
  const esc=v=>escapeHtml(String(v??''));
  const name=k=>resolveRegisteredPlayer(k)?.name || (k?'Unknown player':'Requested bye');
  const current=()=>getSelectedPairingRoundNumber();
  const dialog=document.createElement('dialog');
  dialog.id='resultCorrection';
  dialog.setAttribute('aria-labelledby','correctionTitle');
  document.body.append(dialog);
  // Draft controls must not reach the document's global dirty/autosave listeners.
  for(const type of ['input','change']) dialog.addEventListener(type,event=>event.stopPropagation());
  dialog.onclose=()=>cpClearTournamentScopedModal(dialog);
  let busy=false;
  dialog.oncancel=e=>{ if(busy) e.preventDefault(); };
  window.addEventListener('keydown',e=>{
    if(dialog.open) e.stopPropagation();
  },true);

  function stamp(t) {
    return JSON.stringify([t.internalId,t.settings.rounds,t.settings.tournamentFormat,t.settings.fideRated,
      t.settings.pairingSystem,t.regulations.rating,t.pairings.liveBoards,t.pairings.corrections,t.players.map(p=>p.localKey)]);
  }
  function sheet(title,body,action,commit) {
    if(dialog.open) return;
    const t=getCurrentTournament(), version=stamp(t);
    dialog.innerHTML=`<form><h3 id="correctionTitle">${esc(title)}</h3>
      <section>${body}</section><output role="alert"></output>
      <footer><button type="button" id="dismissCorrection">${action?'Cancel':'Close'}</button>
      ${action?`<button class="primary" id="commitCorrection" type="submit">${esc(action)}</button>`:''}</footer></form>`;
    el('dismissCorrection').onclick=()=>dialog.close();
    const form=dialog.querySelector('form');
    form.onsubmit=async e=>{
      e.preventDefault();
      if(busy || !action || !dialog.open) return;
      const button=el('commitCorrection');
      if(chessResultsActionBusy || cpTournamentScopedOperationBusy) {
        dialog.querySelector('output').textContent='Wait for the other tournament operation to finish.';
        return;
      }
      cpBeginTournamentScopedOperation(title);
      busy=true;
      button.disabled=el('dismissCorrection').disabled=true;
      const data=Object.fromEntries(new FormData(form));
      form.inert=true;
      try {
        await cpWebRunCloudExclusive(async()=>{
          const verify=()=>{
            if(t!==getCurrentTournament() || version!==stamp(t)) throw Error('Tournament changed. Reopen this sheet to review it.');
          };
          verify();
          const tx=await cpBeginCriticalMutationCheckpoint(title);
          if(!tx) throw Error('Storage unavailable. No changes were made.');
          verify();
          try {
            commit(data);
            const standings=calculateFinalStandings();
            calculateSpecialPrizeGroups(standings);
            cpStateRevision++;
            stateDirty=true;
            if(!await writePersistentState(false,true)) throw Error('Save failed.');
          } catch(error) {
            await cpRestoreCriticalMutationCheckpoint(tx,{showAlert:false,reason:'correction'});
            throw error;
          }
        });
        dialog.close();
        renderLivePairings(true);
        updateRoundHistoryEditState();
        refreshFinalStandings();
        setStatus(action+' saved. Existing pairings preserved.');
      } catch(error) {
        dialog.querySelector('output').textContent=error.message;
      } finally {
        cpEndTournamentScopedOperation();
        busy=false;
        form.inert=false;
        button.disabled=el('dismissCorrection').disabled=false;
      }
    };
    cpMarkTournamentScopedModal(dialog);
    dialog.showModal();
    return form;
  }
  const local=value=>{
    if(!value) return '';
    const d=new Date(value);
    return new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,19);
  };
  const iso=value=>value?new Date(value).toISOString():'';
  // The desktop calendar flyout is outside the modal and would make these inputs read-only.
  const dateField=(label,key,value)=>`<label>${label}<input type="datetime-local" data-cp-calendar-enhanced="1" step="1" name="${key}" value="${local(value)}"></label>`;
  function times(settings=false) {
    const t=getCurrentTournament(), s=c.state(t), r=current(), time=c.timing(t,r);
    const count=Math.min(99,getOfficialTournamentRounds()||1);
    const fields={generated:'Pairing generated',published:'Pairing published',started:'Play started',finished:'Round finished',results:'Results published',deadline:'Announced deadline'};
    const rows=t.pairings.liveBoards[r]||[];
    const status=rows.length?`${rows.filter(b=>b.result && b.result!=='-').length} of ${rows.length} results entered`:'No boards generated';
    const policies=c.rr(t)?['Competition rules','Flexible']:['FIDE Strict','Flexible'];
    const body=settings?`<label>Correction policy<select name="policy">${policies.map(p=>`<option ${c.policy(t)===p?'selected':''} ${p==='Flexible'&&!c.flexible(t)?'disabled':''}>${p}</option>`).join('')}</select></label>
      <p>Current policy · ${esc(c.policy(t))}</p><p>Use Flexible only when permitted by the competition regulations. Announce deadlines in advance.</p>
      ${Array.from({length:count},(_,i)=>dateField('Round '+(i+1),'r'+(i+1),c.timing(t,i+1).deadline)).join('')}`:
      `<p>${status}. Record actual times in local time. Leave unknown times blank.</p>
      ${Object.entries(fields).map(([k,label])=>dateField(label,k,time[k])).join('')}
      ${dateField('Tournament completed','completed',s.completed)}`;
    sheet(settings?'Tournament Settings — Corrections':'Round '+r+' status',body,'Save',data=>{
      const next=structuredClone(s);
      next.rounds ||= {};
      if(settings) {
        if(!policies.includes(data.policy) || (data.policy==='Flexible'&&!c.flexible(t))) throw Error('Choose a permitted policy.');
        next.policy=data.policy;
        for(let i=1;i<=count;i++) (next.rounds[i] ||= {}).deadline=iso(data['r'+i]);
      } else {
        const times=Object.fromEntries(Object.keys(fields).map(k=>[k,iso(data[k])]));
        next.completed=iso(data.completed);
        if(next.completed && !Array.from({length:count},(_,i)=>isPairingRoundComplete(i+1)).every(Boolean))
          throw Error('Finish all rounds before confirming completion.');
        if((times.finished||times.results) && !isPairingRoundComplete(r)) throw Error('Resolve missing results first.');
        let last=0;
        for(const k of ['generated','published','started','finished','results','completed']) {
          const value=Date.parse(k==='completed'?next.completed:times[k]);
          if(!Number.isFinite(value)) continue;
          if(value<last || value>Date.now()) throw Error('Check the order of the recorded times.');
          last=value;
        }
        next.rounds[r]={...time,...times};
      }
      for(const row of Object.values(next.rounds))
        if(row.results && row.deadline && row.deadline<row.results) throw Error('Deadline precedes publication.');
      t.pairings.corrections=next;
    });
  }
  function correct() {
    const t=getCurrentTournament(), round=current(), b=t.pairings.liveBoards[round]?.[selectedLiveBoardIndex];
    if(!b || !c.options(b).includes(c.result(b)) || b.adjourned) {
      sheet('Correct Result','Select a completed game or a requested half- or zero-point bye. Pairing-allocated byes cannot be reassigned here.');
      return;
    }
    const gameId=c.key(round,b), policy=c.policy(t), strict=policy==='FIDE Strict'&&!c.rr(t);
    const override=c.pending(t).get(gameId);
    const form=sheet(`Correct ${b.whiteKey&&b.blackKey?'Result':'Requested Bye'} — Round ${round}, Board ${b.board}`,
      `<p>White · ${esc(name(b.whiteKey))}<br>Black · ${esc(name(b.blackKey))}<br>Official result <b>${esc(c.result(b))}</b>
      ${override?' · Rating copy '+esc(override.corrected):''} · ${esc(policy)}</p>
      <label>Corrected result<select name="corrected" required><option value="">Choose…</option>${c.options(b).map(v=>`<option>${esc(v)}</option>`).join('')}</select></label>
      ${dateField('Reported to Chief Arbiter','reportedAt')}
      <label>Or declare stage<select name="stage"><option value="">Use time above</option>
      ${strict?'<option value="early">Within deadline before pairing</option><option value="during">After pairing, before next round ended</option><option value="after">After next round ended</option>':''}
      <option value="review">Other stage (describe in reason)</option></select></label>
      <div id="reviewBlock" hidden><p id="reviewNote"></p>
      <label id="ruling">Ruling<select name="decision"><option value="">Choose…</option><option value="official">Official tournament correction</option><option value="rating">Rating submission only</option></select></label>
      <label><input type="checkbox" name="reviewed"> Chief Arbiter reviewed timing and retained the pairings</label></div>
      <label>Reason or ruling<input name="reason" maxlength="500"></label>
      <label>Arbiter<input name="arbiter" maxlength="100"></label>
      <div id="scorePreview" aria-live="polite"></div>`,
      'Apply Correction',values=>{
        const input=read(values);
        if(JSON.stringify(c.plan(t,input))!==preview) throw Error('Review the updated preview first.');
        c.apply(t,input);
      });
    if(!form) return;
    form.elements.arbiter.value=document.querySelector('.cp-user-name')?.textContent?.trim()||'';
    const read=data=>({...data,round,gameId,reportedAt:iso(data.reportedAt)});
    let preview;
    function update() {
      const out=el('scorePreview');
      preview=null;
      el('commitCorrection').disabled=true;
      try {
        const input=read(Object.fromEntries(new FormData(form)));
        el('reviewBlock').hidden=true;
        if(input.stage&&input.reportedAt) throw Error('Use either a time or a stage.');
        const eligibility=c.eligibility(t,round,{...input,decision:''});
        el('reviewBlock').hidden=!eligibility.review;
        el('reviewNote').textContent=eligibility.review||'';
        el('ruling').hidden=!!eligibility.scope;
        const event=c.plan(t,input);
        const scores=()=>new Map(tournamentState().rows.map(p=>[p.key,p.score]));
        const before=scores(), rating=event.scope==='rating';
        const after=rating?before:c.project(t,[event],scores);
        const lines=[b.whiteKey,b.blackKey].filter(Boolean).map(k=>{
          if(!before.has(k)||!after.has(k)) throw Error('Player missing from standings.');
          return name(k)+'   '+before.get(k)+' → '+after.get(k);
        });
        out.textContent=[event.original+' → '+event.corrected,rating?'Rating submission only': 'Official tournament correction',...lines,
          rating?(event.message||'Only the rating submission changes. Official standings and scores remain unchanged.'):'Standings and tie-breaks will be recalculated.',
          'Existing pairings will be preserved.'].join('\n');
        preview=JSON.stringify(event);
        el('commitCorrection').disabled=!!event.review && !(event.reviewed && input.reason?.trim());
      } catch(error) { out.textContent=error.message; }
    }
    form.oninput=update;
    update();
  }
  window.cpCorrectSelected=correct;
  el('correctGame').onclick=correct;
  // Retain access to existing legacy entries for reconciliation.
  document.addEventListener('DOMContentLoaded',()=>{
    const old=el('cpRatingReportCorrectionsBtn');
    if(!old) return;
    const manage=old.onclick;
    old.onclick=()=>getCurrentTournament()?.fideCompliance?.ratingReportCorrections?.length
      ? manage() : sheet('Rating report corrections','In Pairings, select the original game and choose Correct Result… to record a rating-only correction. Confirm tournament completion in Round status before exporting the full rating report.');
  });
  el('correctionSettings').onclick=()=>times(true);
  el('correctionTimes').onclick=()=>times();
  el('correctionReturn').onclick=()=>{
    const rounds=getExistingPairingRounds();
    const active=c.rr(getCurrentTournament())?rounds.find(r=>!isPairingRoundComplete(r)):null;
    setVal('pairingsRound',String(active||getLatestGeneratedRound()));
    pairingsRoundChanged();
  };
  el('correctionHistory').onclick=()=>{
    const events=[...c.history(getCurrentTournament())].reverse();
    sheet('Correction history',events.map(e=>`<p><b>${e.archived?'Archived · ':''}R${esc(e.round)} · Board ${esc(e.board)} · ${esc(e.scope)}</b><br>
      ${esc(name(e.whiteKey))} · ${esc(name(e.blackKey))} · ${esc(e.original)} → ${esc(e.corrected)}<br>
      ${esc(e.policy)} · Reported ${esc(e.reportedAt||e.stage)}<br>Applied ${esc(e.at)} · ${esc(e.arbiter)}<br>${esc(e.review)} ${esc(e.reason)}</p>`).join('')||'No corrections recorded.');
  };
  const menu=document.createElement('button');
  menu.id='correctionMenu';
  menu.textContent='Correct Result…';
  menu.hidden=true;
  document.body.append(menu);
  menu.onclick=()=>{ menu.hidden=true; correct(); };
  menu.onblur=()=>{menu.hidden=true;};
  menu.onkeydown=e=>{if(e.key==='Escape')menu.hidden=true;};
  el('livePairingsBody').addEventListener('contextmenu',e=>{
    const row=e.target.closest('tr[data-board-index]');
    if(!row) return;
    e.preventDefault();
    selectLivePairingBoard(Number(row.dataset.boardIndex));
    menu.hidden=false;
    menu.style.left=Math.min(e.clientX,innerWidth-menu.offsetWidth)+'px';
    menu.style.top=Math.min(e.clientY,innerHeight-menu.offsetHeight)+'px';
    menu.focus();
  });
})();
