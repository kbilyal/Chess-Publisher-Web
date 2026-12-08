import hashlib
import re
import sys
from pathlib import Path

desktop, output = map(Path, sys.argv[1:])
html = (desktop / "ChessPublisher.html").read_text(encoding="utf-8-sig")


def replace_once(text, before, after):
    if text.count(before) != 1:
        raise SystemExit(f"Expected exactly one desktop hook: {before[:100]}")
    return text.replace(before, after, 1)


def asset_version(filename):
    asset = output / filename
    if not asset.is_file():
        return ""
    return "?v=" + hashlib.sha256(asset.read_bytes()).hexdigest()[:10]


# Windows behavior stays in the pinned source. Only the browser artifact gets
# an account-scoped storage namespace and an authoritative local engine adapter.
html = replace_once(
    html,
    '        <label style="display:flex;align-items:center;gap:7px;margin-top:13px">\n          <input id="registeredFideSetZero"',
    '''        <label style="display:flex;align-items:center;gap:7px;margin-top:13px">
          <input id="registeredFideUpdateStartingListRating" type="checkbox" checked>
          Also update the Starting List rating when applying the Official Rating
        </label>
        <label style="display:flex;align-items:center;gap:7px;margin-top:13px">
          <input id="registeredFideSetZero"''',
)
html = replace_once(
    html, '"registeredFideFieldFed","registeredFideSetZero"]',
    '"registeredFideFieldFed","registeredFideSetZero","registeredFideUpdateStartingListRating"]',
)
html = replace_once(
    html, '    rating:!!document.getElementById("registeredFideFieldRating")?.checked,',
    '''    rating:!!document.getElementById("registeredFideFieldRating")?.checked,
    startingListRating:!!document.getElementById("registeredFideUpdateStartingListRating")?.checked,''',
)
html = replace_once(
    html, "    birth:!!o.birth,sex:!!o.sex,fed:!!o.fed,setZero:!!o.setZero",
    "    birth:!!o.birth,sex:!!o.sex,fed:!!o.fed,setZero:!!o.setZero,startingListRating:!!o.rating&&!!o.startingListRating",
)
html = replace_once(
    html, '  if(options.rating) selectedFields.push(bg?"Рейтинг":"Rating");',
    '''  if(options.rating) selectedFields.push(bg?"Официален рейтинг":"Official Rating");
  if(options.rating&&options.startingListRating) selectedFields.push(bg?"Рейтинг в стартовия списък":"Starting List Rating");''',
)
html = replace_once(
    html,
    "        addChange(bg?'Официален рейтинг':'Official Rating',oldValue,newValue,()=>assignOfficialRating(p,newValue,{sourceType:window.cpBeta53?.provenanceSource?.(type)||type,reason:'consistency-update'}));",
    '''        addChange(bg?'Официален рейтинг':'Official Rating',oldValue,newValue,()=>assignOfficialRating(p,newValue,{sourceType:window.cpBeta53?.provenanceSource?.(type)||type,reason:'consistency-update'}));
        if(options.startingListRating){
          addChange(bg?'Рейтинг в стартовия списък':'Starting List Rating',n(p.rating),newValue,()=>{
            p.rating=newValue;
            p.ratingSource=type;
            p.ratingUpdatedAt=new Date().toISOString();
            window.cpBeta98?.attachTournamentProvenance?.(p,{
              rating:newValue,
              kind:'official-rating-list',
              listId:type==='std'?'fide-standard':`effective-${type}`,
              label:type==='std'?'FIDE Standard':`Effective ${typeLabel}`,
              listClass:type==='std'?'Type-A':'Derived',
              originalSourceKnown:true
            },{selectedBy:'registered-player-update'});
            startingListRatingsChanged++;
          });
        }''',
)
html = replace_once(
    html, "  for(const p of t?.players||[]){\n    migratePlayer(p);",
    '''  let startingListRatingsChanged=0;
  for(const player of t?.players||[]){
    const p=applyChanges?player:structuredClone(player);
    migratePlayer(p);''',
)
html = replace_once(
    html, "  return {type,typeLabel,changes,matched,unchanged,noFideId,notFound,birthUnavailable,ratingUnavailable,kUnavailable};\n}\nfunction wrapConsistencyEvaluator(){",
    "  return {type,typeLabel,changes,matched,unchanged,noFideId,notFound,birthUnavailable,ratingUnavailable,kUnavailable,startingListRatingsChanged};\n}\nfunction wrapConsistencyEvaluator(){",
)
html = replace_once(
    html, 'async function saveEditedPlayer(){',
    '''function cpMarkStartingListRankingChanged(cfg=getPairingEngineConfig(),latest=getLatestGeneratedRound()){
  if(latest===0){
    cfg.firstRoundRegistrationNeedsResort=true;
    cfg.firstRoundRegistrationSyncedSignature="";
  }else if(latest<4){
    cfg.rankCorrectionNeedsResort=true;
  }
  // Keep the existing pairing numbers after Round 4 has been paired.
}

async function saveEditedPlayer(){''',
)
html = replace_once(
    html, '''  if(rankDataChanged){
    if(latestForRank===0){
      cfg.firstRoundRegistrationNeedsResort=true;
      cfg.firstRoundRegistrationSyncedSignature="";
    }else if(latestForRank<4){
      cfg.rankCorrectionNeedsResort=true;
    }
    // After Round 4 has been paired, FIDE C.04.2 does not allow a generic
    // TPN reassignment for ranking-data corrections, so the existing TPN is kept.
  }''',
    '  if(rankDataChanged) cpMarkStartingListRankingChanged(cfg,latestForRank);',
)
html = replace_once(
    html, '    if(applyChanges){\n      // Player-data changes invalidate the stored Round-1 signature naturally.',
    '''    if(applyChanges){
      if(result.startingListRatingsChanged) cpMarkStartingListRankingChanged();
      // Player-data changes invalidate the stored Round-1 signature naturally.''',
)
# The Web dialog applies the exact fields and source records shown in its preview.
html = replace_once(
    html, '''        <div style="display:grid;grid-template-columns:repeat(3,minmax(180px,1fr));gap:9px 18px">
          <label><input id="registeredFideFieldName"''',
    '''        <div class="cp-player-update-fields">
          <label><input id="registeredFideFieldName"''',
)
html = html.replace('Press Start test to preview changes.', 'Press Preview Changes to review the update.')
html = replace_once(
    html, '  if(modal){ cpMarkTournamentScopedModal(modal); modal.style.display="flex"; }\n}\n\nfunction closeRegisteredPlayersFideUpdateDialog()',
    '''  window.cpBeta89?.invalidateSelection('',false);
  if(modal){ cpMarkTournamentScopedModal(modal); modal.style.display="flex"; }
}

function closeRegisteredPlayersFideUpdateDialog()''',
)
html = replace_once(
    html, '  cpClearTournamentScopedModal(modal);\n}\n\nfunction getRegisteredFideUpdateOptions()',
    '''  cpClearTournamentScopedModal(modal);
  window.cpBeta89?.invalidateSelection('',false);
}

function getRegisteredFideUpdateOptions()''',
)
html = replace_once(
    html, 'function tournamentKey(){return text(window.data?.currentTournament||\'\').trim();}',
    '''function tournamentKey(){
  const t=getCurrentTournament();
  return JSON.stringify([data.currentTournament,t?.settings?.startDate,t?.settings?.endDate,t?.players]);
}''',
)
html = replace_once(
    html, '''function capturePreview(result,options){
  const changes=Array.isArray(result?.changes)?result.changes:[];
  const ratingSelected=!!options?.rating;
  if(!ratingSelected){
    selectionSession=null;
    renderMessage('Player subset selection is available when Rating international is included in Start test.',true);
    return;
  }''',
    '''function capturePreview(result,options,lookup){
  const changes=Array.isArray(result?.changes)?result.changes:[];''',
)
html = replace_once(
    html, '    optionsSignature:optionsSignature(options),\n    detectedIds:',
    '''    optionsSignature:optionsSignature(options),
    context:cpCaptureTournamentContext(),
    lookup:structuredClone(lookup),
    detectedIds:''',
)
html = replace_once(
    html, "if(manualRunMode==='test'&&!applyChanges)capturePreview(result,options);",
    "if(manualRunMode==='test'&&!applyChanges)capturePreview(result,options,lookup);",
)
html = replace_once(
    html, 'function invalidateSelection(message){selectionSession=null;activeApplySelection=null;renderMessage(message,true);}',
    'function invalidateSelection(message,show=true){selectionSession=null;activeApplySelection=null;renderMessage(message,show);}',
)
html = replace_once(
    html, '  if(!selectionSession)return null; // Existing all-player update remains available without a preview.',
    "  if(!selectionSession)return {error:'Use Preview Changes before applying player updates.'};",
)
html = replace_once(
    html, '  if(tournamentKey()!==selectionSession.tournamentKey){',
    '  if(!cpIsTournamentContextCurrent(selectionSession.context)||tournamentKey()!==selectionSession.tournamentKey){',
)
html = html.replace(
    'Start test again', 'Preview Changes again',
).replace('since Start test', 'since the preview')
html = replace_once(
    html, '    const lookup=await lookupRegisteredPlayersInFideDirectory(registeredIds);\n    if(window.cpBeta53) await window.cpBeta53.applyDateEffectiveRatings(t,lookup,options,registeredIds,new Date());',
    '''    const lookup=applyChanges
      ?window.cpBeta89.session.lookup
      :await lookupRegisteredPlayersInFideDirectory(registeredIds,options);
    if(!applyChanges&&window.cpBeta53) await window.cpBeta53.applyDateEffectiveRatings(t,lookup,options,registeredIds,new Date());''',
)
html = replace_once(
    html, '    if(window.cpBeta54) await window.cpBeta54.verifyBeforeRequestedConsistency(t,options,registeredIds,new Date());',
    '    if(!applyChanges&&window.cpBeta54) await window.cpBeta54.verifyBeforeRequestedConsistency(t,options,registeredIds,new Date());',
)
html = replace_once(
    html, '    const result=evaluateRegisteredFideUpdate(t,lookup,options,applyChanges);',
    '''    const checkpoint=applyChanges?await cpBeginCriticalMutationCheckpoint("Update Registered Players"):null;
    if(applyChanges&&!checkpoint) return;
    if(!cpIsTournamentContextCurrent(operationContext))throw new Error("Tournament changed before the player update could be saved.");
    let result;
    try{
      result=evaluateRegisteredFideUpdate(t,lookup,options,applyChanges);
      if(applyChanges){
        if(result.rankingDataChanged) cpMarkStartingListRankingChanged();
        // The commit writes recovery and queues Cloud only after saving succeeds.
        cpStateRevision++;
        stateDirty=true;
      }
    }catch(error){
      if(checkpoint)await cpRestoreCriticalMutationCheckpoint(checkpoint,{showAlert:false,reason:"player-update-failed"});
      throw error;
    }
    if(applyChanges&&!await cpCommitCriticalMutationCheckpoint(checkpoint)){
      setRegisteredFideUpdateResult("The update could not be saved. The previous tournament was restored.",true);
      return;
    }''',
)
html = replace_once(
    html, '''      if(result.startingListRatingsChanged) cpMarkStartingListRankingChanged();
      // Player-data changes invalidate the stored Round-1 signature naturally.
      // Swiss requires Resort; Round Robin requires roster re-finalization first. Resort remains a
      // separate manual action exactly as in v1.63.
      saveData();
      if(!await cpPersistCriticalMutation("Update Registered Players")){
        throw new Error("Updated player data could not be saved to the managed tournament file.");
      }
''',
    '',
)
html = replace_once(
    html, 'async function lookupRegisteredPlayersInFideDirectory(registeredIds){',
    'async function lookupRegisteredPlayersInFideDirectory(registeredIds,options={}){',
)
html = replace_once(
    html, '''  if(fideMainDb.size){
    const byId=new Map();
    for(const id of registeredIds){
      const ref=fideMainDb.get(id);
      if(ref) byId.set(id,ref);
    }
    return {byId,source:"browser FIDE cache",requested:registeredIds.length};
  }
  throw new Error("FIDE data is not available. Start Chess-Publisher with the supplied launcher (ChessPublisher.bat) and run Download and update FIDE Databases first.");''',
    '''  const byId=new Map();
  for(const id of registeredIds){
    const ref=fideMainDb.get(id);
    if(ref) byId.set(id,ref);
  }
  const needsIdentity=options.name||options.title||options.birth||options.sex||options.fed||options.setZero;
  if(needsIdentity&&window.cpBeta72RatingLists?.searchDirectory){
    const missing=registeredIds.filter(id=>!byId.has(id));
    for(let i=0;i<missing.length;i+=6){
      await Promise.all(missing.slice(i,i+6).map(async id=>{
        const rows=await window.cpBeta72RatingLists.searchDirectory(id,1);
        const ref=rows.find(row=>String(row.fideId)===id&&String(row.name||'').trim());
        if(ref)byId.set(id,ref);
      }));
    }
  }
  return {byId,source:"FIDE browser lists and directory",requested:registeredIds.length};''',
)
html = replace_once(
    html, '  let startingListRatingsChanged=0;',
    '''  let rankingDataChanged=false;
  const updatedOfficialIds=new Set();
  const seenIds=new Set(),duplicates=new Set();
  for(const p of t?.players||[]){
    const id=String(p?.fideId||'').trim();
    if(seenIds.has(id))duplicates.add(id);
    seenIds.add(id);
  }
  let duplicateIds=0;''',
)
html = replace_once(
    html, "    const ref=lookup?.byId?.get?.(fideId);\n    if(!ref){notFound++;continue;}",
    "    if(duplicates.has(fideId)){duplicateIds++;continue;}\n    const ref=lookup?.byId?.get?.(fideId);\n    if(!ref||ref.fideUpdateMatched===false){notFound++;continue;}",
)
html = replace_once(
    html, '''        addChange(bg?'Официален рейтинг':'Official Rating',oldValue,newValue,()=>assignOfficialRating(p,newValue,{sourceType:window.cpBeta53?.provenanceSource?.(type)||type,reason:'consistency-update'}));''',
    '''        addChange(bg?'Официален рейтинг':'Official Rating',oldValue,newValue,()=>{
          assignOfficialRating(p,newValue,{sourceType:lookup.ratingPeriodKey?`FIDE ${typeLabel} ${lookup.ratingPeriodKey}`:type,reason:'consistency-update'});
          p.officialRatingSource=type;
          p.officialRatingUpdatedAt=new Date().toISOString();
          updatedOfficialIds.add(fideId);
        });''',
)
html = replace_once(html, '            startingListRatingsChanged++;', '            rankingDataChanged=true;')
html = replace_once(
    html, "if(newValue)addChange(bg?'Име':'Name',oldValue,newValue,()=>{p.name=newValue;});",
    "if(newValue)addChange(bg?'Име':'Name',oldValue,newValue,()=>{p.name=newValue;rankingDataChanged=true;});",
)
html = replace_once(
    html, "const oldValue=String(p.title||'').trim().toUpperCase(),newValue=String(ref.title||ref.wTitle||'').trim().toUpperCase();if(newValue)addChange(bg?'Титла':'Title',oldValue||'-',newValue,()=>{p.title=newValue;});",
    "const oldValue=normalizePlayerTitle(p.title),newValue=normalizePlayerTitle(ref.title)||normalizePlayerTitle(ref.wTitle);if(newValue)addChange(bg?'Титла':'Title',oldValue||'-',newValue,()=>{p.title=newValue;rankingDataChanged=true;});",
)
html = replace_once(
    html, "if(newValue&&newValue!=='FIDE')addChange('FED'",
    "if(/^[A-Z]{3}$/.test(newValue))addChange('FED'",
)
html = replace_once(
    html, "    if(options?.birth){const oldValue=String(p.birth||'-').trim()||'-',newValue=String(ref.birth||'-').trim()||'-';if(/^(?:19\\d{2}|20[0-3]\\d)$/.test(newValue))addChange(bg?'Рожд.':'Birth',oldValue,newValue,()=>{p.birth=newValue;});else birthUnavailable++;}",
    '''    if(options?.birth){
      const oldValue=normalizeImportedBirth(p.birth).value;
      const newValue=normalizeImportedBirth(ref.birth).value;
      if(newValue==='-')birthUnavailable++;
      else{
        const [year,month,day]=newValue.split('/');
        const [oldYear,oldMonth]=oldValue.split('/');
        const lessSpecific=year===oldYear&&(month==='00'||(month===oldMonth&&day==='00'));
        if(!lessSpecific)addChange(bg?'Рожд.':'Birth',oldValue,newValue,()=>{p.birth=newValue;});
      }
    }''',
)
html = replace_once(
    html, "    if(applyChanges&&options?.rating){p.officialRatingSource=type;p.officialRatingUpdatedAt=new Date().toISOString();}\n    if(applyChanges) syncTournamentProvenance(p);",
    '    if(applyChanges&&playerChanges.length) syncTournamentProvenance(p);',
)
html = replace_once(
    html, 'kUnavailable,startingListRatingsChanged};',
    'kUnavailable,rankingDataChanged,updatedOfficialIds,duplicateIds};',
)
html = replace_once(
    html, '  // Finish with the same quick counters',
    '''  if(result.duplicateIds) report+=`\\n${bg?"Пропуснати с дублиран FIDE ID":"Skipped with duplicate FIDE ID"}: ${result.duplicateIds}\\n`;
  // Finish with the same quick counters''',
)
html = replace_once(
    html, '    setRegisteredFideUpdateResult(summary);',
    '''    setRegisteredFideUpdateResult(summary
      +(options.k?`\\n${bg?"Без публикуван K-Factor":"K-Factor unavailable"}: ${result.kUnavailable}`:'')
      +(result.duplicateIds?`\\n${bg?"Пропуснати с дублиран FIDE ID":"Skipped with duplicate FIDE ID"}: ${result.duplicateIds}`:''));''',
)
html = replace_once(
    html, "if(e.available||options.setZero) annotateOfficialPlayer(p,e,periodKey);",
    "if(result.updatedOfficialIds?.has(id)) annotateOfficialPlayer(p,e,periodKey);",
)
html = replace_once(
    html, 'function parseTargetRatings(text,ids){',
    'function parseTargetRatings(text,ids,{type,kFactors}={}){',
)
html = replace_once(
    html, '    if(row&&String(row.fideId)===id) result.set(id,Number(row.rating)||0);',
    '''    if(row&&String(row.fideId)===id){
      result.set(id,Number(row.rating)||0);
      if(kFactors){
        const verifiedRow=window.cpBeta72RatingLists?.parseFixedWidthLine(line,type,'');
        if(verifiedRow?.fideId===id&&verifiedRow.rating===row.rating&&verifiedRow.k>0)kFactors.set(id,verifiedRow.k);
      }
    }''',
)
html = replace_once(
    html, 'async function historyCachePut(type,periodKey,ratings,ids,sourceUrl){',
    'async function historyCachePut(type,periodKey,ratings,ids,sourceUrl,kFactors){',
)
html = replace_once(
    html, '    queriedIds:normalizeIds(ids),ratings:obj,',
    '    queriedIds:normalizeIds(ids),ratings:obj,kFactors:Object.fromEntries(kFactors||[]),',
)
html = replace_once(
    html, 'async function loadRatings(type,periodKey,ids){',
    'async function loadRatings(type,periodKey,ids,{needK=false}={}){',
)
html = replace_once(
    html, "    if(current) return {ratings:current,sourceUrl:'current FIDE cache',from:'current-cache'};",
    '''    if(current){
      const kFactors=new Map();
      for(const id of current.keys()){
        const row=fideMainDb.get(id);
        if(row?.[`${type}Period`]===periodKey&&Number(row[`${type}K`])>0)kFactors.set(id,Number(row[`${type}K`]));
      }
      return {ratings:current,kFactors,sourceUrl:'current FIDE cache',from:'current-cache'};
    }''',
)
html = replace_once(
    html, '''  try{
    const cached=await historyCacheGet(type,periodKey);
    if(cacheCovers(cached,ids)) return {ratings:mapFromSnapshot(cached,ids),sourceUrl:String(cached.sourceUrl||''),from:'historical-cache'};
  }catch(err){ console.warn('Historical FIDE cache read warning:',err); }''',
    '''  let cachedList=null;
  try{
    const cached=await historyCacheGet(type,periodKey);
    if(cacheCovers(cached,ids)){
      const kFactors=new Map(Object.entries(cached.kFactors||{}));
      cachedList={ratings:mapFromSnapshot(cached,ids),kFactors,sourceUrl:String(cached.sourceUrl||''),from:'historical-cache'};
      if(!needK||cached.kFactors) return cachedList;
    }
  }catch(err){ console.warn('Historical FIDE cache read warning:',err); }''',
)
html = replace_once(
    html, '''  }catch(err){
    throw new Error(`The required FIDE ${LABELS[type]} list for ${periodLabel(periodKey)} could not be downloaded. The consistency check was not run with a different list.`);
  }
  if(!response.ok) throw new Error(`The required FIDE ${LABELS[type]} list for ${periodLabel(periodKey)} is unavailable (HTTP ${response.status}). The consistency check was not run with a different list.`);''',
    '''  }catch(err){
    if(cachedList) return cachedList;
    throw new Error(`The required FIDE ${LABELS[type]} list for ${periodLabel(periodKey)} could not be downloaded. The consistency check was not run with a different list.`);
  }
  if(!response.ok){
    if(cachedList) return cachedList;
    throw new Error(`The required FIDE ${LABELS[type]} list for ${periodLabel(periodKey)} is unavailable (HTTP ${response.status}). The consistency check was not run with a different list.`);
  }''',
)
html = replace_once(
    html, '''  const ratings=parseTargetRatings(text,ids);
  try{ await historyCachePut(type,periodKey,ratings,ids,url); }catch(err){ console.warn('Historical FIDE cache save warning:',err); }
  return {ratings,sourceUrl:url,from:'official-archive'};''',
    '''  const kFactors=new Map();
  const ratings=parseTargetRatings(text,ids,{type,kFactors});
  try{ await historyCachePut(type,periodKey,ratings,ids,url,kFactors); }catch(err){ console.warn('Historical FIDE cache save warning:',err); }
  return {ratings,kFactors,sourceUrl:url,from:'official-archive'};''',
)
html = replace_once(
    html, '''async function applyDateEffectiveRatings(t,lookup,options,ids,checkDate=new Date()){
  if(!options?.rating) return lookup;''',
    '''async function applyDateEffectiveRatings(t,lookup,options,ids,checkDate=new Date()){
  if(!options?.rating&&!options?.k) return lookup;''',
)
html = replace_once(
    html, 'const loaded=await loadRatings(type,target.periodKey,ids);',
    'const loaded=await loadRatings(type,target.periodKey,ids,{needK:!!options.k});',
)
html = replace_once(
    html, '    ref[availableField]=rating>0;\n    byId.set(id,ref);',
    '''    ref[availableField]=rating>0;
    ref[`${type}K`]=Number(loaded.kFactors?.get(id))||0;
    ref.fideUpdateMatched=original.has(id)||rating>0;
    byId.set(id,ref);''',
)
html = replace_once(
    html, '''async function verifyBeforeRequestedConsistency(t,options,ids,checkDate=new Date()){
  if(!options?.rating){''',
    '''async function verifyBeforeRequestedConsistency(t,options,ids,checkDate=new Date()){
  if(!options?.rating&&!options?.k){''',
)
html = replace_once(
    html, 'async function applyEffectiveLookup(lookup,type,periodKey,ids){',
    'async function applyEffectiveLookup(lookup,type,periodKey,ids,needK=false){',
)
html = replace_once(
    html, '''  const standard=await window.cpBeta53.loadRatings('std',String(periodKey||''),ids||[...lookup.byId.keys()]);
  for(const [id,ref] of lookup.byId.entries()) annotateReference(ref,type,standard.ratings.get(String(id))||0);''',
    '''  const standard=await window.cpBeta53.loadRatings('std',String(periodKey||''),ids||[...lookup.byId.keys()],{needK});
  for(const [id,ref] of lookup.byId.entries()){
    annotateReference(ref,type,standard.ratings.get(String(id))||0);
    if(ref[`${type}Fallback`]){
      ref.fideUpdateMatched=true;
      ref[`${type}K`]=Number(standard.kFactors?.get(String(id)))||0;
    }
  }''',
)
html = replace_once(
    html, '    if(!options?.rating) return out;',
    '    if(!options?.rating&&!options?.k) return out;',
)
html = replace_once(
    html, '    return applyEffectiveLookup(out,type,periodKey,ids);',
    '    return applyEffectiveLookup(out,type,periodKey,ids,!!options.k);',
)
dialog = re.search(
    r'<!-- NEW TOURNAMENT / OPEN EXISTING -->.*?<style id="cpNewTournamentLayoutStyle">.*?</style>',
    html,
    re.DOTALL,
)
if not dialog:
    raise SystemExit("Unable to locate the desktop tournament dialog.")
html = replace_once(
    html, dialog.group(), Path(__file__).with_name("tournament-dialog.html").read_text(encoding="utf-8").rstrip(),
)
html = replace_once(
    html,
    '    const el=document.getElementById(id);el?.classList.remove("cp-selected");el?.setAttribute("aria-checked","false");',
    '    const el=document.getElementById(id);if(el)el.checked=false;',
)
html = replace_once(
    html,
    '    el?.classList.toggle("cp-selected",selected);el?.setAttribute("aria-checked",selected?"true":"false");',
    '    if(el)el.checked=selected;',
)
format_copy = re.search(
    r'  const title=document.getElementById\("cpNewTournamentKindTitle"\);.*?(?=  if\(options\?\.focusName)',
    html,
    re.DOTALL,
)
if not format_copy:
    raise SystemExit("Unable to locate the desktop tournament format labels.")
html = replace_once(html, format_copy.group(), "")
html = replace_once(
    html,
    '  document.getElementById("cpNewTournamentBackBtn")?.classList.add("hidden");\n  const map=',
    '''  document.getElementById("cpNewTournamentBackBtn")?.setAttribute("aria-pressed","true");
  document.getElementById("cpNewOnlineChoice")?.setAttribute("aria-pressed","false");
  const map=''',
)
html = replace_once(
    html,
    '  document.getElementById("cpNewTournamentBackBtn")?.classList.add("hidden");\n  document.getElementById("cpNewOnlineTokenHelp")',
    '  document.getElementById("cpNewOnlineTokenHelp")',
)
html = replace_once(html, '  cpNewTournamentKind="online";\n', "")
html = replace_once(
    html,
    '  document.getElementById("cpNewTournamentBackBtn")?.classList.remove("hidden");',
    '''  document.getElementById("cpNewTournamentBackBtn")?.setAttribute("aria-pressed","false");
  document.getElementById("cpNewOnlineChoice")?.setAttribute("aria-pressed","true");''',
)
html = replace_once(html, 'document.getElementById("cpNewSwissChoice")?.focus()', 'document.getElementById("cpNewLocalChoice")?.focus()')
html = replace_once(
    html, '''onclick="printFinalStandingsTxt()">TXT Print</button>''',
    '''onclick="openStandingsTxtExportDialog()">Export TXT</button>''',
)

html = re.sub(r"\b(?:window\.)?localStorage\.", "window.cpWebStorage.", html)
html = html.replace('return location.protocol==="http:" && location.hostname==="127.0.0.1";', "return false;")
html = html.replace("indexedDB.open(", "window.cpWebDatabase.open(")
html = html.replace("indexedDB.deleteDatabase(", "window.cpWebDatabase.deleteDatabase(")
html = replace_once(html, "  bootApplication().catch(err=>{", "  if(!window.cpDesktopWebAllowed) return;\n  bootApplication().catch(err=>{")
html = replace_once(
    html, 'if(location.protocol!=="http:" || location.hostname!=="127.0.0.1"){',
    'if(!window.cpDesktopWebEngine && (location.protocol!=="http:" || location.hostname!=="127.0.0.1")){',
)
html = replace_once(
    html, "async function fetchLocalEngine(path,options={},retries=0){",
    "async function fetchLocalEngine(path,options={},retries=0){\n  if(window.cpDesktopWebEngine) return window.cpDesktopWebEngine(path,options);",
)
html = replace_once(
    html, "const managedFileRequired=!!force && !!saveContext?.name;",
    "const managedFileRequired=!!force && !!saveContext?.name && !window.cpDesktopWebAllowed;",
)
html = replace_once(
    html, "if(!force && !idbOk && !localOk && !managedFileOk)",
    "if((!force || window.cpDesktopWebAllowed) && !idbOk && !localOk && !managedFileOk)",
)
html = replace_once(
    html, "data={currentTournament:name,tournaments:{[name]:tournament},preferences:",
    "data={currentTournament:name,tournaments:{...(data?.tournaments||{}),[name]:tournament},preferences:",
)
html = replace_once(
    html, """    <div id="tabDgt" class="tab" onclick="showTab('dgt',this)">DGT Boards</div>\n""", "",
)
dgt_start = "    <!-- DGT FOUNDATION / HARDWARE DIAGNOSTICS ONLY -->"
dgt_end = "    <!-- CHESS-RESULTS -->"
if html.count(dgt_start) != 1 or html.count(dgt_end) != 1:
    raise SystemExit("Unable to locate the desktop DGT Boards page.")
start = html.index(dgt_start)
end = html.index(dgt_end, start)
html = html[:start] + html[end:]
html = replace_once(html, ' dgt:"tabDgt",', "")
html = replace_once(
    html, "function showTab(id,button){",
    'function showTab(id,button){\n  if(id==="dgt"||id==="hub"||id==="cloudWorkspace"){id="main";button=document.getElementById("tabMain");}',
)
autosave_control = re.compile(r'      <label class="autosave-switch"[^\n]+</label>')
if len(autosave_control.findall(html)) != 1:
    raise SystemExit("Expected one desktop Autosave switch.")
html = autosave_control.sub(
    '      <span id="cpWebCloudSaveStatus" role="status">Saving…</span>\n'
    '      <button id="cpWebHeaderChessResultsBtn" type="button" class="cp-header-sync-btn cp-header-cr-btn" onclick="publishChessResultsTournament();event.stopPropagation()" title="Publish or update this tournament on Chess-Results using the existing authenticated Chess-Results workflow" aria-label="Publish to Chess-Results">Publish to Chess-Results</button>',
    html,
    count=1,
)
html, recovery_mounts = re.subn(
    r'(?m)^([ \t]*<div [^\n]*id="classicMenuBar")',
    r'<div id="cpWebRecoveryStatus" role="alert" hidden></div>\n\1',
    html,
)
if recovery_mounts != 1:
    raise SystemExit("Expected one recovery message mount.")
html = replace_once(
    html,
    '            <!-- CP-BETA18-PAIRINGS-CHESSRESULTS-PUBLISH -->\n'
    '            <button id="pairingsChessResultsPublishBtn" type="button" class="primary" onclick="publishChessResultsTournament()" title="Publish or update this tournament on Chess-Results using the existing authenticated Chess-Results workflow">Publish to Chess-Results</button>\n',
    "",
)
html = replace_once(
    html,
    '  const pairingsPublish=document.getElementById("pairingsChessResultsPublishBtn");',
    '  const pairingsPublish=document.getElementById("cpWebHeaderChessResultsBtn");',
)
html = replace_once(
    html, '    autosaveEnabled=pref===null ? true : pref!=="0";', "    autosaveEnabled=true;",
)
boot_start = html.index("  startApplication();", html.index("async function bootApplication"))
boot_end = html.index("  // V91:", boot_start)
html = html[:boot_start] + '''  await window.cpWebBootstrap(data);
  cpWebRenderCloudTournament(startApplication);
  window.cpWebStartPersistence();

''' + html[boot_end:]
html = replace_once(
    html, '      <span id="saveIndicator" class="save-indicator saved">Saved</span>\n', "",
)
html = replace_once(
    html, '''function getStandingsLotValue(player){
  const t=getCurrentTournament();
  if(!t) return 0;''',
    '''let cpWebCloudRenderDepth=0;
function cpWebRenderCloudTournament(render){
  cpWebCloudRenderDepth++;
  try{return render();}
  finally{cpWebCloudRenderDepth--;}
}

function getStandingsLotValue(player){
  const t=getCurrentTournament();
  if(!t) return 0;
  // Rendering a downloaded snapshot is read-only. Keep any recorded lots.
  if(cpWebCloudRenderDepth||!getLatestGeneratedRoundForTournament(t)){
    return Number(t.pairings?.standingsLots?.[standingsLotKey(player)])||0;
  }''',
)
html = replace_once(
    html, "function ensurePairingNumbers(tournament=getCurrentTournament()){",
    "function ensurePairingNumbers(tournament=getCurrentTournament(),{preserveAssigned=cpWebCloudRenderDepth>0}={}){",
)
html = replace_once(
    html, '  if(!generated && (tournament?.settings?.initialRankSorting||"automatic")==="automatic"){',
    '''  // Older saves can have a newly registered player without a number.
  // When displaying Cloud content, fill the gap without renumbering the roster.
  const hasAssignedNumber=players.some(player=>Number.isSafeInteger(Number(player.pairingNumber))&&Number(player.pairingNumber)>0);
  if(!generated && (!preserveAssigned || !hasAssignedNumber) && (tournament?.settings?.initialRankSorting||"automatic")==="automatic"){''',
)
html = replace_once(
    html, '  if(text) text.textContent=autosaveEnabled?"Autosave On":"Autosave Off";',
    '  if(text) text.textContent="";',
)
html = replace_once(
    html, "function saveData(){\n  cpStateRevision++;",
    "function saveData(){\n  if(!cpAutosaveCaptureSync) cpStateRevision++;\n  if(!cpAutosaveCaptureSync && !cpManagedCheckpointCaptureDepth && !cpTournamentScopedOperationBusy) window.cpWebCaptureTournament?.();",
)
html = replace_once(
    html, '  if(cpManagedCheckpointCaptureDepth>0)return;\n  try{\n    window.cpWebStorage.setItem(STORAGE_KEY,JSON.stringify(data));',
    '  if(cpManagedCheckpointCaptureDepth>0)return;\n  if(autosaveEnabled) try{\n    window.cpWebStorage.setItem(STORAGE_KEY,JSON.stringify(data));',
)
html = replace_once(
    html, '    el.addEventListener("change",saveAll);',
    '''    el.addEventListener("change",saveAll);
    if(el.matches('input:not([type]), input[type="text"], input[type="email"], input[type="tel"], input[type="url"], textarea')){
      // The tournament name still commits only through its rename handler.
      if(el.id!=="mainTournamentName") el.setAttribute("data-cp-web-input-autosave", "");
      el.addEventListener("input",cpQueueWebFieldAutosave);
    }''',
)
html = replace_once(
    html, 'function scheduleAutosave(){',
    '''function cpQueueWebFieldAutosave(){
  cpStateRevision++;
  if(!cpAutosaveCaptureSync){
    cpAutosaveCaptureSync=true;
    try{saveAll();}finally{cpAutosaveCaptureSync=false;}
    window.cpWebCaptureTournament?.();
  }
  scheduleAutosave();
}

function scheduleAutosave(){''',
)
paused_start = html.index("    if(!autosaveEnabled && !force){")
paused_end = html.index("\n    }", paused_start) + len("\n    }")
html = html[:paused_start] + html[paused_end:]
html = replace_once(
    html, '''document.addEventListener("visibilitychange",()=>{
  if(document.visibilityState==="hidden" && stateDirty){
    try{
      writeLocalBackup(getPersistentSnapshot());
      if(autosaveEnabled) writePersistentState(false);
    }catch{}
  }
});''',
    '''document.addEventListener("visibilitychange",()=>{
  if(document.visibilityState!=="hidden" || !stateDirty || !autosaveEnabled)return;
  // Capture the active field before a mobile browser suspends this page.
  void cpRunAutosaveCheckpoint().catch(error=>console.warn("Cloud background checkpoint:",error));
  try{writeLocalBackup(getPersistentSnapshot());}catch{}
});''',
)
html = replace_once(
    html, "async function fileSaveTournament(silent=false){",
    "async function fileSaveTournament(silent=false,options){",
)
# Save As is a portable recovery export in the browser. Native Windows keeps
# its managed file workflow, and the Web workspace keeps writing to Cloud.
save_as_start = html.index("async function fileSaveAsTournament(){")
save_as_end = html.index("async function fileOpenTournament(){", save_as_start)
html = html[:save_as_start] + '''function cpWebDownloadTournamentBackup(snapshot,filename){
  const blob=new Blob([JSON.stringify(cpSnapshotForExternalFile(snapshot),null,2)],{type:"application/json"});
  const url=URL.createObjectURL(blob);
  const link=document.createElement("a");
  try{
    link.href=url;
    link.download=filename;
    link.style.display="none";
    document.body.appendChild(link);
    link.click();
  }finally{
    // Safari can consume the object URL asynchronously after the click.
    setTimeout(()=>{link.remove();URL.revokeObjectURL(url);},60000);
  }
}

async function fileSaveAsTournament(){
  closeFileMenu();
  if(!data?.currentTournament){fileNewTournament();return;}
  if(blockTournamentChangeDuringChessResultsAction()) return;
  cpBeginTournamentScopedOperation("Save As");
  const saveContext=cpCaptureTournamentContext();
  try{
    // Capture active fields without waiting before using browser activation.
    saveAll();
    window.cpWebCaptureTournament();
    const snapshot=getPersistentSnapshot();
    snapshot.data.tournaments={ [saveContext.name]: snapshot.data.tournaments[saveContext.name] };
    const filename=cpSafeTournamentFileName(saveContext.name);
    if(typeof window.showSaveFilePicker!=="function"){
      cpWebDownloadTournamentBackup(snapshot,filename);
      setStatus("Download requested: "+filename+". Check your browser downloads.");
      return;
    }
    const handle=await cpNativeSaveAsPicker(saveContext.name);
    if(!handle)return;
    if(!cpIsTournamentContextCurrent(saveContext)) throw new Error("Tournament changed while Save As was open.");
    await cpWriteNativeTournamentFile(snapshot,handle);
    setStatus("Saved tournament copy: "+(handle.name||filename));
  }catch(error){
    if(error?.name!=="AbortError") await appAlert(error.message,"Save As","error");
  }finally{
    cpEndTournamentScopedOperation();
  }
}

''' + html[save_as_end:]
html = replace_once(
    html, "  const ok=await writePersistentState(!silent,true);",
    "  const ok=await writePersistentState(!silent,true,options);",
)
html = replace_once(
    html, "function writePersistentState(showStatus=false,force=false){",
    "function writePersistentState(showStatus=false,force=false,options){",
)
html = replace_once(
    html, "  const job=cpCapturePersistentSaveJob(showStatus,force);",
    "  const job=cpCapturePersistentSaveJob(showStatus,force,options);",
)
html = replace_once(
    html, "function cpCapturePersistentSaveJob(showStatus=false,force=false){",
    """function cpCapturePersistentSaveJob(showStatus=false,force=false,{skipCloudAutosave=false}={}){
  const cloud = window.ChessPublisherCloudSyncInternals;
  if(cloud) for(const tournament of Object.values(data?.tournaments||{})) cloud.ensureCloudMeta(tournament);""",
)
html = replace_once(
    html, "    sequence:++cpPersistenceSequence,\n    revision:cpStateRevision,\n    showStatus:!!showStatus,\n    force:!!force,\n    snapshot,\n    saveContext,\n    capturedAt:new Date().toISOString()",
    """    sequence:++cpPersistenceSequence,
    revision:cpStateRevision,
    showStatus:!!showStatus,
    force:!!force,
    snapshot,
    saveContext,
    skipCloudAutosave,
    capturedAt:new Date().toISOString()""",
)
html = replace_once(
    html,
    '    const globalSnapshotCurrent=cpIsTournamentContextCurrent(saveContext) && job.revision===cpStateRevision;',
    '    const globalSnapshotCurrent=()=>cpIsTournamentContextCurrent(saveContext) && job.revision===cpStateRevision;',
)
html = replace_once(
    html,
    '''    if(globalSnapshotCurrent){
      try{ await idbWriteSnapshot(snapshot); idbOk=true; }
      catch(err){ console.warn("IndexedDB recovery shadow update failed:",err); }

      localOk=writeLocalBackup(snapshot);
      if(!localOk){
        console.warn("Browser localStorage recovery shadow could not be updated (quota/storage error). Managed tournament file remains the durable checkpoint.");
      }
    }else{
      idbOk=true;
      localOk=true;
    }''',
    '''    if(globalSnapshotCurrent()){
      try{ await idbWriteSnapshot(snapshot); idbOk=true; }
      catch(err){ console.warn("IndexedDB recovery shadow update failed:",err); }

      // Another edit may have made a synchronous recovery copy while IndexedDB
      // was writing. Leave that copy in place and let its own checkpoint sync it.
      if(globalSnapshotCurrent()) localOk=writeLocalBackup(snapshot);
    }else if(!force){
      cpPersistenceCompletedSequence=Math.max(cpPersistenceCompletedSequence,job.sequence);
      return true;
    }else if(!managedFileOk){
      throw new Error("The tournament changed before this save could start. Save it again.");
    }''',
)
html = replace_once(
    html, '    if((!force || window.cpDesktopWebAllowed) && !idbOk && !localOk && !managedFileOk) throw new Error("All available save locations failed.");',
    """    if((!force || window.cpDesktopWebAllowed) && !idbOk && !localOk && !managedFileOk) throw new Error("All available save locations failed.");
    if(!job.skipCloudAutosave && globalSnapshotCurrent() && (idbOk || localOk || managedFileOk)) window.cpWebQueueAutosave?.(snapshot);""",
)
# Explicit browser file imports go through the private catalog. A linked file
# opens the committed revision and retains its local content for recovery.
html = replace_once(
    html, '    if(!loadAndNormalizeSnapshotObject(snapshot)){\n      throw new Error("The selected tournament file is malformed',
    '''    if(await window.cpWebOpenLinkedFile(snapshot))return true;
    if(!await appConfirm("Import this file into your private workspace?","Open Tournament","question"))return false;
    if(!loadAndNormalizeSnapshotObject(snapshot)){
      throw new Error("The selected tournament file is malformed''',
)
html = replace_once(
    html, "    // ChessPublisher's own backup remains available.\n    writeLocalBackup(getPersistentSnapshot());",
    "    writeLocalBackup(getPersistentSnapshot());\n    window.cpWebCreateTournament(resolvedName,tournament);",
)
html = replace_once(
    html, '  cpResetTournamentDocumentBinding("","close-tournament");',
    '  cpResetTournamentDocumentBinding("","close-tournament");\n  window.cpWebCloseTournament();',
)
# A full browser backup belongs in recovery storage. Opening a linked
# tournament file already resolves its committed Cloud revision.
backup_start = html.index("function importBackup(event){")
backup_end = html.index("/* =========================================================\n   NEXT ROUND PLAYER STATUS", backup_start)
html = html[:backup_start] + '''async function importBackup(event){
  const input=event.target;
  const file=input.files[0];
  if(!file)return;
  try{
    const snapshot=JSON.parse(await file.text());
    if(!snapshot?.data?.tournaments && !snapshot?.tournaments)throw new Error("Invalid backup.");
    window.cpWebKeepImportedRecovery(snapshot);
    setStatus("Backup retained in browser recovery. Download it from your account menu.");
  }catch(error){
    await appAlert(error.message,"Backup Recovery","error");
  }finally{
    input.value="";
  }
}

''' + html[backup_end:]
html = replace_once(
    html, '>Restore Backup</button>', '>Keep Backup for Recovery</button>',
)

# Recent Tournaments keeps its menu and dialog but lists account cloud IDs.
html = replace_once(
    html, '    const items=await listServerTournaments();\n    const list=document.getElementById("tournamentFileList");',
    '''    const catalog=await window.cpCloudRefreshList();
    const items=catalog.filter(tournament=>Number(tournament.revision)>0)
      .map(tournament=>({id:tournament.id,name:tournament.name,modified:tournament.updatedAt}));
    const list=document.getElementById("tournamentFileList");''',
)
recent_open_start = html.index("async function confirmTournamentFileOpen(){")
recent_open_end = html.index("async function fileCloseTournament", recent_open_start)
html = html[:recent_open_start] + '''async function confirmTournamentFileOpen(){
  if(!tournamentFileSelectionId || blockTournamentChangeDuringChessResultsAction()) return;
  const id=tournamentFileSelectionId;
  closeTournamentFileModal();
  try{await window.cpCloudOpenTournament(id);}
  catch(error){await appAlert(error.message,"Open Tournament","warning");}
}

''' + html[recent_open_end:]
# Companion scores are received from the authoritative revision automatically.
html, removed = re.subn(r'(?m)^ +<button id="pairingsDownloadWebResultsBtn"[^\n]*\n', '', html)
if removed != 1:
    raise SystemExit("Expected one legacy Web results button.")
a = html.index("async function downloadWebEnteredResults(){")
b = html.index("function setLiveResultByHotkey", a)
html = html[:a] + html[b:]
html = replace_once(
    html, '    try{window.cpWebStorage.setItem(STORAGE_KEY,JSON.stringify(data));}catch(err){console.warn("Core local save after rename failed:",err);}',
    """    try{window.cpWebStorage.setItem(STORAGE_KEY,JSON.stringify(data));}catch(err){console.warn("Core local save after rename failed:",err);}
    if(window.cpDesktopWebAllowed){ cpStateRevision++; await writePersistentState(false,true); }""",
)
html = replace_once(
    html,
    '      if(state)state.textContent="Organizer Token is not connected on this installation.";\n      if(body)body.innerHTML=\'<tr><td colspan="4" class="muted">Connect the Organizer Token once to access your online tournaments.</td></tr>\';',
    '      if(state)state.textContent="Sign in with Google to access your online tournaments.";\n      if(body)body.innerHTML=\'<tr><td colspan="4" class="muted">Sign in with Google to access your online tournaments.</td></tr>\';',
)
html = replace_once(
    html,
    '"No online tournaments are stored for this Organizer Token."',
    '"No online tournaments are saved for this Google account."',
)
html = replace_once(
    html, '  if(window.__cpOnlineCloudBusy){\n    const state=document.getElementById("cpNewOnlineState");if(state)state.textContent="Another Online & Cloud operation is still running.";\n    return false;\n  }',
    """  await window.cpWebWaitAutosaveIdle?.();
  if(window.__cpOnlineCloudBusy){
    const state=document.getElementById("cpNewOnlineState");if(state)state.textContent="Another Cloud sync operation is still running.";
    return false;
  }""",
)
html = replace_once(
    html,
    """function openOnlineCloudFromNewDialog(){
  const modal=document.getElementById("createScreen");if(modal){modal.style.display="none";modal.setAttribute("aria-hidden","true");}
  const tab=document.getElementById("tabHub");if(tab&&typeof showTab==="function")showTab("hub",tab);
  setTimeout(()=>document.getElementById("hubOrganizerToken")?.focus(),120);
}""",
    """function openOnlineCloudFromNewDialog(){
  const modal=document.getElementById("createScreen");if(modal){modal.style.display="none";modal.setAttribute("aria-hidden","true");}
  location.assign("./");
}""",
)
html = replace_once(
    html, '    const opened=await window.cpCloudOpenTournament(id);',
    '    const opened=await window.cpCloudOpenTournament(id);',
)
a = html.index("    // beta.33: creating a desktop tournament")
b = html.index("  }finally{cpEndTournamentScopedOperation();}", a)
html = html[:a] + "    if(savedNewTournament)window.cpWebCreateTournament(name,tournament);\n" + html[b:]
selection_start = html.index("  if(!data.tournaments[name]) return;", html.index("async function changeTournament"))
selection_end = html.index("function newTournamentPrompt", selection_start)
selection_body = html[selection_start:selection_end]
selection_tail = selection_body.index("  // UI-only tournament switch refresh")
html = html[:selection_start] + '''  const id=data.tournaments[name]?.cloud?.cloudTournamentId;
  if(!id)return;
  try{await window.cpCloudOpenTournament(id);}
  catch(error){setStatus(error.message);refreshEverything();return;}

''' + selection_body[selection_tail:] + html[selection_end:]
html = replace_once(
    html, 'chessResultsLog("No TNR was consumed by this failed attempt.","warn");',
    'chessResultsLog("No TNR was saved locally. Retry reuses the same tournament identity.","warn");',
)
html = replace_once(
    html,
    r'''  if(!existing.length && !linkedCrKey){
    appAlert(getLanguage()==="bg"
      ? "Турнирът няма генерирани кръгове или Chess-Results TNR за reset."
      : "The tournament has no generated rounds or Chess-Results TNR to reset.");''',
    r'''  if(!existing.length){
    appAlert(getLanguage()==="bg"
      ? "Турнирът няма генерирани кръгове за reset."
      : "The tournament has no generated rounds to reset.");''',
)
html = replace_once(
    html,
    r'''        ? `\n\nChess-Results: локалната връзка към TNR ${linkedCrKey} също ще бъде reset-ната. Следващият Publish ще заяви НОВ TNR. Старият турнир в Chess-Results НЯМА да бъде изтрит автоматично.`
        : `\n\nChess-Results: the local link to TNR ${linkedCrKey} will also be reset. The next Publish will request a NEW TNR. The old tournament on Chess-Results will NOT be deleted automatically.`)''',
    r'''        ? `\n\nChess-Results: следващият Publish ще обнови същия турнир с TNR ${linkedCrKey}.`
        : `\n\nChess-Results: the next Publish will update the same tournament at TNR ${linkedCrKey}.`)''',
)
html = replace_once(html, '  let resetCrTnr="";\n', '')
html = replace_once(html, '    resetCrTnr=resetChessResultsPublicationAfterTournamentReset(t);\n', '')
html = replace_once(
    html, '''    const resetCrState=chessResultsState(t);
    if(String(resetCrState.key||"").trim() || String(resetCrState.mode||"").trim() || String(t.settings.tnr||"").trim()){
      throw new Error("Reset Tournament could not clear the local Chess-Results identity.");
    }
''',
    '',
)
html = replace_once(
    html, '${resetCrTnr?` Chess-Results TNR ${resetCrTnr} е откачен; следващият Publish ще заяви нов TNR.`:""}',
    '${linkedCrKey?` Chess-Results TNR ${linkedCrKey} е запазен.`:""}',
)
html = replace_once(
    html, '${resetCrTnr?` Chess-Results TNR ${resetCrTnr} was detached; the next Publish will request a new TNR.`:""}',
    '${linkedCrKey?` Chess-Results TNR ${linkedCrKey} was retained.`:""}',
)
reset_tnr = re.search(r'(?m)^function resetChessResultsPublicationAfterTournamentReset\([^\n]*\n[\s\S]*?^}\n\n', html)
if not reset_tnr:
    raise SystemExit("Unable to locate the Desktop round-reset TNR helper.")
html = replace_once(html, reset_tnr.group(), '')
html = replace_once(
    html, 'async function createChessResultsTournament(){',
    '''function cpWebResolveChessResultsTnr(t,cr){
  const keys=[cr.key,t.settings.tnr,val("tnr")].map(value=>String(value||"").trim()).filter(Boolean);
  const key=keys[0]||"";
  if(keys.some(value=>!/^\\d+$/.test(value)||value!==key)){
    throw new Error("The saved Chess-Results TNR and Tournament Setup TNR disagree or are invalid. Verify the existing TNR before publishing.");
  }
  if(!key){
    const lastLinkChange=[...(cr.activityLog||[])].reverse().find(entry=>
      /^(?:Reset Tournament detached local Chess-Results TNR |Chess-Results TNR \\d+ permanently deleted|TNR \\d+ safely unlinked)/.test(entry.message));
    if(cr.lastUpload||Number(cr.publishCount)>0||cr.createdAt||lastLinkChange?.message.startsWith("Reset Tournament detached")){
      throw new Error("This tournament already had a Chess-Results link. Enter the existing TNR in Tournament Setup before publishing.");
    }
    return false;
  }
  const restored=cr.key!==key||cr.freshTnrRequired;
  cr.key=key;
  cr.freshTnrRequired=false;
  t.settings.tnr=key;
  setVal("tnr",key);
  setVal("pairingsTnr",key);
  return restored;
}

async function createChessResultsTournament(){''',
)
html = replace_once(
    html, '  try{\n    saveAll();\n    if(cr.key) throw new Error(`This tournament already has Chess-Results key',
    '  try{\n    cpWebResolveChessResultsTnr(t,cr);\n    saveAll();\n    if(cr.key) throw new Error(`This tournament already has Chess-Results key',
)
html = replace_once(
    html,
    'function prepareNewPlayerForTournament(player){\n  const t=getCurrentTournament();',
    '''function prepareNewPlayerForTournament(player){
  if(player && typeof player==="object"){
    player.fideId=validRegistrationFideId(player.fideId)||"-";
    player.gender=normalizePlayerGender(player.gender);
    player.registrationDeleted=!!player.registrationDeleted;
    player.tournamentStatus=String(player.tournamentStatus||"").toLowerCase()==="expelled"?"expelled":"active";
    player.excludeFromStandings=player.tournamentStatus==="expelled"&&!!player.excludeFromStandings;
  }
  const t=getCurrentTournament();''',
)
html = replace_once(
    html,
    '  chessResultsPublishBusy=true;\n  refreshChessResultsXmlUi();\n\n  try{',
    '  chessResultsPublishBusy=true;\n  refreshChessResultsXmlUi();\n\n  let cpWebCrIdentityUpdated=false;\n  let published=false;\n  let publicationMessage;\n  try{',
)
html = replace_once(
    html,
    '''    // v1.03.22 reset barrier: a full Reset Tournament is an explicit request
    // for a NEW Chess-Results identity. Clear every stale local TNR field before
    // saveAll()/identity checks so an old Test/Real binding cannot be resurrected.
    if(cr.freshTnrRequired){''',
    '''    cpWebCrIdentityUpdated=cpWebResolveChessResultsTnr(t,cr);
    if(cr.freshTnrRequired){''',
)
html = replace_once(
    html,
    '      cr.key=newKey;\n      cr.mode=identity.mode;',
    '      cpWebCrIdentityUpdated=true;\n      cr.key=newKey;\n      cr.mode=identity.mode;',
)
html = replace_once(
    html,
    '''    cr.lastError="Chess-Results publish: "+message;
    cr.uploadStatus=hasSavedKey ? "Publish failed — TNR retained" : "Publish failed";
    saveData();
    await writePersistentState(false,true);''',
    '''    cr.lastError="Chess-Results publish: "+message;
    cr.uploadStatus=hasSavedKey ? "Publish failed — TNR retained" : "Publish failed";
    saveData();
    await writePersistentState(false,true,{skipCloudAutosave:!cpWebCrIdentityUpdated});''',
)
html = replace_once(
    html,
    '''      const persistenceReady=await writePersistentState(false,true);
      if(!persistenceReady){
        throw new Error("Tournament storage is not available. TNR creation was cancelled so no Chess-Results number is consumed.");
      }''',
    '      await window.cpWebConfirmPublication(t);',
)
html = replace_once(
    html,
    '    await chessResultsLocalJson("/chessresults/publish",{key:cr.key,xml:built.xml});',
    '''    await window.cpWebConfirmPublication(t);
    await chessResultsLocalJson("/chessresults/publish",{key:cr.key,xml:built.xml});
    published=true;''',
)
html = replace_once(
    html,
    '    cr.publishCount=Math.max(0,Number(cr.publishCount)||0)+1;\n    saveData();\n    await writePersistentState(false,true);',
    '    cr.publishCount=Math.max(0,Number(cr.publishCount)||0)+1;',
)
html = replace_once(
    html,
    '''    setChessResultsUiMessage(`Published successfully. TNR ${cr.key} • ${built.players} players • ${built.pairings} pairing records • ${built.rankingRecords||0} ranking-history records.`,"ok");
    setStatus(`Chess-Results published: TNR ${cr.key}.`);''',
    '''    const cloudRevision=await window.cpWebConfirmPublication(t);
    publicationMessage=[`Published and saved to private Cloud. TNR ${cr.key} • ${built.players} players • Cloud revision r${cloudRevision}.`,"ok"];
    setStatus(`Chess-Results published: TNR ${cr.key} · Cloud r${cloudRevision}.`);''',
)
html = replace_once(
    html,
    r'''    const message=err?.message||String(err);
    const hasSavedKey=/^\d+$/.test(String(cr.key||""));''',
    r'''    const message=err?.message||String(err);
    if(published){
      const notice="Chess-Results accepted the upload. The publication details are waiting for an automatic private save. "+message;
      publicationMessage=[notice,"warn"];
      setStatus(notice);
      return;
    }
    const hasSavedKey=/^\d+$/.test(String(cr.key||""));''',
)
html = replace_once(
    html, '    chessResultsPublishBusy=false;\n    endChessResultsAction();\n    refreshChessResultsXmlUi();',
    '    chessResultsPublishBusy=false;\n    endChessResultsAction();\n    refreshChessResultsXmlUi();\n    if(publicationMessage)setChessResultsUiMessage(...publicationMessage);',
)
# Serialize the publication with browser uploads and incoming revisions.
publish_body = re.search(r'(  let publicationMessage;\n  try\{\n)(.*?)(  \}catch\(err\)\{\n    const message=.*?\n    if\(published\)\{)', html, re.DOTALL)
if not publish_body:
    raise SystemExit("Unable to locate the Web Chess-Results publication body.")
publish_indented = re.sub(r"(?m)^(?=\S| +\S)", "  ", publish_body[2])
html = replace_once(
    html, publish_body[0],
    publish_body[1] + "    await window.cpWebRunCloudExclusive(async()=>{\n" +
    publish_indented + "    });\n" + publish_body[3],
)
html = replace_once(
    html, "<head>", '<head>\n'
    f'<script src="./host.js{asset_version("host.js")}"></script>\n'
    f'<script src="./fide-cache.js{asset_version("fide-cache.js")}"></script>',
)
html = replace_once(
    html,
    """  const sources=[
    {name:"FIDE official",url:FIDE_OFFICIAL_URLS[type]},
    {name:"GitHub mirror",url:FIDE_MIRROR_URLS[type]}
  ];""",
    """  const fideRelayBase=String(window.CP_API_BASE||"https://api.chess-publisher.org").replace(/\\/+$/,"");
  const fideRelayFiles={std:"standard_rating_list.zip",rapid:"rapid_rating_list.zip",blitz:"blitz_rating_list.zip"};
  const sources=[
    {name:"FIDE official (Hub relay)",url:`${fideRelayBase}/api/v1/fide/${fideRelayFiles[type]}`},
    {name:"FIDE official",url:FIDE_OFFICIAL_URLS[type]},
    {name:"GitHub mirror",url:FIDE_MIRROR_URLS[type]}
  ];""",
)

# Store bounded records inside one IndexedDB transaction so Chromium can
# persist a complete FIDE download without losing the active-generation swap.
html = replace_once(
    html,
    "async function cacheGet(key){const db=await openFideCacheDb();return await new Promise((resolve,reject)=>"
    "{const tx=db.transaction(FIDE_CACHE_STORE,'readonly');const req=tx.objectStore(FIDE_CACHE_STORE).get(key);"
    "req.onsuccess=()=>resolve(req.result||null);req.onerror=()=>reject(req.error||new Error('Rating-list cache read failed.'));});}",
    "async function cacheGet(key){return window.cpWebFideCache.read(await openFideCacheDb(), FIDE_CACHE_STORE, key);}",
)
html = replace_once(
    html,
    """  await new Promise((resolve,reject)=>{
    const tx=db.transaction(FIDE_CACHE_STORE,'readwrite');
    const store=tx.objectStore(FIDE_CACHE_STORE);
    store.put(snapshot,generationKey);
    store.put(pointer,ACTIVE_KEY);
    tx.oncomplete=()=>resolve(true);
    tx.onerror=()=>reject(tx.error||new Error('Atomic rating-list generation swap failed.'));
    tx.onabort=()=>reject(tx.error||new Error('Atomic rating-list generation swap aborted.'));
  });""",
    "  await window.cpWebFideCache.write(db, FIDE_CACHE_STORE, generationKey, snapshot, {key:ACTIVE_KEY, pointer});",
)
html = replace_once(
    html,
    "  await new Promise((resolve,reject)=>{const tx=db.transaction(FIDE_CACHE_STORE,'readwrite');"
    "tx.objectStore(FIDE_CACHE_STORE).put(current,pointer.generationKey);tx.oncomplete=()=>resolve(true);"
    "tx.onerror=()=>reject(tx.error||new Error('Rating-list generation save failed.'));});",
    "  await window.cpWebFideCache.write(db, FIDE_CACHE_STORE, pointer.generationKey, current);",
)
html = replace_once(
    html,
    "function syncWorker(){clearDirectorySearchCache();return false;}",
    """function syncWorker(){
  clearDirectorySearchCache();
  window.cpBeta98R7?.invalidateRatingSearch();
  return false;
}""",
)
html = replace_once(
    html,
    "return rememberDirectorySearch(key,rows.slice(0,limit));",
    """const results=rows.slice(0,limit);
    if(results.length&&directorySearchInFlight.get(key)===task)rememberDirectorySearch(key,results);
    return results;""",
)
html = replace_once(
    html,
    "finally{directorySearchInFlight.delete(key);}",
    "finally{if(directorySearchInFlight.get(key)===task)directorySearchInFlight.delete(key);}",
)
# The installed app has a LocalEngine directory. For offline/unrated players or IDs missing
# from the browser's monthly list, the web workspace resolves via Hub FIDE search with Lichess fallback.
html = replace_once(
    html,
    "function searchCacheKey(query,limit){return `${String(fideCacheMeta?.generationId||'')}|${normalizeName(query)}|${Math.max(1,Math.min(60,Number(limit)||60))}`;}\n",
    "function searchCacheKey(query,limit){const dir=window.cpBeta98R7?.readConfig()?.directory!==false?'D1':'D0';return `${String(fideCacheMeta?.generationId||'')}|${dir}|${normalizeName(query)}|${Math.max(1,Math.min(60,Number(limit)||60))}`;}\n",
)
html = replace_once(
    html,
    "    const monthly=fideMainDb.get(id);if(monthly)return [cloneRow(monthly)];\n",
    """    const monthly=fideMainDb.get(id);if(monthly)return [cloneRow(monthly)];
    if(window.cpDesktopWebAllowed&&window.cpBeta98R7?.readConfig()?.directory!==false){
      const direct=await fetchWebOnlineFideDirectory(id,limit);
      return direct.rows;
    }
""",
)
html = replace_once(
    html,
    "async function searchDirectory(query,limit=60,{requestId=0,refresh=false}={}){\n",
    """async function fetchWebOnlineFideDirectory(raw,limit){
  if(!window.cpDesktopWebAllowed||window.cpBeta98R7?.readConfig()?.directory===false)return {ok:true,rows:[]};
  const apiBase=String(window.CP_API_BASE||'https://api.chess-publisher.org').replace(/\\/+$/,'');
  const maxRows=Math.max(1,Math.min(60,Number(limit)||60));
  const id=exactFideId(raw);
  try{
    const res=await fetch(`${apiBase}/api/v1/fide/search?q=${encodeURIComponent(raw)}&limit=${maxRows}`,{
      headers:{Accept:'application/json'},signal:AbortSignal.timeout?.(7000)
    });
    if(res.ok){
      const payload=await res.json().catch(()=>null);
      if(Array.isArray(payload?.players)){
        return {
          ok:true,
          rows:payload.players.map(p=>mergeDirectoryWithMonthly({
            fideId:String(p.fideId??p.id??''),name:String(p.name||'').trim(),fed:p.federation||p.fed,
            gender:normalizePlayerGender(p.gender),birth:String(p.birth??p.year??''),title:p.title,
            std:Number(p.ratingStandard??p.standard??p.std)||0,
            rapid:Number(p.ratingRapid??p.rapid)||0,
            blitz:Number(p.ratingBlitz??p.blitz)||0
          }))
        };
      }
      if(!id)return {ok:false,rows:[]};
    }
  }catch(_){ }
  try{
    if(id){
      const response=await fetch(`https://lichess.org/api/fide/player/${encodeURIComponent(id)}`,{
        headers:{Accept:'application/json'},signal:AbortSignal.timeout?.(6000),referrerPolicy:'no-referrer'
      });
      if(!response.ok)return {ok:response.status===404,rows:[]};
      const player=await response.json();
      if(String(player?.id)!==id||typeof player.name!=='string'||!player.name.trim())return {ok:true,rows:[]};
      return {
        ok:true,
        rows:[mergeDirectoryWithMonthly({
          fideId:id,name:player.name.trim(),fed:player.federation,gender:normalizePlayerGender(player.gender),
          birth:String(player.year??''),title:player.title,std:Number(player.standard)||0,
          rapid:Number(player.rapid)||0,blitz:Number(player.blitz)||0
        })]
      };
    }
    const response=await fetch(`https://lichess.org/api/fide/player?q=${encodeURIComponent(raw)}`,{
      headers:{Accept:'application/json'},signal:AbortSignal.timeout?.(6000),referrerPolicy:'no-referrer'
    });
    if(!response.ok)return {ok:response.status===404,rows:[]};
    const list=await response.json();
    const arr=(Array.isArray(list)?list:[list]).filter(p=>p&&typeof p.name==='string'&&p.name.trim());
    return {
      ok:true,
      rows:arr.map(player=>mergeDirectoryWithMonthly({
        fideId:String(player.id||''),name:player.name.trim(),fed:player.federation,gender:normalizePlayerGender(player.gender),
        birth:String(player.year??''),title:player.title,std:Number(player.standard)||0,
        rapid:Number(player.rapid)||0,blitz:Number(player.blitz)||0
      }))
    };
  }catch(_){return {ok:false,rows:[]};}
}
async function searchDirectory(query,limit=60,{requestId=0,refresh=false}={}){\n""",
)
html = replace_once(
    html,
    "    if(!rows.length)rows=await searchLocalAsync(raw,limit,requestId);\n    if(requestId&&requestId!==latestSearchRequest)return [];\n    const results=rows.slice(0,limit);\n    if(results.length&&directorySearchInFlight.get(key)===task)rememberDirectorySearch(key,results);\n    return results;",
    """    let cacheable=true;
    if(!rows.length){
      const [localRows,online]=await Promise.all([
        searchLocalAsync(raw,Math.max(240,limit*4),requestId),
        fetchWebOnlineFideDirectory(raw,limit)
      ]);
      cacheable=online.ok;
      const mergedMap=new Map();
      for(const r of localRows){if(r?.fideId)mergedMap.set(String(r.fideId),r);}
      for(const r of online.rows){if(r?.fideId&&!mergedMap.has(String(r.fideId)))mergedMap.set(String(r.fideId),r);}
      rows=Array.from(mergedMap.values());
    }
    if(requestId&&requestId!==latestSearchRequest)return [];
    const results=rows.slice(0,limit);
    if(cacheable&&results.length&&directorySearchInFlight.get(key)===task)rememberDirectorySearch(key,results);
    return results;""",
)
html = replace_once(
    html,
    "function norm(v){let s=txt(v).toLowerCase();try{s=s.normalize('NFKD').replace(/[\\u0300-\\u036f]/g,'');}catch(_){ }try{s=s.replace(/[^\\p{L}\\p{N}]+/gu,' ');}catch(_){s=s.replace(/[^a-z0-9]+/g,' ');}return s.replace(/\\s+/g,' ').trim();}",
    """const CP_CYR_MAP={'а':'a','б':'b','в':'v','г':'g','д':'d','е':'e','ё':'yo','ж':'zh','з':'z','и':'i','й':'y','к':'k','л':'l','м':'m','н':'n','о':'o','п':'p','р':'r','с':'s','т':'t','у':'u','ф':'f','х':'h','ц':'ts','ч':'ch','ш':'sh','щ':'sht','ъ':'a','ы':'y','ь':'','э':'e','ю':'yu','я':'ya','і':'i','ї':'yi','є':'ye','ґ':'g'};
function cpFoldCyr(v){let o='';for(const c of String(v||'')){o+=CP_CYR_MAP[c]??c;}return o;}
function norm(v){let s=cpFoldCyr(txt(v).toLowerCase());try{s=s.normalize('NFKD').replace(/[\\u0300-\\u036f]/g,'');}catch(_){ }try{s=s.replace(/[^\\p{L}\\p{N}]+/gu,' ');}catch(_){s=s.replace(/[^a-z0-9]+/g,' ');}return s.replace(/\\s+/g,' ').trim();}""",
)
# The unified search already merges imported lists. The older integration
# retries installation at startup and its second renderer can erase an exact hit.
html = replace_once(
    html,
    "if(typeof window.queueFideSearch==='function'&&!window.queueFideSearch.__cpQ117R2Wrapped){",
    "if(typeof window.queueFideSearch==='function'&&!window.queueFideSearch.__cpQ117R2Wrapped"
    "&&window.queueFideSearch!==window.cpBeta98R7?.queueUnifiedSearch){",
)
html = replace_once(
    html,
    "function configFingerprint(c=readConfig())",
    """let ratingSearchRevision=0;
function invalidateRatingSearch(){
  ratingSearchRevision++;
  unifiedCache.clear();
  if(txt(document.getElementById('fideSearch')?.value))queueUnifiedSearch();
}
function configFingerprint(c=readConfig())""",
)
html = replace_once(
    html,
    "const cat=await externalCatalogue(),extIds=activeExternalIds(c,cat),key=`${configFingerprint(c)}|${nameQ}|${limit}`;",
    """const cat=await externalCatalogue(),extIds=activeExternalIds(c,cat),revision=ratingSearchRevision;
  const key=`${configFingerprint(c)}|${revision}|${nameQ}|${limit}`;""",
)
html = replace_once(
    html,
    "return cachePut(key,merged.slice(0,Math.max(1,Math.min(60,limit))));",
    """const results=merged.slice(0,Math.max(1,Math.min(60,limit)));
  return (!officialWanted||official.length)&&revision===ratingSearchRevision?cachePut(key,results):results;""",
)
html = replace_once(
    html,
    "unifiedSearch,queueUnifiedSearch,openManager",
    "unifiedSearch,queueUnifiedSearch,invalidateRatingSearch,openManager",
)
adapters = [
    "hub/client/hub-snapshot.js",
    "hub/client/hub-api-client.js",
    "webview/HubAdapter.js",
    "cloud/client/cloud-workspace-api.js",
    "webview/CloudWorkspaceAdapter.js",
]
for relative in adapters:
    js = (desktop / relative).read_text(encoding="utf-8-sig")
    js = re.sub(r"\b(?:window\.)?localStorage\.", "window.cpWebStorage.", js)
    js = js.replace('if(u.protocol==="http:"', 'if(!window.cpDesktopWebAllowed&&u.protocol==="http:"')
    if relative == "webview/HubAdapter.js":
        js = replace_once(js, "window.chrome.webview.postMessage(payload);", "window.__cpBrowserHostBridge.postMessage(payload);")
        js = replace_once(js, 'window.chrome.webview.addEventListener("message",event=>{', 'window.__cpBrowserHostBridge.addEventListener("message",event=>{')
        js = replace_once(
            js, '    function log(message,kind="info"){\n      const box=document.getElementById("hubLog");\n      const line=`[${new Date().toLocaleTimeString("en-GB",{hour12:false})}] ${message}`;\n      if(box){box.value+=(box.value?"\\n":"")+line;box.scrollTop=box.scrollHeight;}\n      try{ if(typeof setStatus==="function") setStatus(message); }catch(_){}\n      if(kind==="error") console.error("Chess-Publisher Hub:",message);\n    }',
            '    function log(message,kind="info"){\n      try{ if(typeof setStatus==="function") setStatus(message); }catch(_){}\n      if(kind==="error") console.error("Chess-Publisher Hub:",message);\n    }',
        )
        js = replace_once(
            js, '    async function getOrganizerToken(){',
            '    window.cpWebOnAuthCleared?.(()=>{organizerTokenCache="";organizerInfo=null;});\n    async function getOrganizerToken(){',
        )
        js = replace_once(
            js, '    function setBusy(value,label=""){\n      busy=!!value;\n      document.querySelectorAll(\'#hub button[id^="hub"],#hub input[id^="hub"]\').forEach(el=>{\n        if(el.id==="hubOrganizerToken"&&busy)el.disabled=true;\n        else if(el.tagName==="BUTTON")el.disabled=busy;\n        else if(el.id==="hubOrganizerToken")el.disabled=false;\n      });\n      const busyLabel=document.getElementById("hubBusyLabel");\n      if(busyLabel)busyLabel.textContent=busy?(label||"Working…"):"";\n    }',
            '    function setBusy(value,label=""){\n      busy=!!value;\n      try{document.dispatchEvent(new CustomEvent("cp:hub-ui-updated",{detail:{busy,label}}));}catch(_){}\n    }',
        )
        js = replace_once(
            js, '    async function verifyOrganizer(){\n      return runBusy("Verifying organizer…",async()=>{\n        const field=document.getElementById("hubOrganizerToken");\n        let token=text(field?.value);\n        if(!token)token=await getOrganizerToken();\n        if(!token)throw new Error("Paste an Organizer Token first.");\n        const result=await api.organizerMe(token);\n        await window.cpNativeHubSecretSet(organizerSecretKey(),token);\n        organizerTokenCache=token;\n        organizerInfo=result.organizer||null;\n        if(field){field.value="";field.placeholder="Saved for this installation";}\n        log(`Organizer verified: ${organizerInfo?.displayName||organizerInfo?.id||"connected"}.`);\n        return result;\n      });\n    }\n\n    async function forgetOrganizer(){\n      if(busy)return;\n      await window.cpNativeHubSecretRemove(organizerSecretKey());\n      organizerTokenCache="";organizerInfo=null;\n      const field=document.getElementById("hubOrganizerToken");if(field){field.value="";field.placeholder="Paste Organizer Token";}\n      log("Organizer credential removed from this installation.");refreshUi();\n    }',
            '    async function verifyOrganizer(){\n      return runBusy("Verifying organizer…",async()=>{\n        const token=await getOrganizerToken();\n        if(!token)throw new Error("Sign in with Google first.");\n        const result=await api.organizerMe(token);\n        organizerTokenCache=token;\n        organizerInfo=result.organizer||null;\n        return result;\n      });\n    }\n\n    async function forgetOrganizer(){\n      organizerTokenCache="";organizerInfo=null;refreshUi();\n    }',
        )
        js = replace_once(
            js, '    async function runBusy(label,action){\n      if(busy||window.__cpOnlineCloudBusy)return;',
            '    async function runBusy(label,action){\n      await window.cpWebWaitAutosaveIdle?.();\n      if(busy||window.__cpOnlineCloudBusy)return;',
        )
        js = replace_once(
            js,
            '      if(el("hubOpenBtn"))el("hubOpenBtn").disabled=busyState||!publicUrl(meta)||del;\n      if(el("hubDeleteBtn"))el("hubDeleteBtn").disabled=busyState||!linked||del;\n      if(el("hubRestoreBtn"))el("hubRestoreBtn").disabled=busyState||!linked||!del;\n    }',
            '      if(el("hubOpenBtn"))el("hubOpenBtn").disabled=busyState||!publicUrl(meta)||del;\n      if(el("hubDeleteBtn"))el("hubDeleteBtn").disabled=busyState||!linked||del;\n      if(el("hubRestoreBtn"))el("hubRestoreBtn").disabled=busyState||!linked||!del;\n      try{document.dispatchEvent(new CustomEvent("cp:hub-ui-updated"));}catch(_){}\n    }',
        )
        js = js.replace('if(!token)throw new Error("Verify and save an Organizer Token first.");', 'if(!token)throw new Error("Sign in with Google first.");')
        js = js.replace('if(!organizerToken)throw new Error("Organizer credential is missing.");', 'if(!organizerToken)throw new Error("Sign in with Google first.");')
        js = js.replace('Tournament management credential is missing from this Windows profile.', 'Tournament management credential is missing for this browser session.')
        js = js.replace('Create/link the tournament in Online Hub first', 'Publish this tournament to Public Hub first')
        hub_inject_start = "    function injectUi(){"
        hub_inject_end = "    injectUi();\n  }catch(error){"
        if js.count(hub_inject_start) != 1 or js.count(hub_inject_end) != 1:
            raise SystemExit("Unable to locate HubAdapter.js injectUi() block.")
        h_start = js.index(hub_inject_start)
        h_end = js.index(hub_inject_end, h_start)
        js = js[:h_start] + """    function injectUi(){
      injectPairingsPublishButton();
      const setupUploadButton=document.getElementById("setupRegulationsUploadBtn");
      if(setupUploadButton&&!setupUploadButton.__cpHubBound){
        setupUploadButton.__cpHubBound=true;
        setupUploadButton.addEventListener("click",()=>chooseRegulationsFile("setup"));
      }
      const regulationsFileInput=document.getElementById("hubRegulationsFileInput");
      if(regulationsFileInput&&!regulationsFileInput.__cpHubBound){
        regulationsFileInput.__cpHubBound=true;
        regulationsFileInput.addEventListener("change",()=>{
          const file=regulationsFileInput.files?.[0];
          const source=regulationsFileInput.dataset.uploadSource||"hub";
          if(file)uploadRegulationsFile(file,source).catch(()=>{});
        });
      }
      for(const selectorId of ["mainTournamentSelect","registrationTournamentSelect","pairingsTournamentSelect","chessResultsTournamentSelect","standingsTournamentSelect","scheduleTournamentSelect","exportTournamentSelect"]){
        document.getElementById(selectorId)?.addEventListener("change",()=>setTimeout(refreshUi,0));
      }
      refreshUi();
      window.cpHubRefreshUi=refreshUi;
      window.cpHubPublishOnline=publishOnlineSmart;
      window.cpHubPublishCurrentTournament=publishCurrentTournament;
      window.cpHubOpenPublicPage=openPublicTournament;
      window.cpHubDeleteOnline=deleteOnlineTournament;
      window.cpHubRestoreOnline=restoreOnlineTournament;
      window.cpHubChooseRegulationsFile=chooseRegulationsFile;
      window.cpHubListOrganizerTournaments=async()=>{
        const token=await getOrganizerToken();
        if(!token)throw new Error("Sign in with Google first.");
        return api.listOrganizerTournaments(token);
      };
      window.cpHubGetState=()=>{
        const t=currentTournament();
        const meta=t?.hub||{};
        const regulationsFile=meta?.regulationsFile;
        const regulationsFileLabel=regulationsFile?.name?`${regulationsFile.name} (${formatBytes(regulationsFile.size)})`:"No regulations file uploaded.";
        return {
          hasTournament:!!t,
          tournamentName:currentTournamentName(t)||"",
          linked:!!text(meta.hubTournamentId),
          deleted:!!meta.deleted,
          publicSlug:text(meta.publicSlug),
          publicUrl:publicUrl(meta),
          revision:Math.max(0,Number(meta.revision)||0),
          hubTournamentId:text(meta.hubTournamentId),
          localKey:text(meta.localKey),
          regulationsFileLabel,
          busy:busy||!!window.__cpOnlineCloudBusy
        };
      };
      log("Public Hub publishing ready.");
    }

""" + js[h_end:]
    if relative == "webview/HubAdapter.js":
        js = replace_once(
            js, "\n        const snapshot=buildSnapshot(captured);\n        const response=await api.createOrganizerTournament",
            "\n        await window.cpWebConfirmPublication(captured);\n        const snapshot=buildSnapshot(captured);\n        const response=await api.createOrganizerTournament",
        )
        js = replace_once(
            js, "\n      const snapshot=buildSnapshot(captured);",
            "\n      await window.cpWebConfirmPublication(captured);\n      const snapshot=buildSnapshot(captured);",
        )
        js = replace_once(
            js, '        meta.deleted=false;\n        try{saveData();}catch(_){}\n        log(result?.unchanged?',
            '        meta.deleted=false;\n        try{saveData();}catch(_){}\n        await window.cpWebConfirmPublication(captured);\n        log(result?.unchanged?',
        )
    if relative == "webview/CloudWorkspaceAdapter.js":
        # Reuse the pinned portable snapshot codec. The Desktop UI, backup
        # monitor and reconciliation entry points are absent from this build.
        a = js.index("    // Export the non-UI entry points")
        b = js.index("  }catch(error){console.error", a)
        js = js[:a] + js[b:]
    target = output / relative
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(js, encoding="utf-8")

html = replace_once(
    html, "function updateManagerButtons(){\n  const c=lateContext();\n  document.querySelectorAll('#cpR10RatingListManager button[data-r10-add]').forEach(btn=>{\n    btn.textContent=c.active?'Add Late Entry':'Add Player';",
    """function updateManagerButtons(){
  const buttons=document.querySelectorAll('#cpR10RatingListManager button[data-r10-add]');
  if(!buttons.length)return;
  const c=lateContext();
  const label=c.active?'Add Late Entry':'Add Player';
  buttons.forEach(btn=>{
    if(btn.textContent!==label)btn.textContent=label;""",
)

# The log stays in the result palette when Web moves the pairing actions to the toolbar.
html = replace_once(
    html, '            <div class="result-palette-title">',
    '''            <section class="cp-ws-card cp-ws-round-log result-palette-wide">
              <div class="cp-ws-card-header">
                <h2 id="cpWebRoundLogTitle" class="cp-ws-card-title">Round Control Log</h2>
              </div>
              <div id="roundControlLog" class="crlog-output" aria-live="polite" role="region" aria-labelledby="cpWebRoundLogTitle" tabindex="0"></div>
            </section>
            <div class="result-palette-title">''',
)
html = replace_once(
    html, '<div class="cp-log-title">ROUND CONTROL LOG</div><span class="cp-log-muted">',
    '<span class="cp-log-muted">',
)
html = replace_once(html, '      \'<div class="cp-log-title">ROUND CONTROL LOG</div>\'+\n', '')
# Keep the original pairing-time disable/restore guard after moving the button.
html = replace_once(
    html, "document.querySelectorAll('#pairings .result-palette button')",
    "document.querySelectorAll('#pairings .result-palette button, #pairings #pairingsResortStartingListBtn')",
)

# Compact checker feedback while retaining the desktop failure diagnostics.
start = html.index("      checkerHtml+'<br>'+")
end = html.index("      (colorCorrectionHtml", start)
html = html[:start] + """      (() => {
        const tie = window.cpWebTieStatus?.();
        const issues = [];
        if (checkerState === "rejected" && checkerIsCurrent) issues.push(checkerHtml);
        if (tie && !["pass", "pending"].includes(tie)) issues.push(window.renderTieBreakCheckerLogHtml());
        if (issues.length) return issues.join("<br>")+"<br>";
        if (tie === "pending" || !checkerIsCurrent || checkerState !== "approved") return "";
        return '<span class="cp-log-ok">OK</span><br>';
      })()+
""" + html[end:]
html = replace_once(html, "  window.tieBreakCheckerAction=function()", """
  window.cpWebTieStatus = () => {
    if (!getCompletedRounds()) return null;
    const stored = currentStored();
    if (storedIsFresh(stored)) return stored.state;
    if (!runtime.busy && !runtime.autoTimer) scheduleAutoCheck(350);
    return "pending";
  };
  window.tieBreakCheckerAction=function()""")
html = replace_once(html, '      try{\n        if(runtime.state!=="ready"||runtime.busy)return;',
    '      runtime.autoTimer=null;\n      try{\n        if(runtime.state!=="ready"||runtime.busy)return;')
html = replace_once(html, '    }finally{runtime.busy=false;renderStatus();}\n  }\n\n  function scheduleAutoCheck',
    '    }finally{runtime.busy=false;renderStatus();window.cpRefreshRoundControlLog?.();}\n  }\n\n  function scheduleAutoCheck')

# Fix Variable (2026) Buchholz/Sonneborn-Berger checker & label mapping and .tunx [68] TRF26 descriptors.
html = replace_once(
    html,
    r"""  if(text.includes("Buchholz Tie-Break")) return "BH";
  if(text.includes("Sonneborn-Berger")) return "SB";""",
    r"""  if(/Buchholz Tie-Break Variable \(2026\)/i.test(text)){
    const mod=typeof tieBreakModifierInfo==="function"?tieBreakModifierInfo(text):{strongest:0,weakest:0};
    const high=Math.max(0,Math.floor(Number(mod?.strongest)||0)),low=Math.max(0,Math.floor(Number(mod?.weakest)||0));
    if(high>0) return low===high?`BH/M${high}`:`BH/M${high}/C${low}`;
    return low>0?`BH/C${low}`:"BH";
  }
  if(text.includes("Buchholz Tie-Break")) return "BH";
  if(/Sonneborn(?:[- ]?)Berger Tie-Break Variable \(2026\)/i.test(text)){
    const mod=typeof tieBreakModifierInfo==="function"?tieBreakModifierInfo(text):{strongest:0,weakest:0};
    const high=Math.max(0,Math.floor(Number(mod?.strongest)||0)),low=Math.max(0,Math.floor(Number(mod?.weakest)||0));
    if(high>0) return low===high?`SB/M${high}`:`SB/M${high}/C${low}`;
    return low>0?`SB/C${low}`:"SB";
  }
  if(text.includes("Sonneborn-Berger") || text.includes("Sonneborn Berger")) return "SB";""",
)
html = replace_once(
    html,
    r"""    if(text.includes("victories (WIN)")) return withP("WIN");
    if(text.includes("games won (WON)")) return withP("WON");
    if(text.includes("games played with Black (BPG)")) return opt.countForfeits?cpTrfCustomDescriptor("BPG_P"):"BPG";
    if(text.includes("games won with Black (BWG)")) return opt.countForfeits?cpTrfCustomDescriptor("BWG_P"):"BWG";""",
    r"""    if(/(?:victories|Number of Wins) \(WIN\)/i.test(text)) return withP("WIN");
    if(/games won \(WON\)/i.test(text)) return withP("WON");
    if(/games played with Black \(BPG\)/i.test(text)) return opt.countForfeits?cpTrfCustomDescriptor("BPG_P"):"BPG";
    if(/games won with Black \(BWG\)/i.test(text)) return opt.countForfeits?cpTrfCustomDescriptor("BWG_P"):"BWG";""",
)
html = replace_once(
    html,
    r"""    if(id===84 || /\bBH\b|Buchholz/i.test(text)){
      const opt=typeof getTieBreakOptions==="function"?getTieBreakOptions(text):{countForfeits:false};
      let base="";
      if(/BH-C1|Buchholz Cut-1/i.test(text))base="BH/C1";
      else if(/BH-C2|Buchholz Cut-2/i.test(text))base="BH/C2";
      else if(/BH-M1|Median Buchholz(?! 2)|Median-1/i.test(text))base="BH/M1";
      else if(/BH-M2|Median Buchholz 2|Median-2/i.test(text))base="BH/M2";
      else if(/Buchholz Tie-Break|\bBH\b/i.test(text))base="BH";
      if(base) return opt.countForfeits?`${base}/P`:base;
    }

    if(id===85 || /\bSB\b|Sonneborn-Berger|Sonneborn Berger/i.test(text)){
      const opt=typeof getTieBreakOptions==="function"?getTieBreakOptions(text):{countForfeits:false};
      let base="";
      if(/SB-C1|Sonneborn-Berger Cut-1|Sonneborn Berger Cut-1/i.test(text))base="SB/C1";
      else if(/SB-C2|Sonneborn-Berger Cut-2|Sonneborn Berger Cut-2/i.test(text))base="SB/C2";
      else base="SB";
      return opt.countForfeits?`${base}/P`:base;
    }""",
    r"""    if(id===84 || /\bBH\b|Buchholz/i.test(text)){
      const opt=typeof getTieBreakOptions==="function"?getTieBreakOptions(text):{countForfeits:false};
      let base="";
      if(/Buchholz Tie-Break Variable \(2026\)/i.test(text)){
        const mod=typeof tieBreakModifierInfo==="function"?tieBreakModifierInfo(text):{strongest:0,weakest:0};
        const strongest=Math.max(0,Math.floor(Number(mod?.strongest)||0));
        const weakest=Math.max(0,Math.floor(Number(mod?.weakest)||0));
        if(strongest===0&&weakest===0)base="BH";
        else if(strongest===0&&weakest===1)base="BH/C1";
        else if(strongest===0&&weakest===2)base="BH/C2";
        else if(strongest===1&&weakest===1)base="BH/M1";
        else if(strongest===2&&weakest===2)base="BH/M2";
        else return "";
      }else if(/BH-C1|Buchholz Cut-1/i.test(text))base="BH/C1";
      else if(/BH-C2|Buchholz Cut-2/i.test(text))base="BH/C2";
      else if(/BH-M1|Median Buchholz(?! 2)|Median-1/i.test(text))base="BH/M1";
      else if(/BH-M2|Median Buchholz 2|Median-2/i.test(text))base="BH/M2";
      else if(/Buchholz Tie-Break|\bBH\b/i.test(text))base="BH";
      if(base) return opt.countForfeits?`${base}/P`:base;
    }

    if(id===85 || /\bSB\b|Sonneborn-Berger|Sonneborn Berger/i.test(text)){
      const opt=typeof getTieBreakOptions==="function"?getTieBreakOptions(text):{countForfeits:false};
      let base="";
      if(/Sonneborn(?:[- ]?)Berger Tie-Break Variable \(2026\)/i.test(text)){
        const mod=typeof tieBreakModifierInfo==="function"?tieBreakModifierInfo(text):{strongest:0,weakest:0};
        const strongest=Math.max(0,Math.floor(Number(mod?.strongest)||0));
        const weakest=Math.max(0,Math.floor(Number(mod?.weakest)||0));
        if(strongest===0&&weakest===0)base="SB";
        else if(strongest===0&&weakest===1)base="SB/C1";
        else if(strongest===0&&weakest===2)base="SB/C2";
        else return "";
      }else if(/SB-C1|Sonneborn-Berger Cut-1|Sonneborn Berger Cut-1/i.test(text))base="SB/C1";
      else if(/SB-C2|Sonneborn-Berger Cut-2|Sonneborn Berger Cut-2/i.test(text))base="SB/C2";
      else base="SB";
      return opt.countForfeits?`${base}/P`:base;
    }""",
)

# Clean up export button labels without changing any onclick handlers or functionality.
for before, after in (
    ('<button class="report-export-button" onclick="exportGeneralTxt()">TXT Print</button>', '<button class="report-export-button" onclick="exportGeneralTxt()">TXT</button>'),
    ('<button class="report-export-button" onclick="exportParticipantsTxt()">TXT Print</button>', '<button class="report-export-button" onclick="exportParticipantsTxt()">TXT</button>'),
    ('<button class="report-export-button" onclick="printSpecialPrizesTxt()">TXT Print</button>', '<button class="report-export-button" onclick="printSpecialPrizesTxt()">TXT</button>'),
    ('<button class="report-export-button" onclick="exportScheduleTxt()">TXT Print</button>', '<button class="report-export-button" onclick="exportScheduleTxt()">TXT</button>'),
    ('<button onclick="exportGeneralTxt()">General TXT Print</button>', '<button onclick="exportGeneralTxt()">General TXT</button>'),
    ('<button onclick="exportParticipantsTxt()">Participants TXT Print</button>', '<button onclick="exportParticipantsTxt()">Participants TXT</button>'),
    ('<button onclick="exportScheduleTxt()">Tournament Schedule TXT Print</button>', '<button onclick="exportScheduleTxt()">Tournament Schedule TXT</button>'),
    ('<button onclick="exportRegulationsTxt()">Regulations TXT Print</button>', '<button onclick="exportRegulationsTxt()">Regulations TXT</button>'),
    ('<button onclick="printReport(\'general\')">General PDF Design</button>', '<button onclick="printReport(\'general\')">General PDF</button>'),
    ('<button onclick="openStartingListExportDialog()">Starting List PDF Design</button>', '<button onclick="openStartingListExportDialog()">Starting List PDF</button>'),
    ('<button onclick="printReport(\'program\')">Tournament Schedule PDF Design</button>', '<button onclick="printReport(\'program\')">Tournament Schedule PDF</button>'),
    ('<button onclick="printReport(\'regulations\')">Regulations PDF Design</button>', '<button onclick="printReport(\'regulations\')">Regulations PDF</button>'),
    ("b.id='cpUserManualBtn';b.type='button';b.className='titlebar-save';b.textContent='Manual';", "b.id='cpUserManualBtn';b.type='button';b.className='titlebar-save';b.textContent='User Manual';"),
):
    html = replace_once(html, before, after)

mutation_source = (Path(__file__).resolve().parents[3] / "src/cloud/workspaceMutations.js").read_text()
(output / "workspace-mutations.js").write_text(
    "(() => {\n" + re.sub(r"(?m)^export (?=function )", "", mutation_source)
    + "\nwindow.cpWorkspaceMutations = { tournamentOperations, applyTournamentOperations };\n})();\n"
)
scripts = "\n".join(f'<script src="./{relative}{asset_version(relative)}"></script>' for relative in adapters)
cr_v = asset_version("chess-results-browser-adapter.js")
eng_v = asset_version("engine-adapter.js")
reg_v = asset_version("registration-ui.js")
ws_js_v = asset_version("workspace-ui.js")
ws_css_v = asset_version("workspace.css")
pdf_css_v = asset_version("pdf-export.css")
pdf_js_v = asset_version("pdf-export.js")
html = replace_once(
    html, "\n</body>\n</html>",
    "\n" + scripts
    + f'\n<script src="./chess-results-browser-adapter.js{cr_v}"></script>'
    + f'\n<script src="./engine-adapter.js{eng_v}"></script>'
    + f'\n<script src="./workspace-mutations.js{asset_version("workspace-mutations.js")}"></script>'
    + f'\n<script src="./autosave.js{asset_version("autosave.js")}"></script>'
    + f'\n<script src="./registration-ui.js{reg_v}"></script>'
    + f'\n<script src="./workspace-ui.js{ws_js_v}"></script>'
    + f'\n<link rel="stylesheet" href="./workspace.css{ws_css_v}">'
    + f'\n<link rel="stylesheet" href="./pdf-export.css{pdf_css_v}">'
    + f'\n<script src="./pdf-export.js{pdf_js_v}"></script>'
    + '\n</body>\n</html>',
)
pwa_head = (
    '<link rel="manifest" href="./workspace.webmanifest">\n'
    f'<script defer src="./workspace-pwa.js{asset_version("workspace-pwa.js")}"></script>'
)
html = replace_once(html, "</head>", pwa_head + "\n</head>")
(output / "workspace.html").write_text(html, encoding="utf-8")
login = Path(__file__).with_name("login.html").read_text(encoding="utf-8")
for relative in ("login.mjs", "login.css"):
    login = replace_once(login, f'"./{relative}"', f'"./{relative}{asset_version(relative)}"')
login = replace_once(login, "</head>", pwa_head + "\n</head>")
(output / "index.html").write_text(login, encoding="utf-8")
template = Path(__file__).with_name("workspace-sw.js").read_text()
build_id = hashlib.sha256((html + login + template).encode()).hexdigest()[:16]
(output / "sw.js").write_text(replace_once(template, "__CP_WORKSPACE_BUILD__", build_id), encoding="utf-8")
(output / "USER-MANUAL-EN.html").write_bytes((desktop / "USER-MANUAL-EN.html").read_bytes())
(output / "LICENSE.txt").write_bytes((desktop / "LICENSE").read_bytes())
