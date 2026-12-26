import assert from 'node:assert/strict';

export async function correctSchedule(page, history, seed, stats) {
  const count = history.length;
  // Vary the fixed schedule before snapshotting it. These manual interventions
  // are intentionally separate from the Dutch generation and checker stages.
  if(seed%4===0) {
    const index=history[0].findLastIndex(b=>b[1]);
    const b=history[0][index];
    [b[0],b[1]]=[b[1],b[0]];
    await page.evaluate(index=>{
      const b=getCurrentTournament().pairings.liveBoards[1][index];
      [b.whiteKey,b.blackKey]=[b.blackKey,b.whiteKey];
      b.manual=true;
      b.swapped=true;
    },index);
  }
  if(seed%5===0) {
    const index=history[0].findLastIndex(b=>b[1]);
    const [white,black]=history[0][index];
    history[0].splice(index,1,[white,0,'0 BYE'],[black,0,'½ BYE']);
    await page.evaluate(index=>{
      const rows=getCurrentTournament().pairings.liveBoards[1], b=rows[index];
      rows.splice(index,1,{board:b.board,whiteKey:b.whiteKey,blackKey:'',result:'0 BYE'},
        {board:rows.length+1,whiteKey:b.blackKey,blackKey:'',result:'½ BYE'});
    },index);
  }
  for (let i=0;i<2;i++) {
    const round = i+1;
    const board = history[i].findIndex(b=>b[1]);
    const game = history[i][board];
    const rating = seed%3===0 && i===0;
    const codes=['1 - 0','0 - 1','½ - ½','0F - 1F','1F - 0F','0F - 0F'];
    const corrected=codes.filter(x=>x!==game[2])[(seed+i)%5];
    const check = await page.evaluate(async ({round,board,corrected,rating,seed,i})=>{
      const t=getCurrentTournament(), c=cpCorrections, p=t.pairings;
      if(!i) {
        const flexible=seed%3===1;
        p.corrections={policy:flexible?'Flexible':'FIDE Strict'};
        t.settings.fideRated=flexible?'No':'Yes';
        t.regulations.rating='';
      }
      const b=p.liveBoards[round][board];
      const input={round,gameId:c.key(round,b),corrected,stage:rating?'after':'during',
        decision:'official',reviewed:true,reason:'TEST ONLY'};
      const expected=structuredClone(p.liveBoards);
      if(!rating) expected[round][board].result=corrected;
      const start=performance.now();
      const plan=c.plan(t,input);
      c.project(t,plan.scope==='official'?[plan]:[],()=>tournamentState().rows.map(r=>r.score));
      const preview=performance.now()-start;
      const event=c.apply(t,input);
      const begin=performance.now();
      calculateFinalStandings();
      const calculate=performance.now()-begin;
      const metrics={};
      if(t.players.length>=100 && !i) {
        let start=performance.now();
        await idbWriteSnapshot(getPersistentSnapshot());
        metrics.idb=performance.now()-start;
        start=performance.now();
        refreshFinalStandings();
        metrics.refresh=performance.now()-start;
        populatePairingsRoundMenu();
        setVal('pairingsRound','1');
        start=performance.now();
        document.getElementById('correctionReturn').click();
        metrics.returnMs=performance.now()-start;
        metrics.heap=performance.memory?.usedJSHeapSize;
      }
      return {...metrics,scope:event.scope, equal:JSON.stringify(expected)===JSON.stringify(p.liveBoards),
        preview,calculate,records:Object.values(expected).flat().length};
    },{round,board,corrected,rating,seed,i});
    assert.equal(check.scope,rating?'rating':'official');
    assert.ok(check.equal);
    stats.records=(stats.records||0)+check.records;
    stats.corrections=(stats.corrections||0)+1;
    stats.ratingOnly=(stats.ratingOnly||0)+Number(rating);
    if(!rating) game[2]=corrected;
    if(check.records>=400) (stats.measurements||=[]).push({...check,count,seed});
  }
}
