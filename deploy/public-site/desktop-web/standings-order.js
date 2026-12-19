// Inlined inside the pinned final-place policy by build-workspace.py.
function openManualDialog(){
  const st=window.calculateFinalStandings();
  const groups=splitGroups(st.players,st.tieList).filter(g=>g.tied);
  if(!groups.length){
    appAlert('There are no exact tied places to order manually.');
    return false;
  }
  if(document.getElementById('cpBeta69ManualDialog'))return false;

  const context=cpCaptureTournamentContext();
  const signature=s=>JSON.stringify([
    s.completed,s.tieList,s.players.map(p=>[identity(p),p.id,p.name,p.score,p.beta69TieGroup,p.beta69FinalRank]),
    tournament().pairings.liveBoards,state()
  ]);
  const reviewed=signature(st);
  const current=()=>cpIsTournamentContextCurrent(context) && signature(window.calculateFinalStandings())===reviewed;
  const box=document.createElement('dialog');
  box.id='cpBeta69ManualDialog';
  box.setAttribute('aria-labelledby','cpManualTitle');
  box.innerHTML=`
    <h3 id="cpManualTitle">Manual order of tied players</h3>
    <label>Tied group <select id="cpBeta69ManualGroup"></select></label>
    <p>Saving selects Manual order for the tournament. Other groups keep their saved manual orders or share a place.</p>
    <div id="cpBeta69ManualRows"></div>
    <footer><button id="cpBeta69ManualCancel">Cancel</button>
    <button id="cpBeta69ManualSave" class="primary">Save selected group</button></footer>`;
  const select=box.querySelector('select');
  const rows=box.querySelector('#cpBeta69ManualRows');
  for(const g of groups){
    const range=g.baseRank+'–'+(g.baseRank+g.players.length-1);
    select.add(new Option('Places '+range+' · '+g.players[0].score+' pts'));
  }
  const drafts=groups.map(g=>orderedGroup(g,MODES.MANUAL));
  function render(){
    const group=groups[select.selectedIndex], players=drafts[select.selectedIndex];
    rows.replaceChildren();
    players.forEach((p,i)=>{
      const row=document.createElement('div'), label=document.createElement('span');
      label.textContent=(group.baseRank+i)+'. '+p.name+' (#'+p.id+')';
      row.append(label);
      for(const [direction,step,arrow] of [['up',-1,'↑'],['down',1,'↓']]){
        const button=document.createElement('button');
        const dest=i+step;
        button.dataset[direction]=i;
        button.textContent=arrow;
        button.setAttribute('aria-label','Move '+p.name+' '+direction);
        button.disabled=dest<0 || dest>=players.length;
        button.onclick=()=>{
          [players[i],players[dest]]=[players[dest],players[i]];
          render();
          const target=rows.children[dest];
          const next=target.querySelector('[data-'+direction+']:enabled') || target.querySelector('button:enabled');
          next.focus();
        };
        row.append(button);
      }
      rows.append(row);
    });
  }
  function close(){
    cpClearTournamentScopedModal(box);
    box.close();
    box.remove();
  }
  select.onchange=render;
  box.oncancel=event=>{event.preventDefault();close();};
  box.querySelector('#cpBeta69ManualCancel').onclick=close;
  box.querySelector('#cpBeta69ManualSave').onclick=async()=>{
    const index=select.selectedIndex, group=groups[index], ids=drafts[index].map(identity);
    close();
    if(chessResultsActionBusy || cpTournamentScopedOperationBusy){
      appAlert('Another tournament operation is running. Review the standings again when it finishes.');
      return;
    }
    const label='Manual order of tied players';
    const stale=()=>appAlert('The standings changed. Reopen the group to review the current order.',label,'warning');
    cpBeginTournamentScopedOperation(label);
    try{
      if(!current())return stale();
      const checkpoint=await cpBeginCriticalMutationCheckpoint(label);
      if(!checkpoint)return;
      if(!current())return stale();
      try{
        if(!recordManualOrder(group,ids))return stale();
        cpStateRevision++;
        stateDirty=true;
        if(!await cpCommitCriticalMutationCheckpoint(checkpoint))return;
      }catch(error){
        await cpRestoreCriticalMutationCheckpoint(checkpoint,{showAlert:false,reason:'manual-order-failed'});
        throw error;
      }
      refresh();
    }catch(error){
      appAlert(error.message,label,'error');
    }finally{
      cpEndTournamentScopedOperation();
    }
  };
  document.body.append(box);
  cpMarkTournamentScopedModal(box);
  render();
  box.showModal();
  return true;
}
