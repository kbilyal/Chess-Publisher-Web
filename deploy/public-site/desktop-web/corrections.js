// Inputs are stable registration keys, never board positions or display names.
globalThis.cpCorrections = (() => {
  const games = ['1 - 0','½ - ½','0 - 1','1F - 0F','0F - 1F','0F - 0F'];
  const unusual = ['½-0','0-½','0-0'];
  const byes = ['½ BYE','0 BYE'];
  const late = 'Under FIDE Article 4.3, the following round has already finished. This correction will be applied for rating submission only. Official standings and tournament scores will remain unchanged.';
  const state = t => t?.pairings?.corrections || {};
  const history = t => state(t).history || [];
  const active = t => history(t).filter(e=>!e.archived);
  const timing = (t,r) => state(t).rounds?.[r] || {};
  const result = b => b.cpUnusualResult || b.result;
  const key = (round,b) => JSON.stringify([Number(round),b.whiteKey || '',b.blackKey || '']);
  const rr = t => /round robin|berger/i.test([t.settings.tournamentFormat,t.settings.pairingSystem].join(' '));
  const flexible = t => rr(t) || (String(t.settings.fideRated).toLowerCase()==='no' &&
    !/^FIDE .*Rated$/i.test(t.regulations?.rating || ''));
  const policy = t => state(t).policy || (rr(t) ? 'Competition rules' : 'FIDE Strict');
  function requireValid(ok,message) { if(!ok) throw new Error(message); }
  function options(b) {
    if (b.whiteKey && b.blackKey && b.whiteKey!==b.blackKey) return [...games,...unusual];
    return (b.whiteKey || b.blackKey) && byes.includes(result(b)) ? byes : [];
  }
  function find(t,round,id) {
    const rows = t.pairings.liveBoards[round] || [];
    const matches = rows.filter(b=>key(round,b)===id);
    requireValid(matches.length===1,'Game missing or duplicated. Review the pairing.');
    const b=matches[0];
    for(const k of [b.whiteKey,b.blackKey].filter(Boolean))
      requireValid(rows.filter(x=>x.whiteKey===k || x.blackKey===k).length===1,'Duplicate player in round.');
    return b;
  }
  function set(b,value) {
    requireValid(options(b).includes(value),'Unsupported result or bye allocation.');
    delete b.cpUnusualResult;
    delete b.cpUnusualAt;
    b.result=value;
    if(unusual.includes(value)) {
      b.result='½ - ½';
      b.cpUnusualResult=value;
    }
  }
  function eligibility(t,r,input) {
    const p=policy(t), next=timing(t,r+1), current=timing(t,r);
    const notified=Date.parse(input.reportedAt);
    const review=message=>({review:message,scope:input.decision});
    const official={scope:'official'};
    const rating={scope:'rating',message:late};
    requireValid(!input.reportedAt || (Number.isFinite(notified)&&notified<=Date.now()),'Check the notification time.');
    requireValid(Number.isInteger(r) && r>0 && r<=Number(t.settings.rounds),'Invalid round.');
    requireValid(!input.stage || (!input.reportedAt && ['early','during','after','review'].includes(input.stage)),'Use either a time or a declared stage.');
    requireValid(input.reportedAt || input.stage,'Enter the notification time or declare the stage.');
    if(p==='Flexible') {
      requireValid(flexible(t),'Select FIDE Strict in Tournament Settings for rated Swiss play.');
      return official;
    }
    if(rr(t)) return review('Apply the competition regulations for Round Robin.');
    requireValid(p==='FIDE Strict','Review the correction policy in Settings.');
    const generated=Date.parse(next.generated), end=Date.parse(next.finished);
    const deadline=Date.parse(current.deadline), published=Date.parse(current.results);
    const paired=!!t.pairings.liveBoards[r+1]?.length;
    const delayed=!!t.pairings.liveBoards[r+2]?.length || !!state(t).completed;
    if(r>=Number(t.settings.rounds)) return review('Final round. Review the competition regulations.');
    if(['during','after'].includes(input.stage)) requireValid(paired,'No following pairing recorded. Verify the stage.');
    if(notified>end || (!input.reportedAt && input.stage==='after')) return rating;
    if(notified===end || notified===generated || notified===deadline)
      return review('Notification on a timing boundary. Verify the announced terms and sequence.');
    if(notified<published) return review('Notification precedes recorded publication. Check the timeline.');
    if(input.stage==='during' || input.stage==='early') {
      if(input.stage==='early' && !paired && current.deadline && current.results) return official;
      return {...official,review:delayed || (input.stage==='early' && paired)
        ? 'Delayed processing or early pairing. Confirm the declared stage and retain intervening pairings under Articles 4.3 and 4.4.'
        : 'Confirm the declared notification stage under Article 4.3.'};
    }
    if(notified<deadline && paired && generated<deadline && notified>=published)
      return {...official,review:'Pairing generated before the deadline. Review Articles 4.3 and 4.4. No re-pairing will occur.'};
    if(!input.reportedAt || !Number.isFinite(deadline) || !Number.isFinite(published) ||
        (paired && (!Number.isFinite(generated) || !Number.isFinite(end))))
      return review('Confirm the declared stage and missing timing information under Article 4.3.');
    if(notified<deadline || (notified>generated && notified<end))
      return delayed || (paired && notified<generated)
        ? {...official,review:'Delayed processing. Review intervening pairings and retain them.'} : official;
    return review('Deadline expired before pairing. Chief Arbiter ruling required.');
  }
  function pending(t) {
    const map=new Map();
    for(const event of active(t)) {
      if(event.scope==='official' || event.corrected===event.official) map.delete(event.gameId);
      else map.set(event.gameId,event);
    }
    return map;
  }
  function plan(t,input) {
    const {round,gameId,corrected}=input;
    const b=find(t,round,gameId), official=result(b);
    const decision=eligibility(t,round,input);
    const {scope,review}=decision;
    requireValid(scope==='rating'||scope==='official',review || 'Select a ruling.');
    const override=pending(t).get(gameId);
    const original=scope==='rating' && override ? override.corrected : official;
    requireValid(options(b).includes(official) && options(b).includes(corrected) && !b.adjourned,'Select a completed game or requested bye.');
    requireValid(original!==corrected,'Choose a different result.');
    requireValid(scope!=='rating'||(games.includes(corrected)&&games.includes(official)),'This result requires separate Rating Officer review.');
    requireValid(!override || scope==='rating','Reverse the pending rating correction first.');
    const latest=Math.max(...Object.keys(t.pairings.liveBoards).filter(r=>t.pairings.liveBoards[r]?.length).map(Number));
    return {...decision,round,gameId,original,corrected,official,policy:policy(t),board:b.board,
      whiteKey:b.whiteKey,blackKey:b.blackKey,through:latest,stage:input.stage,reportedAt:input.reportedAt,
      reason:input.reason,arbiter:input.arbiter,reviewed:!!input.reviewed,
      timeline:structuredClone([timing(t,round),timing(t,round+1)])};
  }
  function apply(t,input) {
    const event=plan(t,input);
    requireValid(!event.review || (event.reviewed && event.reason?.trim()),'Confirm Chief Arbiter review and record the ruling.');
    const s=t.pairings.corrections ||= {};
    requireValid(!s.history||Array.isArray(s.history),'Invalid correction history.');
    s.id ||= t.internalId || t.cloudTournamentId || crypto.randomUUID();
    const record={...event,id:crypto.randomUUID(),tournamentId:t.internalId||s.id,at:new Date().toISOString()};
    if(event.scope==='official') set(find(t,event.round,event.gameId),event.corrected);
    (s.history ||= []).push(record);
    return event;
  }
  function historical(t,round,boards) {
    const output=structuredClone(boards);
    const snapshot=timing(t,round).historyLength;
    for(const e of history(t).slice(snapshot||0).reverse()) {
      if(e.archived||e.scope!=='official'||e.through<round||e.round>=round) continue;
      const b=find({pairings:{liveBoards:output}},e.round,e.gameId);
      requireValid(result(b)===e.corrected,'Corrected game no longer matches the audit history.');
      set(b,e.original);
    }
    return output;
  }
  // Synchronous projection. No save, asynchronous work or UI refresh in this scope.
  function project(t,events,read) {
    const before=t.pairings.liveBoards;
    const meta=t.pairings.trfImportMeta;
    try {
      t.pairings.liveBoards={...before};
      if(meta) t.pairings.trfImportMeta={...meta,importedRanks:null};
      for(const e of events) {
        t.pairings.liveBoards[e.round]=t.pairings.liveBoards[e.round].map(b=>({...b}));
        const b=find(t,e.round,e.gameId);
        requireValid(result(b)===e.official,'Official result changed. Review correction history.');
        set(b,e.corrected);
      }
      return read();
    } finally { t.pairings.liveBoards=before; if(meta) t.pairings.trfImportMeta=meta; }
  }
  function rating(t,through,read) {
    const list=[...pending(t).values()];
    if(!list.length) return read();
    requireValid(Date.parse(state(t).completed)<=Date.now() && through===Number(t.settings.rounds),'Rating corrections require confirmed tournament completion and a full report.');
    requireValid(!t.fideCompliance?.ratingReportCorrections?.length,'Reconcile legacy rating corrections before export.');
    return project(t,list,read);
  }
  function generated(t,r) {
    const s=t.pairings.corrections ||= {};
    const rounds=s.rounds ||= {};
    rounds[r]={generated:new Date().toISOString(),deadline:rounds[r]?.deadline,historyLength:history(t).length};
    delete s.completed;
  }
  // Explicit resets retire old corrections without letting them affect a reused round.
  function reset(t,round,dropPairing=false) {
    const s=t.pairings.corrections;
    if(!s) return;
    delete s.completed;
    for(const [r,row] of Object.entries(s.rounds||{})) {
      if(round && Number(r)!==round) continue;
      if(dropPairing) s.rounds[r]={deadline:row.deadline};
      else { delete row.finished; delete row.results; }
    }
    for(const event of active(t))
      if(!round || event.round===round) event.archived=new Date().toISOString();
  }
  function locked(t,r) {
    if(!t) return false;
    const time=timing(t,r);
    if(time.finished || time.results || state(t).completed) return true;
    const boards=t.pairings?.liveBoards?.[r];
    return !!boards?.length && boards.every(b=>b.result && b.result!=='-' && !b.adjourned);
  }
  return {generated,reset,active,locked,state,history,timing,result,key,rr,flexible,policy,options,find,eligibility,pending,plan,apply,historical,project,rating,late};
})();
