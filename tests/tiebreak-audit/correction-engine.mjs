import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {referenceStandings} from './reference.mjs';

export async function engineChecks(page,setup,setRound) {
  const roster=n=>Array.from({length:n},(_,i)=>({localKey:'audit-'+(i+1),name:'TEST Player '+(i+1),rating:2200-i*10,pairingNumber:i+1,fed:'FID',attendance:'present'}));
  await setup(roster(2),1,false);
  await setRound(1,[[1,2,'1 - 0']]);
  const points={'1 - 0':[1,0],'0 - 1':[0,1],'½ - ½':[.5,.5],'1F - 0F':[1,0],'0F - 1F':[0,1],'0F - 0F':[0,0],'½-0':[.5,0],'0-½':[0,.5],'0-0':[0,0]};
  const cases=await page.evaluate(()=>{
    const c=cpCorrections, t=getCurrentTournament(), p=t.pairings, b=p.liveBoards[1][0];
    t.settings.fideRated='No';
    t.regulations.rating='';
    p.corrections={policy:'Flexible'};
    const cases=[];
    function change(corrected){
      if(c.result(b)!==corrected) c.apply(t,{gameId:c.key(1,b),round:1,corrected,stage:'review'});
    }
    for(const from of c.options(b)) for(const to of c.options(b)) {
      if(from===to) continue;
      change(from);
      change(to);
      cases.push({from,to,scores:tournamentState().rows.map(p=>p.score)});
    }
    delete p.corrections;
    return cases;
  });
  assert.equal(cases.length,72);
  for(const item of cases) assert.deepEqual(item.scores,points[item.to],JSON.stringify(item));
  for (const [n,cycles] of [[10,1],[11,1],[20,1],[10,2]]) {
    const players=roster(n), rounds=(n-1+n%2)*cycles;
    await setup(players,rounds,false);
    const rr=await page.evaluate(({cycles})=>{
      const c=cpCorrections,t=getCurrentTournament(),p=t.pairings;
      t.settings.tournamentFormat='Individual Round Robin';
      t.settings.pairingSystem='Round Robin - Berger Tables';
      setVal('tournamentFormat',t.settings.tournamentFormat);
      t.settings.roundRobinCycles=cycles;
      const {schedule}=buildCompleteBergerScheduleForRows(tournamentState().rows,cycles,'w');
      p.liveBoards=schedule;
      for(const row of Object.values(schedule)) for(const b of row) if(b.blackKey && b.whiteKey) b.result='1 - 0';
      const expected=structuredClone(schedule);
      const index=schedule[1].findIndex(b=>b.blackKey&&b.whiteKey);
      expected[1][index].result='0 - 1';
      c.apply(t,{round:1,gameId:c.key(1,schedule[1][index]),stage:'review',decision:'official',reviewed:true,reason:'TEST ONLY',corrected:'0 - 1'});
      const rows=calculateFinalStandings().players.map(p=>[p.id,p.score,p.sonneborn]);
      const history=Object.values(schedule).map(bs=>bs.filter(b=>b.whiteKey&&b.blackKey).map(b=>[+b.whiteKey.slice(6),+b.blackKey.slice(6),b.result]));
      delete p.corrections;
      return {ok:JSON.stringify(expected)===JSON.stringify(schedule),rows,history};
    },{cycles});
    assert.ok(rr.ok);
    assert.equal(rr.history.length,rounds);
    assert.equal(rr.history.flat().length,n*(n-1)*cycles/2);
    const ref=referenceStandings(players,rr.history,rounds,true);
    for(const [id,score,sb] of rr.rows) {
      const row=ref.find(x=>x.id===id);
      assert.equal(score,row.score,'RR score '+n+' player '+id);
      assert.equal(sb,row.values.SB,'RR SB '+n+' player '+id);
    }
  }
  console.log('72 transitions and four Berger schedules passed');
  await setup(roster(20),9,false);
  const generate=()=>page.evaluate(async()=>{
    const trf=buildPairingEngineTRF('w'),round=getLatestGeneratedRound()+1;
    const response=await cpDesktopWebEngine('/pair',{body:JSON.stringify({trf,round,rounds:9,topColor:'W'})});
    const result=await response.json();
    if(!result.ok) throw Error(result.error);
    return {trf,output:result.output};
  });
  const control=[];
  for(let r=1;r<=9;r++){
    const generated=await generate();
    const boards=generated.output.trim().split(/\r?\n/).slice(1).map((line,i)=>[...line.split(/\s+/).map(Number),i%2?'½ - ½':'1 - 0']);
    control.push(boards);
    await setRound(r,boards);
    if(r===7||r===8) {
      const original=await generate();
      if(r===7) await page.evaluate(()=>{
        const t=getCurrentTournament(),c=cpCorrections;
        t.settings.fideRated='Yes';
        const info={round:2,gameId:c.key(2,t.pairings.liveBoards[2][0]),stage:'after',corrected:'0 - 1'};
        c.apply(t,info);
      });
      else await page.evaluate(()=>{delete getCurrentTournament().pairings.corrections;});
      assert.deepEqual(await generate(),original);
      if(r===8) await page.evaluate(()=>{
        const t=getCurrentTournament(),c=cpCorrections;
        c.apply(t,{round:2,gameId:c.key(2,t.pairings.liveBoards[2][0]),stage:'after',corrected:'0 - 1'});
      });
    }
  }
  const reports=await page.evaluate(async()=>{
    const c=cpCorrections, t=getCurrentTournament(),api=window.__cpTrfCompliance;
    t.pairings.corrections.completed=new Date().toISOString();
    const b=t.pairings.liveBoards[2][0], id=c.key(2,b);
    const settings={city:'TEST ONLY',country:'BUL',chiefArbiter:'TEST ONLY',tournamentType:'real',
      startDate:'2026-03-01T10:00',endDate:'2026-03-01T19:00',timeControl:'15+5',tournamentRatingType:'Rapid',fideRated:'Yes'};
    for(const [k,v] of Object.entries(settings)) setVal(k,v);
    Object.assign(t.settings,settings);
    t.players.forEach((p,i)=>{p.fideId=String(90000000+i);p.birth='1990';p.gender='m';});
    t.schedule.rows=Array.from({length:9},(_,i)=>({event:'Round '+(i+1),dateTime:'2026-03-01T'+(10+i)+':00'}));
    renderSchedule();
    const make=version=>{
      const check=api.validate(version,9,{strict:true,syncUi:false});
      const report=api.build(version,9,{strict:true,prevalidated:check});
      if(version===26){
        const exchange=api.strictExchangeCheck(report.text,{throughRound:9,requireRoundDates:true});
        if(!exchange.ok) throw Error(exchange.errors.join(' '));
      }
      return report.text.split(/\r?\n/).filter(l=>l.startsWith('001 '));
    };
    const baseline=JSON.stringify(calculateFinalStandings().players.map(p=>[p.id,p.score,p.buchholz,p.sonneborn]));
    const out=[];
    for(const corrected of ['0 - 1','½ - ½','0F - 1F','0F - 0F']){
      if(corrected!=='0 - 1') c.apply(t,{round:2,gameId:id,stage:'after',corrected});
      for(const v of [16,26]) {
        const original=make(v);
        const copy=c.rating(t,9,()=>make(v));
        const codes=report=>[b.whiteKey,b.blackKey].map(k=>report[Number(k.slice(6))-1][108]);
        out.push({v,corrected,official:codes(original),rating:codes(copy),same:baseline===JSON.stringify(calculateFinalStandings().players.map(p=>[p.id,p.score,p.buchholz,p.sonneborn]))});
      }
    }
    return out;
  });
  for (const x of reports) {
    assert.ok(x.same);
    assert.deepEqual(x.official,['1','0'],JSON.stringify(x));
    assert.deepEqual(x.rating,{'0 - 1':['0','1'],'½ - ½':['=','='],'0F - 1F':['-','+'],'0F - 0F':['-','-']}[x.corrected]);
  }
  for(const version of [16,26]) {
    const download=page.waitForEvent('download',{timeout:15000});
    const white=await page.evaluate(v=>{
      const t=getCurrentTournament();
      const b=t.pairings.liveBoards[2][0];
      void window['exportTRF'+v]();
      return +b.whiteKey.slice(6);
    },version);
    await page.locator('#trfRoundTo').selectOption('9');
    await page.locator('#trfRoundRangeModal .primary').click();
    await page.getByText(/Apply 1 rating-only correction/).first().waitFor({timeout:4000});
    await page.locator('#appMessageOk').click();
    const warning=page.locator('#appMessageOk');
    if(await warning.isVisible()) await warning.click();
    const file=await download;
    const text=await readFile(await file.path(),'utf8');
    assert.match(file.suggestedFilename(),new RegExp('FIDE_Rating_TRF'+version),text.slice(0,600));
    assert.equal(text.split(/\r?\n/).filter(l=>l.startsWith('001 '))[white-1][108],'-');
    assert.equal(await page.evaluate(()=>getCurrentTournament().pairings.liveBoards[2][0].result),'1 - 0');
  }
  await page.evaluate(()=>{const t=getCurrentTournament(); delete t.pairings.corrections;delete t.pairings.liveBoards[9];});
  control[1][0][2]='0 - 1';
  await setRound(2,control[1]);
  const reference=await generate();
  control[1][0][2]='1 - 0';
  await setRound(2,control[1]);
  await page.evaluate(()=>{
    const t=getCurrentTournament(),c=cpCorrections;
    c.apply(t,{round:2,gameId:c.key(2,t.pairings.liveBoards[2][0]),stage:'during',corrected:'0 - 1',decision:'official',reviewed:true,reason:'Delayed TEST ONLY'});
  });
  assert.deepEqual(await generate(),reference);
  console.log('Future Gacrux pairing and rating projection passed');
}
