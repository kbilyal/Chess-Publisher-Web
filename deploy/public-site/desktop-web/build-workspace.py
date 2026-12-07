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
    '      <label class="autosave-switch" title="Automatically save and synchronize tournament changes"><input id="autosaveToggle" type="checkbox" role="switch" aria-label="AutoSave &amp; Sync" checked><span class="autosave-slider" aria-hidden="true"></span><span class="autosave-text">AutoSave &amp; Sync</span></label>\n'
    '      <span id="cpWebCloudSaveStatus" role="status">Cloud autosave on</span>\n'
    '      <button id="cpWebHeaderChessResultsBtn" type="button" class="cp-header-sync-btn cp-header-cr-btn" onclick="publishChessResultsTournament();event.stopPropagation()" title="Publish or update this tournament on Chess-Results using the existing authenticated Chess-Results workflow" aria-label="Publish to Chess-Results">Publish to Chess-Results</button>',
    html,
    count=1,
)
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
    html, "let autosaveEnabled=true;", "let autosaveEnabled=window.cpWebAutoSaveSyncEnabled();",
)
html = replace_once(
    html, '    autosaveEnabled=pref===null ? true : pref!=="0";', "    autosaveEnabled=window.cpWebAutoSaveSyncEnabled();",
)
html = replace_once(
    html, '  startApplication();\n\n  if(restoredFrom==="file"){',
    '  cpWebRenderCloudTournament(startApplication);\n  if(!window.cpWebOpenRequestedCloudTournament?.()) void window.cpWebRefreshOpenTournament?.();\n\n  if(restoredFrom==="file"){',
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
    '  if(text) text.textContent="AutoSave & Sync";',
)
html = replace_once(
    html, "function saveData(){\n  cpStateRevision++;",
    "function saveData(){\n  if(!cpAutosaveCaptureSync) cpStateRevision++;",
)
html = replace_once(
    html, '  if(cpManagedCheckpointCaptureDepth>0)return;\n  try{\n    window.cpWebStorage.setItem(STORAGE_KEY,JSON.stringify(data));',
    '  if(cpManagedCheckpointCaptureDepth>0)return;\n  if(autosaveEnabled && window.cpWebAutoSaveSyncEnabled()) try{\n    window.cpWebStorage.setItem(STORAGE_KEY,JSON.stringify(data));',
)
html = replace_once(
    html, 'async function cpRunAutosaveCheckpoint(){\n  if(!autosaveEnabled) return false;',
    'async function cpRunAutosaveCheckpoint(){\n  if(!autosaveEnabled || !window.cpWebAutoSaveSyncEnabled()) return false;',
)
html = replace_once(
    html, '    el.addEventListener("change",saveAll);',
    '''    el.addEventListener("change",saveAll);
    if(el.matches('input:not([type]), input[type="text"], input[type="email"], input[type="tel"], input[type="url"], textarea')){
      el.addEventListener("input",cpQueueWebFieldAutosave);
    }''',
)
html = replace_once(
    html, 'function scheduleAutosave(){',
    '''function cpQueueWebFieldAutosave(){
  cpStateRevision++;
  scheduleAutosave();
}

function scheduleAutosave(){''',
)
html = replace_once(
    html, '''    if(!autosaveEnabled && !force){
      const localOk=globalSnapshotCurrent ? writeLocalBackup(snapshot) : true;
      if(cpIsTournamentContextCurrent(saveContext)){
        setSaveIndicator(stateDirty?"Unsaved changes":"Saved",stateDirty?"dirty":"saved");
        if(showStatus) setStatus(stateDirty ? "Autosave is Off — changes are not saved to the tournament file. Press Save to commit them." : "Autosave is Off.");
      }
      cpPersistenceCompletedSequence=Math.max(cpPersistenceCompletedSequence,job.sequence);
      return !!localOk;
    }''',
    '''    if((!autosaveEnabled || !window.cpWebAutoSaveSyncEnabled()) && !force){
      if(cpIsTournamentContextCurrent(saveContext)){
        setSaveIndicator(stateDirty?"Unsaved changes":"Saved",stateDirty?"dirty":"saved");
        if(showStatus) setStatus(stateDirty ? "AutoSave & Sync is off. Press Save to keep your changes." : "AutoSave & Sync is off.");
      }
      cpPersistenceCompletedSequence=Math.max(cpPersistenceCompletedSequence,job.sequence);
      return true;
    }''',
)
html = replace_once(
    html, 'window.addEventListener("beforeunload",()=>{\n  if(window.__cpNativeCloseApproved) return;',
    '''window.addEventListener("beforeunload",event=>{
  if(window.__cpNativeCloseApproved) return;
  if(!window.cpWebAutoSaveSyncEnabled()){
    if(stateDirty){event.preventDefault();event.returnValue="";}
    return;
  }''',
)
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
  if(document.visibilityState!=="hidden" || !stateDirty || !autosaveEnabled || !window.cpWebAutoSaveSyncEnabled())return;
  // Capture the active field before a mobile browser suspends this page.
  void cpRunAutosaveCheckpoint().catch(error=>console.warn("Cloud background checkpoint:",error));
  try{writeLocalBackup(getPersistentSnapshot());}catch{}
});''',
)
html = replace_once(
    html, '''window.addEventListener("beforeunload",event=>{
  if(window.__cpNativeCloseApproved) return;
  if(!stateDirty) return;''',
    '''window.addEventListener("beforeunload",event=>{
  if(window.__cpNativeCloseApproved || !window.cpWebAutoSaveSyncEnabled()) return;
  if(!stateDirty) return;''',
)
html = replace_once(
    html, "async function fileSaveTournament(silent=false){",
    "async function fileSaveTournament(silent=false,options){",
)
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
# Pairings uses the same Cloud lock as the organizer list to avoid competing PUTs.
html = replace_once(
    html, 'const result=await window.cpCloudDownloadWebResults();',
    '''const result=await window.cpWebRunCloudExclusive(async()=>{
      if(!window.cpWebAutoSaveSyncEnabled() && getCurrentTournament() && !await fileSaveTournament(true)){
        throw new Error("Save the tournament before synchronizing it.");
      }
      return window.cpCloudDownloadWebResults();
    });''',
)
html = replace_once(
    html,
    '  saveData();\n  populatePairingsRoundMenu();\n  setVal("pairingsRound",String(round));\n  t.pairings.round=String(round);',
    '  saveData();\n  if(window.cpDesktopWebAllowed) setTimeout(()=>{ window.cpWebFlushPairingNow?.(); },0);\n  populatePairingsRoundMenu();\n  setVal("pairingsRound",String(round));\n  t.pairings.round=String(round);',
)
html = replace_once(
    html,
    '    const count=Math.max(0,Number(result?.applied)||0);',
    '''    if(result?.conflict){
      setStatus(getLanguage()==="bg"?"\\u041a\\u043e\\u043d\\u0444\\u043b\\u0438\\u043a\\u0442 \\u0432 Cloud \\u0438\\u0437\\u0438\\u0441\\u043a\\u0432\\u0430 \\u0440\\u0430\\u0437\\u0440\\u0435\\u0448\\u0430\\u0432\\u0430\\u043d\\u0435 \\u043f\\u0440\\u0435\\u0434\\u0438 \\u0442\\u0435\\u0433\\u043b\\u0435\\u043d\\u0435 \\u043d\\u0430 \\u0440\\u0435\\u0437\\u0443\\u043b\\u0442\\u0430\\u0442\\u0438.":"Cloud conflict must be resolved before pairing.");
      if(typeof appAlert==="function") await appAlert("Resolve the Cloud conflict before generating the next round.","SYNC","warning");
      return;
    }
    const count=Math.max(0,Number(result?.applied)||0);''',
)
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
    '    const opened=await (window.cpWebRunCloudExclusive ? window.cpWebRunCloudExclusive(()=>window.cpCloudOpenTournament(id)) : window.cpCloudOpenTournament(id));',
)
html = replace_once(
    html, 'if(savedNewTournament&&typeof window.cpCloudSyncCurrent==="function"){',
    'if(savedNewTournament&&!window.cpDesktopWebAllowed&&typeof window.cpCloudSyncCurrent==="function"){',
)
html = replace_once(
    html, 'if(typeof window.cpCloudSyncCurrent==="function"){\n    setTimeout(()=>window.cpCloudSyncCurrent',
    'if(!window.cpDesktopWebAllowed&&typeof window.cpCloudSyncCurrent==="function"){\n    setTimeout(()=>window.cpCloudSyncCurrent',
)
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
    '      await window.cpWebSyncPublicationCheckpoint(t);',
)
html = replace_once(
    html,
    '    await chessResultsLocalJson("/chessresults/publish",{key:cr.key,xml:built.xml});',
    '''    await window.cpWebSyncPublicationCheckpoint(t);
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
    '''    const cloudRevision=await window.cpWebSyncPublicationCheckpoint(t);
    publicationMessage=[`Published and saved to private Cloud. TNR ${cr.key} • ${built.players} players • Cloud revision r${cloudRevision}.`,"ok"];
    setStatus(`Chess-Results published: TNR ${cr.key} · Cloud r${cloudRevision}.`);''',
)
html = replace_once(
    html,
    r'''    const message=err?.message||String(err);
    const hasSavedKey=/^\d+$/.test(String(cr.key||""));''',
    r'''    const message=err?.message||String(err);
    if(published){
      const notice="Chess-Results accepted the upload. The publication details are waiting for private Cloud sync. Use Pairings → SYNC to confirm them. "+message;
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
    f'<script src="./auto-save-sync.js{asset_version("auto-save-sync.js")}"></script>\n'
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
    "webview/CloudWorkspaceRedesign.js",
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
    if relative == "webview/CloudWorkspaceAdapter.js":
        js = replace_once(js, 'try{return window.cpWebStorage.getItem(AUTO_SYNC_KEY)!=="0";}catch(_){return true;}', "return window.cpWebAutoSaveSyncEnabled();")
        js = replace_once(
            js, '        if(showMain&&document.getElementById("tabMain")&&typeof showTab==="function")showTab("main",document.getElementById("tabMain"));',
            '''        if(showMain){
          cpFinishStartupOpenFromNewDialog();
          closeNewTournamentDialog();
          if(document.getElementById("tabMain")&&typeof showTab==="function")showTab("main",document.getElementById("tabMain"));
        }''',
        )
        js = replace_once(
            js, '    async function getOrganizerToken(){',
            '    window.cpWebOnAuthCleared?.(()=>{tokenCache="";organizerInfo=null;workspaceInfo=null;});\n    async function getOrganizerToken(){',
        )
        js = replace_once(
            js, """    async function persistCurrentSyncBaseDurably(tournament,before,message){
      if(tournament!==currentTournament()){""",
            """    async function persistWebSyncMeta(tournament,before,message){
      if(typeof writePersistentState!=="function"){
        restoreCommonBase(ensureCloudMeta(tournament),before);
        throw new Error(message||"Web storage checkpoint is unavailable.");
      }
      // Only this metadata checkpoint skips upload. A registration captured
      // while it waits on IndexedDB still needs to reach Cloud.
      if(!await writePersistentState(false,true,{skipCloudAutosave:true})){
        restoreCommonBase(ensureCloudMeta(tournament),before);
        throw new Error(message||"Web storage checkpoint failed.");
      }
      return true;
    }

    async function persistCurrentSyncBaseDurably(tournament,before,message){
      if(tournament!==currentTournament()){""",
        )
        js = replace_once(
            js, '    async function ensureRemoteTournament(token,name,tournament){',
            '    async function ensureRemoteTournament(token,name,tournament,{quietWeb=false}={}){',
        )
        js = replace_once(
            js, '          meta.ownerId=text(organizerInfo.id);\n          persistCloudMeta();',
            '          meta.ownerId=text(organizerInfo.id);\n          if(!quietWeb)persistCloudMeta();',
        )
        js = replace_once(
            js, '      if(!meta.cloudTournamentId)throw new Error("Cloud Workspace did not return a tournament ID.");\n      persistCloudMeta();',
            '      if(!meta.cloudTournamentId)throw new Error("Cloud Workspace did not return a tournament ID.");\n      if(!quietWeb)persistCloudMeta();',
        )
        js = replace_once(js, 'renderAccount();renderCurrent();startPersistenceMonitor();', 'renderAccount();renderCurrent();')
        js = replace_once(js, 'if(startupSweepDone||!autoSyncEnabled())return;', 'if(window.cpWebQueueAutosave||startupSweepDone||!autoSyncEnabled())return;')
        js = replace_once(
            js, 'async function syncTournamentByName(name,{force=false,quiet=false,allowPull=!quiet}={}){',
            'async function syncTournamentByName(name,{force=false,quiet=false,allowPull=!quiet,savedTournament}={}){',
        )
        js = replace_once(
            js, 'if(name===currentName()&&typeof unified==="function"',
            'if(!savedTournament&&name===currentName()&&typeof unified==="function"',
        )
        js = replace_once(
            js, '          const meta=await ensureRemoteTournament(token,name,tournament);',
            '          const meta=await ensureRemoteTournament(token,name,tournament,{quietWeb:!!savedTournament});',
        )
        js = replace_once(
            js, 'const snapshot=cloudScopedSnapshot(name,tournament);',
            'const snapshot=cloudScopedSnapshot(name,savedTournament?{...savedTournament,cloud:{...meta}}:tournament);',
        )
        js = replace_once(
            js, 'const contentHash=await tournamentContentHash(name,tournament);',
            'const contentHash=savedTournament?await snapshotContentHash(snapshot):await tournamentContentHash(name,tournament);',
        )
        js = replace_once(
            js,
            '    async function resolveBaseFingerprint(token,meta,{remoteResponse=null,remoteRevision=0,remoteHash="",fallbackName=""}={}){',
            '''    // A write can reach Cloud even if its reply never reaches this tab.
    // Keep only fingerprints, tied to the live local tournament and its base.
    const webAutosaveAttempts=new WeakMap();

    function rememberWebAutosave(meta,baseRevision,fingerprint){
      const {cloudTournamentId,internalId,baseRevision:localRevision}=meta;
      const revision=baseRevision+1;
      const attempt=webAutosaveAttempts.get(meta);
      if(attempt?.revision===revision&&attempt.localRevision===localRevision&&
        attempt.cloudTournamentId===cloudTournamentId&&attempt.internalId===internalId){
        attempt.fingerprints.add(fingerprint);
      }else{
        webAutosaveAttempts.set(meta,{cloudTournamentId,internalId,localRevision,revision,fingerprints:new Set([fingerprint])});
      }
    }

    function confirmedWebAutosaveBase(meta,remoteResponse,remoteRevision,remoteHash){
      const attempt=webAutosaveAttempts.get(meta),row=remoteResponse?.tournament;
      if(remoteResponse?.ok!==true||!remoteResponse.snapshot||!attempt||attempt.revision!==remoteRevision||
        attempt.localRevision!==meta.baseRevision||attempt.cloudTournamentId!==meta.cloudTournamentId||
        attempt.internalId!==meta.internalId||text(row?.id)!==attempt.cloudTournamentId||
        text(row?.localKey)!==attempt.internalId||!attempt.fingerprints.has(remoteHash))return null;
      return {hash:remoteHash,revision:remoteRevision,source:"confirmed-web-autosave"};
    }

    async function resolveBaseFingerprint(token,meta,{remoteResponse=null,remoteRevision=0,remoteHash="",fallbackName=""}={}){
      const confirmed=confirmedWebAutosaveBase(meta,remoteResponse,remoteRevision,remoteHash);
      if(confirmed)return confirmed;''',
        )
        js = replace_once(
            js, '    function cloudErrorText(error){',
            '''    function sameWebTournamentContent(first,second){
      const local=tournamentContentForFingerprint(first),remote=tournamentContentForFingerprint(second);
      const matchDefault=(a,b,key,value)=>{
        if(!a||!b)return;
        if(!Object.hasOwn(a,key)&&b[key]===value)delete b[key];
        else if(!Object.hasOwn(b,key)&&a[key]===value)delete a[key];
      };
      // These values are materialized by the browser for older snapshots.
      // Keep explicitly different values, player identities and pairings in the comparison.
      matchDefault(local,remote,"playerKeySchema",2);
      matchDefault(local.pairings,remote.pairings,"showScheduleOnPrint",false);
      matchDefault(local.pairings?.engine,remote.pairings?.engine,"rankCorrectionNeedsResort",false);
      const beforePairing=t=>!t.pairings?.engine?.firstRoundRegistrationLocked&&
        !Number(t.pairings?.engine?.lastGeneratedRound)&&
        !Object.values(t.pairings?.liveBoards||{}).some(boards=>Array.isArray(boards)&&boards.length);
      const beforeFirstRound=[local,remote].every(beforePairing);
      const localEngine=local.pairings?.engine,remoteEngine=remote.pairings?.engine;
      // The pinned loader clears these legacy presence caches. Player
      // attendance, join rounds and the Round 1 lock are separate fields.
      if(localEngine&&remoteEngine){
        const defaults={registrationsDirty:false,syncedAbsent:{},registrationSyncedAt:"",
          registrationSyncedForRound:0,registrationSyncedSignature:""};
        const cleared=engine=>Object.entries(defaults).every(([key,value])=>
          JSON.stringify(engine[key]??value)===JSON.stringify(value));
        if(cleared(localEngine)||cleared(remoteEngine)){
          for(const key of Object.keys(defaults)){delete localEngine[key];delete remoteEngine[key];}
        }
      }
      for(const tournament of [local,remote]){
        // Earlier browser versions could populate fallback lots by displaying
        // registration. Confirmed draws and all lots after pairing stay significant.
        if(beforeFirstRound)delete tournament.pairings?.standingsLots;
        const byes=tournament.pairings?.engine?.manualByes;
        for(const [round,rows] of Object.entries(byes||{})){
          if(rows&&typeof rows==="object"&&!Array.isArray(rows)&&!Object.keys(rows).length)delete byes[round];
        }
      }
      if(Array.isArray(local.players)&&Array.isArray(remote.players)&&local.players.length===remote.players.length){
        const compareNumbers=local.players.some((player,index)=>Object.hasOwn(player,"pairingNumber")!==Object.hasOwn(remote.players[index],"pairingNumber"));
        const lastRound=Math.max(getLatestGeneratedRoundForTournament(local),getLatestGeneratedRoundForTournament(remote));
        const expectedLocal=compareNumbers?clone(local):null,expectedRemote=compareNumbers?clone(remote):null;
        if(compareNumbers){
          ensurePairingNumbers(expectedLocal,{preserveAssigned:true});
          ensurePairingNumbers(expectedRemote,{preserveAssigned:true});
        }
        for(let i=0;i<local.players.length;i++){
          const lp=local.players[i],rp=remote.players[i];
          matchDefault(lp,rp,"hpbEligible",true);
          const localHasNumber=Object.hasOwn(lp,"pairingNumber");
          if(!compareNumbers||localHasNumber===Object.hasOwn(rp,"pairingNumber"))continue;
          const lateEntry=lastRound>0&&text(lp.localKey)&&lp.localKey===rp.localKey&&
            [lp,rp].every(player=>getPlayerJoinRound(player)>lastRound)&&
            [local,remote].every(t=>!Object.values(t.pairings?.liveBoards||{}).some(boards=>
              Array.isArray(boards)&&boards.some(board=>board?.whiteKey===lp.localKey||board?.blackKey===lp.localKey)));
          if(beforeFirstRound||lateEntry){
            const expected=localHasNumber?expectedRemote:expectedLocal;
            matchDefault(lp,rp,"pairingNumber",expected.players[i].pairingNumber);
          }
        }
      }
      return JSON.stringify(canonicalValue(local))===JSON.stringify(canonicalValue(remote));
    }

    async function comparableWebLocalHash(token,tournament,localHash,meta,base,response,remoteHash){
      if(localHash===remoteHash||localHash===base.hash||!response?.snapshot)return localHash;
      if(sameWebTournamentContent(tournament,snapshotTournament(response.snapshot).tournament))return remoteHash;
      if(!base.hash||!base.revision||remoteHash===base.hash)return localHash;

      // An existing browser copy may contain defaults that were absent in the
      // common revision. Compare against that exact immutable revision before
      // deciding whether there really are local changes.
      try{
        const historical=await api.getRevision(token,meta.cloudTournamentId,base.revision);
        const snapshot=historicalSnapshotFromResponse(historical);
        if(snapshot&&await snapshotContentHash(snapshot)===base.hash&&
          sameWebTournamentContent(tournament,snapshotTournament(snapshot).tournament))return base.hash;
      }catch(error){
        console.warn("Could not check the earlier Cloud version for browser defaults:",error);
      }
      return localHash;
    }

    function cloudErrorText(error){''',
        )
        js = replace_once(
            js,
            '''            const decision=decideReconciliation({
              localHash:contentHash,baseHash:base.hash,remoteHash,''',
            '''            const comparedLocalHash=savedTournament
              ?await comparableWebLocalHash(token,savedTournament,contentHash,meta,base,remoteResponse,remoteHash):contentHash;
            const decision=decideReconciliation({
              localHash:comparedLocalHash,baseHash:base.hash,remoteHash,''',
        )
        js = replace_once(
            js, '    async function syncTournamentByName(name,{force=false,quiet=false,allowPull=!quiet,savedTournament}={}){',
            '''    async function confirmWebAutosave(token,meta,baseRevision,contentHash,result){
      const error=()=>new apiLib.CloudWorkspaceApiError("Cloud did not confirm the browser save. The local copy is ready to retry.",{code:"cloud_save_unconfirmed"});
      const id=text(meta.cloudTournamentId),internalId=text(meta.internalId);
      const revision=Number(result?.revision??result?.tournament?.revision);
      if(result?.ok!==true||!Number.isSafeInteger(revision)||revision<=baseRevision)throw error();
      const returnedId=text(result.cloudTournamentId||result.tournamentId||result.tournament?.id);
      const returnedInternalId=text(result.internalId||result.tournament?.localKey);
      const returnedHash=text(result.contentFingerprint||result.tournament?.contentFingerprint).toLowerCase();
      if((returnedId&&returnedId!==id)||(returnedInternalId&&returnedInternalId!==internalId))throw error();
      if(returnedId&&returnedInternalId&&returnedHash===contentHash)return {...result,cloudTournamentId:id,internalId};

      // Older successful responses may lack a compatible fingerprint. Confirm
      // the same identity and content by reading the current snapshot.
      const latest=await api.getCurrentSnapshot(token,id),row=latest?.tournament;
      const confirmedRevision=Number(row?.revision);
      if(latest?.ok!==true||text(row?.id)!==id||text(row?.localKey)!==internalId||
        !Number.isSafeInteger(confirmedRevision)||confirmedRevision<revision||!latest.snapshot||
        await snapshotContentHash(latest.snapshot)!==contentHash)throw error();
      return {...result,revision:confirmedRevision,tournament:row,cloudTournamentId:id,internalId,
        contentFingerprint:contentHash,checksum:row.checksum,updatedAt:row.updatedAt};
    }

    async function syncTournamentByName(name,{force=false,quiet=false,allowPull=!quiet,savedTournament}={}){''',
        )
        js = replace_once(
            js,
            '''          const result=await api.putSnapshot(token,{
            tournamentId:meta.cloudTournamentId,
            baseRevision,
            snapshot,
            deviceId:deviceId(),
            deviceLabel:deviceLabel()
          });''',
            '''          if(savedTournament)rememberWebAutosave(meta,baseRevision,contentHash);
          const reply=await api.putSnapshot(token,{
            tournamentId:meta.cloudTournamentId,
            baseRevision,
            snapshot,
            deviceId:deviceId(),
            deviceLabel:deviceLabel()
          });
          const result=savedTournament?await confirmWebAutosave(token,meta,baseRevision,contentHash,reply):reply;''',
        )
        js = replace_once(
            js, '              if(name===currentName()){\n                await persistCurrentSyncBaseDurably(tournament,before,"Desktop and Cloud already match, but the repaired schema-7 common base could not be saved to the managed tournament file.");\n              }else{\n                persistCloudMeta();\n              }',
            '              if(savedTournament){\n                await persistWebSyncMeta(tournament,before,"Desktop and Cloud already match, but the repaired schema-7 common base could not be saved locally.");\n                webAutosaveAttempts.delete(meta);\n              }else if(name===currentName()){\n                await persistCurrentSyncBaseDurably(tournament,before,"Desktop and Cloud already match, but the repaired schema-7 common base could not be saved to the managed tournament file.");\n              }else{\n                persistCloudMeta();\n              }',
        )
        js = replace_once(
            js, '            baseRevision=remoteRevision;\n          }else if(baseRevision>0){',
            '''            if(savedTournament&&base.source==="confirmed-web-autosave"){
              // Save the proven base before sending the newer edit. A second
              // interrupted response must leave the first confirmation intact.
              const before=captureCommonBase(meta);
              updateSyncBase(meta,{revision:remoteRevision,contentHash:remoteHash,checksum:remote.checksum,updatedAt:remote.updatedAt});
              await persistWebSyncMeta(tournament,before,"The recovered Cloud revision could not be saved locally.");
              webAutosaveAttempts.delete(meta);
            }
            baseRevision=remoteRevision;
          }else if(baseRevision>0){''',
        )
        js = replace_once(
            js, '          if(name===currentName()){\n            await persistCurrentSyncBaseDurably(\n              tournament,\n              before,\n              `Cloud accepted revision ${acceptedRevision}, but the new common base could not be saved to the managed tournament file. The Cloud revision is preserved; the next SYNC will repair the base from equal schema-7 content.`\n            );\n          }else{\n            persistCloudMeta();\n          }',
            '          if(savedTournament){\n            await persistWebSyncMeta(\n              tournament,\n              before,\n              `Cloud accepted revision ${acceptedRevision}, but the new common base could not be saved locally.`\n            );\n            webAutosaveAttempts.delete(meta);\n          }else if(name===currentName()){\n            await persistCurrentSyncBaseDurably(\n              tournament,\n              before,\n              `Cloud accepted revision ${acceptedRevision}, but the new common base could not be saved to the managed tournament file. The Cloud revision is preserved; the next SYNC will repair the base from equal schema-7 content.`\n            );\n          }else{\n            persistCloudMeta();\n          }',
        )
        js = replace_once(
            js, '    async function foreground(label,fn){\n      if(window.__cpOnlineCloudBusy){',
            '    async function foreground(label,fn){\n      await window.cpWebWaitAutosaveIdle?.();\n      if(window.__cpOnlineCloudBusy){',
        )
        js = replace_once(
            js, 'Another Online & Cloud operation is already running.',
            'Another Cloud sync operation is already running.',
        )
        js = replace_once(
            js, 'await appAlert(cloudErrorText(error),"Online & Cloud","error")',
            'await appAlert(cloudErrorText(error),"Cloud Sync","error")',
        )
        js = js.replace('Organizer Token is not connected.', 'Sign in with Google to synchronize with Cloud.')
        js = replace_once(
            js, '    window.cpCloudSyncAllLocal=syncAllLocal;',
            '    window.cpCloudSyncAllLocal=syncAllLocal;\n'
            '    window.cpWebBackupTournament=(name,savedTournament)=>syncTournamentByName(name,{quiet:true,allowPull:false,savedTournament});\n'
            '    window.cpCloudListRevisions=async id=>{const token=await getOrganizerToken();if(!token)throw new Error("Sign in with Google first.");return api.listRevisions(token,id);};\n'
            '    window.cpCloudRestoreRevision=restoreRevision;',
        )
        js = replace_once(
            js, '    window.ChessPublisherCloudSyncInternals=Object.freeze({',
            '    window.ChessPublisherCloudSyncInternals=Object.freeze({\n      hasUnconfirmedWebAutosave:meta=>webAutosaveAttempts.has(meta),sameWebTournamentContent,comparableWebLocalHash,',
        )
        js = replace_once(
            js,
            '''        if(typeof refreshEverything==="function")refreshEverything();
        const saved=typeof fileSaveTournament==="function"?await fileSaveTournament(true):false;''',
            '''        if(typeof refreshEverything==="function")cpWebRenderCloudTournament(refreshEverything);
        const saved=typeof fileSaveTournament==="function"?await fileSaveTournament(true):false;''',
        )
        cwa_inject_start = "    function injectUi(){"
        cwa_inject_end = "    window.ChessPublisherCloudSyncInternals=Object.freeze({"
        if js.count(cwa_inject_start) != 1 or js.count(cwa_inject_end) != 1:
            raise SystemExit("Unable to locate CloudWorkspaceAdapter.js injectUi() block.")
        c_start = js.index(cwa_inject_start)
        c_end = js.index(cwa_inject_end, c_start)
        js = js[:c_start] + """    function injectUi(){
      try{
        if(data?.preferences?.activeTab==="cloudWorkspace"||data?.preferences?.activeTab==="hub"){
          data.preferences.activeTab="main";
          if(typeof saveData==="function")saveData();
        }
      }catch(_){ }
      for(const selectorId of ["mainTournamentSelect","registrationTournamentSelect","pairingsTournamentSelect","chessResultsTournamentSelect","standingsTournamentSelect","scheduleTournamentSelect","exportTournamentSelect"]){
        document.getElementById(selectorId)?.addEventListener("change",()=>setTimeout(renderCurrent,0));
      }
      renderAccount();renderCurrent();
      log("Private Cloud sync ready.");
    }

""" + js[c_end:]
    if relative == "webview/CloudWorkspaceRedesign.js":
        js = replace_once(
            js, '    async function getToken(){',
            '    window.cpWebOnAuthCleared?.(()=>{tokenCache="";});\n    async function getToken(){',
        )
        # A player can be saved while Cloud fingerprints or history are being read.
        # Apply the decision only to the same tournament revision that was compared.
        js = replace_once(
            js, '    async function pullCloudToDesktop(){',
            '''    function assertWebSyncLocalCurrent(name,tournament,revision){
      if(currentName()!==name||currentTournament()!==tournament||cpStateRevision!==revision){
        throw new Error("The local tournament changed during Cloud sync. Your changes were preserved. Run SYNC again.");
      }
    }

    async function pullCloudToDesktop({canApply}={}){''',
        )
        js = replace_once(
            js,
            '      try{if(typeof refreshEverything==="function")refreshEverything();}catch(_){ }\n      if(typeof fileSaveTournament==="function"){',
            '      try{if(typeof refreshEverything==="function")cpWebRenderCloudTournament(refreshEverything);}catch(_){ }\n      if(typeof fileSaveTournament==="function"){',
        )
        js = replace_once(
            js,
            '''      const rt=remoteTournament(response);
      const localHash=await localFingerprint(name,t);
      const remoteHash=await remoteFingerprint(response);
      const base=await resolvedBase(token,meta,response,remoteRevision,remoteHash,name);''',
            '''      const rt=remoteTournament(response);
      const localStateRevision=cpStateRevision;
      const localHash=await localFingerprint(name,t);
      const remoteHash=await remoteFingerprint(response);
      const base=await resolvedBase(token,meta,response,remoteRevision,remoteHash,name);
      const comparedLocalHash=await core.comparableWebLocalHash(token,t,localHash,meta,base,response,remoteHash);
      if(canApply&&!canApply())return {ok:true,skipped:true};
      assertWebSyncLocalCurrent(name,t,localStateRevision);''',
        )
        js = replace_once(
            js,
            '''      const remote=response.tournament||{};
      const remoteRevision=Math.max(0,Number(remote.revision)||0);
      const localHash=await localFingerprint(name,t);
      const remoteHash=await remoteFingerprint(response);
      const base=await resolvedBase(token,meta,response,remoteRevision,remoteHash,name);''',
            '''      const remote=response.tournament||{};
      const remoteRevision=Math.max(0,Number(remote.revision)||0);
      const localStateRevision=cpStateRevision;
      const localHash=await localFingerprint(name,t);
      const remoteHash=await remoteFingerprint(response);
      const base=await resolvedBase(token,meta,response,remoteRevision,remoteHash,name);
      const comparedLocalHash=await core.comparableWebLocalHash(token,t,localHash,meta,base,response,remoteHash);
      if(canApply&&!canApply())return {ok:true,skipped:true};
      assertWebSyncLocalCurrent(name,t,localStateRevision);''',
        )
        js = js.replace(
            'assertWebSyncLocalCurrent(name,t,localStateRevision);\n      const decision=reconcileDecision({\n        localHash,',
            'assertWebSyncLocalCurrent(name,t,localStateRevision);\n      const decision=reconcileDecision({\n        localHash:comparedLocalHash,',
        )
        js = replace_once(
            js, '      if(merge&&Array.isArray(merge.conflicts)&&merge.conflicts.length===0){',
            '''      if(canApply&&!canApply())return {ok:true,skipped:true};
      assertWebSyncLocalCurrent(name,t,localStateRevision);
      if(merge&&Array.isArray(merge.conflicts)&&merge.conflicts.length===0){''',
        )
        js = replace_once(
            js,
            'async function commitLocalTournament(oldName,tournament,{baseRevision,baseFingerprint,remoteChecksum',
            'async function commitLocalTournament(oldName,tournament,{canApply,expectedContentFingerprint,rollbackOnSaveFailure,baseRevision,baseFingerprint,remoteChecksum',
        )
        js = replace_once(
            js,
            '''      if(oldName!==newName)delete data.tournaments[oldName];
      data.tournaments[newName]=clean;data.currentTournament=newName;
      try{if(typeof cpResetTournamentDocumentBinding==="function")cpResetTournamentDocumentBinding(newName,"cloud-directional-merge");}catch(_){ }
      try{if(typeof normalizeData==="function")normalizeData();}catch(_){ }''',
            '''      if(currentName()!==oldName)throw new Error("The active tournament changed during Cloud reconciliation. No data was overwritten.");
      const originalData=data;
      const beforePull=expectedContentFingerprint?JSON.stringify(data):"";
      if(beforePull||rollbackOnSaveFailure)data=JSON.parse(beforePull||JSON.stringify(data));
      if(oldName!==newName)delete data.tournaments[oldName];
      data.tournaments[newName]=clean;data.currentTournament=newName;
      if(beforePull){
        let normalizedData;
        try{
          if(typeof normalizeData==="function")normalizeData();
          normalizedData=data;
        }finally{data=originalData;}
        if(await localFingerprint(newName,normalizedData.tournaments[newName])!==expectedContentFingerprint&&
          !core.sameWebTournamentContent(normalizedData.tournaments[newName],tournament)){
          throw new Error("This Cloud snapshot changes during browser normalization. The local tournament and sync base were preserved.");
        }
        if(data!==originalData||JSON.stringify(data)!==beforePull){
          throw new Error("The local tournament changed during the pull. Retry SYNC.");
        }
        if(canApply&&!canApply())throw new Error("Finish the local edit before refreshing from Cloud.");
        data=normalizedData;
      }
      try{if(typeof cpResetTournamentDocumentBinding==="function")cpResetTournamentDocumentBinding(newName,"cloud-directional-merge");}catch(_){ }
      if(!beforePull){try{if(typeof normalizeData==="function")normalizeData();}catch(_){ }}''',
        )
        js = replace_once(
            js,
            'const clean=await commitLocalTournament(name,imported,{baseRevision:remoteRevision,baseFingerprint:remoteHash,',
            'const clean=await commitLocalTournament(name,imported,{canApply,expectedContentFingerprint:remoteHash,rollbackOnSaveFailure:true,baseRevision:remoteRevision,baseFingerprint:remoteHash,',
        )
        js = replace_once(
            js, 'const clean=await commitLocalTournament(name,merged,{\n          baseRevision:remoteRevision,',
            'const clean=await commitLocalTournament(name,merged,{\n          rollbackOnSaveFailure:true,\n          baseRevision:remoteRevision,',
        )
        js = replace_once(
            js,
            '        const saved=await fileSaveTournament(true);if(!saved)throw new Error("Merged/Pulled tournament could not be saved locally.");',
            '''        const candidate=data;
        if(expectedContentFingerprint&&!core.sameWebTournamentContent(candidate.tournaments[newName],tournament)){
          data=originalData;
          cpResetTournamentDocumentBinding(oldName,"cloud-pull-rollback");
          cpWebRenderCloudTournament(refreshEverything);
          throw new Error("This Cloud snapshot changes when displayed. The previous tournament was preserved.");
        }
        let save;
        if(expectedContentFingerprint){
          cpStateRevision++;
          // A validated pull is already in Cloud. Persist locally without
          // enqueueing it as a new browser upload.
          save=writePersistentState(false,true,{skipCloudAutosave:true});
        }else{
          save=fileSaveTournament(true);
        }
        const revision=cpStateRevision;
        let saved=false;
        try{saved=await save;}
        finally{
          if(!saved&&rollbackOnSaveFailure&&data===candidate&&cpStateRevision===revision){
            data=originalData;cpStateRevision++;stateDirty=true;
            cpResetTournamentDocumentBinding(oldName,"cloud-conflict-rollback");
            cpWebRenderCloudTournament(refreshEverything);
          }
        }
        if(!saved)throw new Error("Merged/Pulled tournament could not be saved locally.");
        if(expectedContentFingerprint)window.cpWebFinishTournamentPull?.(oldName,clean.cloud.internalId,baseRevision);''',
        )
        js = replace_once(
            js, 'if(confirmedLocalHash!==remoteHash)throw new Error("Pulled Cloud state was saved, but the durable Desktop tournament does not match the Cloud fingerprint.");',
            'if(confirmedLocalHash!==remoteHash&&!core.sameWebTournamentContent(clean,imported))throw new Error("Pulled Cloud state was saved, but the browser tournament does not match the Cloud fingerprint.");',
        )
        js = replace_once(
            js, 'persistMeta();renderStatus();return {ok:true,pulled:true,revision:remoteRevision};',
            'renderStatus();return {ok:true,pulled:true,revision:remoteRevision};',
        )
        js = replace_once(
            js, 'await commitLocalTournament(p.localName,clone(p.remote),{',
            'await commitLocalTournament(p.localName,clone(p.remote),{rollbackOnSaveFailure:true,',
        )
        js = replace_once(
            js, 'await commitLocalTournament(p.localName,merged,{baseRevision:p.remoteRevision,',
            'await commitLocalTournament(p.localName,merged,{rollbackOnSaveFailure:true,baseRevision:p.remoteRevision,',
        )
        js = replace_once(
            js,
            '    async function resolveMissingBaseWholeTournament(side){\n      const p=pendingConflict;if(!p)throw new Error("No synchronization conflict is pending.");',
            '''    function webConflictReviewContent(tournament){
      const content=core.tournamentContentForFingerprint(tournament);
      // The background checker can refresh its derived report during review.
      // Its signature is checked against the tournament when the report is used.
      delete content.pairings?.engine?.lastTieBreakChecker;
      return content;
    }

    function assertWebConflictReviewCurrent(conflict){
      const current=currentTournament(), reviewed=conflict.local;
      if(pendingConflict?.remoteRevision!==conflict.remoteRevision||pendingConflict?.remoteHash!==conflict.remoteHash||
        !current||currentName()!==conflict.localName||
        current.cloud?.internalId!==reviewed?.cloud?.internalId||
        current.cloud?.cloudTournamentId!==reviewed?.cloud?.cloudTournamentId||
        current.cloud?.baseRevision!==reviewed?.cloud?.baseRevision||
        !equal(webConflictReviewContent(current),webConflictReviewContent(reviewed))){
        throw new Error("The local tournament changed while you were reviewing the conflict. Run SYNC again to review the latest version.");
      }
    }

    async function resolveMissingBaseWholeTournament(side,p=pendingConflict){
      if(!p)throw new Error("No synchronization conflict is pending.");
      assertWebConflictReviewCurrent(p);''',
        )
        js = replace_once(
            js,
            '''    async function saveResolvedConflict(choices){
      if(!pendingConflict)throw new Error("No synchronization conflict is pending.");
      const p=pendingConflict;if(!p.base)throw new Error("The base revision is unavailable; automatic field-level merge cannot be completed safely.");''',
            '''    async function saveResolvedConflict(choices,p){
      assertWebConflictReviewCurrent(p);
      if(!p.base)throw new Error("The base revision is unavailable; automatic field-level merge cannot be completed safely.");''',
        )
        js = replace_once(
            js,
            '    function openConflictDialog(){\n      if(!pendingConflict)return;\n      const merge=pendingConflict.merge;',
            '    function openConflictDialog(){\n      const reviewed=pendingConflict;if(!reviewed)return;\n      const merge=reviewed.merge;',
        )
        js = replace_once(
            js, '      const resolve=document.getElementById("cloudResolveConflictBtn");if(resolve)resolve.hidden=state!=="CONFLICT";\n      try{renderSimpleCloudControls();}catch(_){ }\n    }',
            '      const resolve=document.getElementById("cloudResolveConflictBtn");if(resolve)resolve.hidden=state!=="CONFLICT";\n      try{renderSimpleCloudControls();}catch(_){ }\n      try{document.dispatchEvent(new CustomEvent("cp:cloud-status-updated",{detail:{state,message:currentStatus.message,friendlyMessage:simpleCloudMessage(),remoteRevision:currentStatus.remoteRevision}}));}catch(_){ }\n    }',
        )
        js = replace_once(
            js, '          try{await resolveMissingBaseWholeTournament(side);overlay.remove();}',
            '          try{await window.cpWebResolveCloudConflict(()=>resolveMissingBaseWholeTournament(side,reviewed));overlay.remove();}',
        )
        js = replace_once(
            js, 'if(btn.dataset.action==="save"){btn.disabled=true;try{await saveResolvedConflict(choices);overlay.remove();}',
            'if(btn.dataset.action==="save"){btn.disabled=true;try{await window.cpWebResolveCloudConflict(()=>saveResolvedConflict(choices,reviewed));overlay.remove();}',
        )
        js = js.replace('Organizer Token is not connected.', 'Sign in with Google to synchronize with Cloud.')
        # Background reception may report a real conflict but must not interrupt
        # arbitration with the legacy Desktop conflict modal. Explicit review
        # continues to use the unchanged resolver.
        js = replace_once(
            js, '    async function syncCurrent(){',
            '''    async function syncCurrent({quietConflict=false,canApply}={}){
      if(canApply&&!canApply())return {ok:true,skipped:true};''',
        )
        js = replace_once(
            js,
            '      const prepared=await prepareRemoteForPush(token,name,t,{unified:true});const meta=prepared.meta;',
            '      const meta=canApply?metaOf(t):(await prepareRemoteForPush(token,name,t,{unified:true})).meta;',
        )
        js = replace_once(
            js, '      if(!response?.snapshot){\n        return pushDesktopToCloud({unified:true});',
            '''      if(!response?.snapshot){
        if(canApply)throw new Error("The confirmed Cloud snapshot is temporarily unavailable.");
        return pushDesktopToCloud({unified:true});''',
        )
        js = js.replace('const pulled=await pullCloudToDesktop();', 'const pulled=await pullCloudToDesktop({canApply});')
        js = replace_once(js, 'if(pulled?.conflict){try{openConflictDialog();}', 'if(pulled?.conflict){try{if(!quietConflict)openConflictDialog();}')
        # Resolve only well-defined Web metadata and safe pre-round roster
        # additions. Never relax the shared schema-7 fingerprint or engines.
        js = replace_once(
            js, '    function mergeThreeWay(base,local,remote,path=[]){',
            '''    function mergeWebRootMetadata(base,local,remote){
      if(!base||!local||!remote||typeof base!=="object"||typeof local!=="object"||typeof remote!=="object")return [local,remote];
      local=clone(local);remote=clone(remote);
      const b=base.chessResults,l=local.chessResults,r=remote.chessResults;
      // Publication identity is not mergeable metadata. A reset/new TNR,
      // changed credentials or different assignment must remain reviewable.
      const identity=c=>[c?.key,c?.createdAt,c?.clientId,c?.mode,c?.federation,c?.sourceId,c?.creatorId].map(text);
      if(b&&l&&r&&text(b.key)&&text(b.createdAt)&&equal(identity(b),identity(l))&&equal(identity(b),identity(r))){
        const validCount=x=>Number.isSafeInteger(x)&&x>=0;
        if([b.publishCount,l.publishCount,r.publishCount].every(validCount)&&l.publishCount>=b.publishCount&&r.publishCount>=b.publishCount){
          l.publishCount=r.publishCount=Math.max(l.publishCount,r.publishCount);
        }
        const stamp=x=>x===""?0:Date.parse(x);
        const times=[b.lastUpload,l.lastUpload,r.lastUpload].map(stamp);
        if(times.every(Number.isFinite)&&times[1]>=times[0]&&times[2]>=times[0]){
          l.lastUpload=r.lastUpload=times[1]>=times[2]?l.lastUpload:r.lastUpload;
        }
        const validLog=x=>x===undefined||Array.isArray(x)&&x.every(e=>e&&typeof e.at==="string"&&typeof e.type==="string"&&typeof e.message==="string");
        if([b.activityLog,l.activityLog,r.activityLog].every(validLog)){
          const entries=new Map();
          for(const e of [...(b.activityLog||[]),...(l.activityLog||[]),...(r.activityLog||[])])entries.set(stable(e),e);
          const log=[...entries.values()].sort((a,b)=>text(a.at).localeCompare(text(b.at))||stable(a).localeCompare(stable(b))).slice(-120);
          l.activityLog=clone(log);r.activityLog=clone(log);
        }
      }
      const preSwiss=t=>/swiss/i.test(text(t?.settings?.tournamentFormat))&&
        !t?.pairings?.engine?.firstRoundRegistrationLocked&&
        !Object.values(t?.pairings?.liveBoards||{}).some(boards=>Array.isArray(boards)&&boards.length);
      const beforeRoundOne=[base,local,remote].every(preSwiss);
      let mergedRoster=false;
      if(beforeRoundOne&&Array.isArray(base.players)&&Array.isArray(local.players)&&Array.isArray(remote.players)){
        const bk=stableArrayKeys(base.players,["players"]),lk=stableArrayKeys(local.players,["players"]),rk=stableArrayKeys(remote.players,["players"]);
        // Only additive edits, with unchanged order of all original players.
        // Never guess about removals, TPN collisions, or historical rosters.
        if(bk&&lk&&rk&&lk.length>=bk.length&&rk.length>=bk.length&&
          equal(lk.filter(k=>bk.includes(k)),bk)&&equal(rk.filter(k=>bk.includes(k)),bk)&&
          !equal(lk,rk)){
          const lm=new Map(lk.map((k,i)=>[k,local.players[i]])),rm=new Map(rk.map((k,i)=>[k,remote.players[i]]));
          const out=[];let safe=true;
          for(let i=0;i<bk.length;i++){
            const result=mergeThreeWay(base.players[i],lm.get(bk[i]),rm.get(bk[i]),["players",String(i)]);
            if(result.conflicts.length){safe=false;break;}out.push(result.value);
          }
          for(const k of [...new Set([...lk,...rk])].filter(k=>!bk.includes(k))){
            if(lm.has(k)&&rm.has(k)&&!equal(lm.get(k),rm.get(k))){safe=false;break;}
            out.push(clone(lm.get(k)||rm.get(k)));
          }
          const uniquePositive=values=>{const used=values.map(Number).filter(n=>Number.isSafeInteger(n)&&n>0);return new Set(used).size===used.length;};
          if(safe&&uniquePositive(out.map(p=>p.fideId))&&uniquePositive(out.map(p=>p.pairingNumber||p.pairingNo))){
            local.players=clone(out);remote.players=clone(out);mergedRoster=true;
          }
        }
      }
      const be=base.pairings?.engine,le=local.pairings?.engine,re=remote.pairings?.engine;
      if(be&&le&&re){
        const field="firstRoundRegistrationSyncedSignature";
        // Never invent an attestation that a merged registration was already
        // synchronized. Invalidate the cached signature and let existing
        // registration/resort gates recompute it.
        if(mergedRoster||(!equal(le[field],re[field])&&!equal(le[field],be[field])&&!equal(re[field],be[field]))){
          le[field]=re[field]="";
          if(beforeRoundOne)le.firstRoundRegistrationNeedsResort=re.firstRoundRegistrationNeedsResort=true;
        }
      }
      return [local,remote];
    }
    function mergeThreeWay(base,local,remote,path=[]){
      if(path.length===0)[local,remote]=mergeWebRootMetadata(base,local,remote);''',
        )
        cwr_install_start = "    function installUi(){"
        cwr_install_end = "    const oldOpen=window.cpCloudWorkspaceOpen;"
        if js.count(cwr_install_start) != 1 or js.count(cwr_install_end) != 1:
            raise SystemExit("Unable to locate CloudWorkspaceRedesign.js installUi() block.")
        r_start = js.index(cwr_install_start)
        r_end = js.index(cwr_install_end, r_start)
        js = js[:r_start] + """    function installUi(){
      for(const selectorId of ["mainTournamentSelect","registrationTournamentSelect","pairingsTournamentSelect","chessResultsTournamentSelect","standingsTournamentSelect","scheduleTournamentSelect","exportTournamentSelect"]){
        const selector=document.getElementById(selectorId);
        if(selector&&!selector.__cpIronCloudRender){
          selector.__cpIronCloudRender=true;
          selector.addEventListener("change",()=>setTimeout(renderSimpleCloudControls,0));
        }
      }
      renderSimpleCloudControls();
      return true;
    }

""" + js[r_end:]
        js = replace_once(
            js, '    window.cpCloudSyncCurrent=syncCurrent;',
            '    window.cpCloudSyncCurrent=syncCurrent;\n'
            '    window.cpCloudSyncUnifiedNow=()=>(window.cpWebRunCloudExclusive?window.cpWebRunCloudExclusive(()=>syncCurrentFromList()):syncCurrentFromList());\n'
            '    window.cpCloudOpenRowSafely=id=>(window.cpWebRunCloudExclusive?window.cpWebRunCloudExclusive(()=>openCloudRowSafely(id)):openCloudRowSafely(id));\n'
            '    window.cpCloudGetStatus=()=>({...currentStatus,friendlyMessage:simpleCloudMessage()});\n'
            '''    // Web-only automatic inbound reconciliation; never changes the pinned Desktop source.
    window.cpWebProbeRemoteRevision=async({allowPaused=false}={})=>{
      const name=currentName(),t=currentTournament(),id=text(t?.cloud?.cloudTournamentId);
      if(!name||!t||!id||(!allowPaused&&!window.cpWebAutoSaveSyncEnabled()))return null;
      const token=await getToken();if(!token)return null;
      const response=await api.getTournament(token,id);
      if(currentName()!==name||currentTournament()!==t||text(t?.cloud?.cloudTournamentId)!==id)return null;
      const revision=Number(response?.tournament?.revision);
      if(response?.ok!==true||text(response.tournament?.id)!==id||!Number.isSafeInteger(revision)||revision<0){
        throw new Error("Cloud did not confirm the tournament revision.");
      }
      const baseRevision=Math.max(0,Number(t.cloud.baseRevision)||0);
      if(revision<=baseRevision)return null;
      return {id,name,revision};
    };
    function canReceiveWebTournament(ticket,t,allowPaused=false){
      return window.cpDesktopWebAllowed&&(allowPaused||window.cpWebAutoSaveSyncEnabled())&&
        navigator.onLine&&document.visibilityState==="visible"&&
        currentName()===ticket.name&&currentTournament()===t&&text(t?.cloud?.cloudTournamentId)===ticket.id&&
        !(typeof cpHasOpenTournamentScopedModal==="function"&&cpHasOpenTournamentScopedModal())&&
        !(typeof cpTournamentScopedOperationBusy!=="undefined"&&cpTournamentScopedOperationBusy>0)&&
        !(typeof chessResultsActionBusy!=="undefined"&&chessResultsActionBusy)&&
        !(typeof manualPairingMode!=="undefined"&&manualPairingMode)&&
        !window.cpWebHasFocusedTournamentEdit?.();
    }
    // The guest Worker writes the canonical board.result value, not a fully
    // normalized browser document. A clean local common base can receive that
    // exact delta without running the unrelated whole-document normalizer.
    // The full portable fingerprint must still match before any local mutation.
    async function receiveCanonicalBoardResults(ticket){
      await (typeof cpFlushPersistence==="function"?cpFlushPersistence():Promise.resolve());
      const name=currentName(),t=currentTournament();
      const safe=()=>canReceiveWebTournament(ticket,t);
      if(!t||!safe())return {ok:true,skipped:true};
      const before=JSON.stringify(t),baseRevision=Number(t.cloud.baseRevision)||0;
      const baseHash=core.storedBaseFingerprint(t.cloud);
      if(!baseHash||baseRevision<1)return null;
      const localHash=await localFingerprint(name,t);
      const token=await getToken();if(!token)return {ok:true,skipped:true};
      // Independent local edits are allowed only after proving the immutable
      // common revision against the stored schema-7 fingerprint.
      const base=localHash===baseHash?clone(t):await baseTournament(token,t.cloud,baseRevision);
      if(!base||await localFingerprint(name,base)!==baseHash||
        text(base.cloud?.internalId)!==text(t.cloud.internalId))return null;
      const response=await api.getCurrentSnapshot(token,ticket.id),remote=response?.tournament||{};
      const revision=Number(remote.revision);
      if(!safe()||JSON.stringify(t)!==before)return {ok:true,skipped:true};
      if(!Number.isInteger(revision)||revision<ticket.revision||revision<=baseRevision||
        text(remote.id)!==ticket.id||!response?.snapshot)return {ok:true,skipped:true};
      const rt=remoteTournament(response);
      if(rt.name!==name||text(rt.tournament?.cloud?.internalId)!==text(t.cloud.internalId))return null;
      const candidate=clone(t),remoteProof=clone(base),allowed=new Set(["1 - 0","½ - ½","0 - 1","1F - 0F","0F - 1F","0F - 0F","-"]);
      const admin=new Set(["PAB","REQUESTED_BYE","ZERO_POINT_BYE","UNPAIRED","ABSENT","WITHDRAWN"]);
      let changed=0;
      for(const [round,remoteBoards] of Object.entries(rt.tournament?.pairings?.liveBoards||{})){
        const baseBoards=remoteProof.pairings?.liveBoards?.[round],localBoards=candidate.pairings?.liveBoards?.[round];
        if(!Array.isArray(remoteBoards)||!Array.isArray(baseBoards)||remoteBoards.length!==baseBoards.length)return null;
        const sameBoard=(a,b)=>a&&b&&Number(a.board)===Number(b.board)&&text(a.whiteKey)===text(b.whiteKey)&&text(a.blackKey)===text(b.blackKey);
        for(let i=0;i<remoteBoards.length;i++){
          const rb=remoteBoards[i],bb=baseBoards[i];
          if(!sameBoard(rb,bb))return null;
          if(rb.result===bb.result)continue;
          const matches=Array.isArray(localBoards)?localBoards.filter(lb=>sameBoard(rb,lb)):[];
          if(matches.length!==1)return null;
          const lb=matches[0];
          if(!Number.isInteger(Number(rb.board))||Number(rb.board)<1||!text(rb.whiteKey)||!text(rb.blackKey)||
            admin.has(text(lb.entryType))||candidate.pairings?.finalizedRounds?.[round]||base.pairings?.finalizedRounds?.[round]||
            lb.adjourned||lb.cpUnusualResult||bb.adjourned||bb.cpUnusualResult||!allowed.has(rb.result))return null;
          // Different answers to the same board are a real collision. Do not
          // overwrite either score or a locally changed board definition.
          const withoutResult=b=>{const c=clone(b);delete c.result;return c;};
          if(!equal(withoutResult(lb),withoutResult(bb))||
            (lb.result!==bb.result&&lb.result!==rb.result))return null;
          bb.result=rb.result;lb.result=rb.result;changed++;
        }
      }
      if(!changed)return null;
      const remoteHash=await remoteFingerprint(response);
      if(await localFingerprint(name,remoteProof)!==remoteHash)return null;
      const mergedHash=await localFingerprint(name,candidate);
      const localChanges=mergedHash!==remoteHash;
      if(!safe()||JSON.stringify(t)!==before)return {ok:true,skipped:true};
      if(typeof writePersistentState!=="function")throw new Error("Local Web checkpoint is unavailable.");
      core.updateSyncBase(candidate.cloud,{revision,contentHash:remoteHash,checksum:remote.checksum,updatedAt:remote.updatedAt});
      candidate.cloud.lastPullAt=new Date().toISOString();
      candidate.cloud.remoteRevision=revision;
      candidate.cloud.directionalStatus=localChanges?"LOCAL_CHANGES":"IN_SYNC";
      const committed=JSON.stringify(candidate);
      data.tournaments[name]=candidate;
      cpStateRevision++;stateDirty=true;
      let saved=false;
      try{saved=await writePersistentState(false,true,{skipCloudAutosave:true});}
      finally{
        if(!saved&&data.tournaments[name]===candidate){
          if(JSON.stringify(candidate)===committed)data.tournaments[name]=t;
          else core.restoreCommonBase(candidate.cloud,core.captureCommonBase(t.cloud));
          cpStateRevision++;stateDirty=true;
        }
      }
      if(!saved)throw new Error("Incoming scores could not be saved locally. The previous base remains protected.");
      if(currentName()===name&&currentTournament()===candidate){
        try{renderLivePairings(true);}catch(error){console.warn("Incoming score pairings refresh:",error);}
        try{cpWebRenderCloudTournament(refreshFinalStandings);}catch(error){console.warn("Incoming score standings refresh:",error);}
        try{updateGacruxPanel();}catch(error){console.warn("Incoming score controls refresh:",error);}
        try{resetFinalStandingsPromptIfNeeded();}catch(_){}
        try{window.scheduleTieBreakCheckerAutoCheck?.(250);}catch(_){}
        markStatus(localChanges?"LOCAL_CHANGES":"IN_SYNC",`Received ${changed} arbiter result change(s) · Cloud revision r${revision}`,{remoteRevision:revision});
      }
      return {ok:true,received:changed,revision,resultOnly:true,localChanges,savedTournament:JSON.parse(committed)};
    }
    window.cpWebReceiveRemoteRevision=async(ticket,{pullOnly=false}={})=>{
      const t=currentTournament();
      const canApply=()=>canReceiveWebTournament(ticket,t,pullOnly);
      if(!t||!canApply())return {ok:true,skipped:true};
      if(Math.max(0,Number(t.cloud?.baseRevision)||0)>=ticket.revision)return {ok:true,skipped:true};
      if(pullOnly)return pullCloudToDesktop({canApply});
      const received=await receiveCanonicalBoardResults(ticket);
      if(received)return received;
      if(currentTournament()!==t||currentName()!==ticket.name||!window.cpWebAutoSaveSyncEnabled())return {ok:true,skipped:true};
      return syncCurrent({quietConflict:true,canApply});
    };''',
        )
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

# The pinned catalogues already follow TEC VCL4THP.13 Q199 (Swiss) and Q104
# (Round Robin). Use both for selection and validation, preserving stored names.
html = replace_once(
    html,
    """const originalPopulateTB=window.populateTieBreakMenus;if(typeof originalPopulateTB==='function')window.populateTieBreakMenus=function(){originalPopulateTB();if(!isRoundRobinTournament(t()))return;for(const id of ['tieBreakAddSelect','standingsTieBreakSelect']){const sel=document.getElementById(id);if(!sel)continue;const have=new Set([...sel.options].map(o=>o.value));for(const name of RR_TB){if(have.has(name))continue;const o=document.createElement('option');o.value=name;o.textContent=name;sel.appendChild(o);}}};""",
    """const originalCatalog=window.getTieBreakCatalogForTournament;
window.getTieBreakCatalogForTournament=function(tournament=getCurrentTournament()){
  const existing=originalCatalog(tournament);
  if(!isRoundRobinTournament(tournament)) return existing;
  const allowed=existing.filter(tie=>!/(?:Buchholz|\\b(?:BH|FB|AOB)\\b)/i.test(tie));
  return [...new Set([...RR_TB,...allowed])];
};""",
)
html = replace_once(
    html,
    """    // Group base FIDE criteria, FIDE modifier variants and additional criteria.
    // Repeated bracketed numbers are compatibility/reference numbers, not unique
    // formula IDs. The option value stays the existing internal canonical name.
    const groups=new Map();
    for(const v of available){
      const family=tieBreakFamilyLabel(v);""",
    """    const checklist=isRoundRobinTournament()?window.cpBeta44?.RR_TB:window.cpBeta46?.catalog;
    const groups=new Map();
    for(const v of available){
      const family=checklist?.includes(v)?"TEC verification checklist":"Additional criteria";""",
)
html = replace_once(
    html,
    """  if(help){
    help.innerHTML=isRoundRobinFormat()
      ? "<b>Round Robin:</b> supported FIDE criteria are shown in the Article 5 alphabetical order. The number in [brackets] is a compatibility/reference number used by tournament-file and Chess-Results mappings, not a unique formula ID. Buchholz/AOB are hidden. Forfeits follow FIDE Article 15.2; Koya is RR-only."
      : "<b>Swiss / FIDE Dutch:</b> supported FIDE criteria are shown in the Article 5 alphabetical order, with modifier variants under Article 14 and non-Article-5 entries under Additional criteria. The number in [brackets] is a compatibility/reference number used by tournament-file and Chess-Results mappings, not a unique formula ID. Buchholz/SB use Articles 14–16; Koya is not offered in Swiss.";
  }""",
    """  if(help){
    const question=isRoundRobinTournament()?"Q104":"Q199";
    help.textContent="The menu follows TEC verification checklist "+question+". Set the tournament's ranking order in the priority list.";
  }""",
)

# Apply the Round Robin Article 15.2 encounter rules once, using the same
# standings rows for standard and modified Sonneborn-Berger and Koya.
html = replace_once(
    html,
    """  const cycles=Math.max(1,Math.round((Number(totalRounds)||roundsPerCycle)/roundsPerCycle));
  const gamesPerPlayer=(playerCount-1)*cycles;
  const koyaOpt=getTieBreakOptions("Koya System (KS) [87]");
  const koyaThreshold=gamesPerPlayer*(Number(koyaOpt.koyaLimitPercent)||50)/100;""",
    """  const announcedRounds=Number(getCurrentTournament()?.settings?.rounds)||roundsPerCycle;
  const cycles=Math.max(1,Math.round(announcedRounds/roundsPerCycle));
  const gamesPerPlayer=(playerCount-1)*cycles;
  const koyaOpt=getTieBreakOptions("Koya System (KS) [87]");
  const koyaThreshold=gamesPerPlayer*koyaOpt.koyaLimitPercent/100;""",
)
html = replace_once(
    html,
    """    p.sonneborn=regularEncounters.reduce((sum,g)=>{
      const opponent=byId.get(g.opp);
      return sum+(Number(opponent?.score)||0)*fidePointsFromRound(g);
    },0);
    p.sonnebornCut1=p.sonneborn; // RR menu exposes standard SB only.

    // Rating-based ARO/TPR/PTP/APRO/APPO are calculated centrally by
    // calculateNumberedTieBreakData() using the FIDE 2026 performance rules.

    p.koya=regularEncounters.reduce((sum,g)=>{
      const opponent=byId.get(g.opp);
      if(!opponent || (Number(opponent.score)||0)+1e-9<koyaThreshold) return sum;
      return sum+fidePointsFromRound(g);
    },0);""",
    """    const sbElements=regularEncounters.map(game=>{
      const opponentScore=Number(byId.get(game.opp).score)||0;
      return {sb:opponentScore*fidePointsFromRound(game),sbSignificanceScore:opponentScore,vur:false};
    });
    p.sonneborn=sonnebornVariable2026(sbElements);
    p.sonnebornCut1=sonnebornVariable2026(sbElements,0,1);
    p.sonnebornCut2=sonnebornVariable2026(sbElements,0,2);
    p.roundRobinSonnebornElements=sbElements;

    const koyaAt=threshold=>regularEncounters.reduce((sum,game)=>{
      return Number(byId.get(game.opp).score)+1e-9>=threshold?sum+fidePointsFromRound(game):sum;
    },0);
    p.koya=koyaAt(koyaThreshold);
    p.koyaByLimit=Object.fromEntries([1,2,-1,-2].map(limit=>[limit,koyaAt(gamesPerPlayer/2+limit/2)]));
    p.standardPoints=cpStandardTieBreakPoints(p,byId,totalRounds);""",
)
html = replace_once(
    html,
    '    let rrBlackGames=(p.colors||[]).filter(c=>c==="b").length;',
    '    let rrBlackGames=otbGames.filter(game=>game.color==="b").length;',
)
html = replace_once(
    html,
    """function rrState(){const state=originalTournamentState?originalTournamentState():tournamentState();return {state,byId:new Map((state.rows||[]).map(x=>[Number(x.id),x]))};}
function rrSbContrib(player){const {byId}=rrState();const vals=[];for(const g of player?.rounds||[]){if(!g||!g.played||!g.opp)continue;const opp=byId.get(Number(g.opp));if(!opp)continue;vals.push((Number(fidePointsFromRound(g))||0)*(Number(opp.score)||0));}return vals;}
function rrKoya(player,delta){const {byId}=rrState();const max=Number(getCurrentTournament()?.settings?.rounds)||1;const threshold=(max/2)+delta;let score=0;for(const g of player?.rounds||[]){if(!g||!g.played||!g.opp)continue;const opp=byId.get(Number(g.opp));if(opp&&Number(opp.score)>=threshold)score+=Number(fidePointsFromRound(g))||0;}return score;}
const originalStandingValue=window.standingTieBreakValue;if(typeof originalStandingValue==='function')window.standingTieBreakValue=function(player,tie){const s=String(tie||'');if(!isRoundRobinTournament(t()))return originalStandingValue(player,tie);if(s==='Standard Points (STD)')return Number(player.score)||0;if(s==='Rating (RTNG)')return Number(player.rating)||0;if(s==='Reverse Rating (RTNG/R)')return -(Number(player.rating)||0);if(s==='Tournament Pairing Number (TPN)')return -(Number(player.id)||0);if(s==='Reverse Tournament Pairing Number (TPN/R)')return Number(player.id)||0;if(s.includes('Sonneborn-Berger Cut-2')){const a=rrSbContrib(player).sort((x,y)=>x-y);return a.slice(Math.min(2,a.length)).reduce((x,y)=>x+y,0);}if(s.includes('Koya System (KS/L1)'))return rrKoya(player,.5);if(s.includes('Koya System (KS/L2)'))return rrKoya(player,1);if(s.includes('Koya System (KS/L-1)'))return rrKoya(player,-.5);if(s.includes('Koya System (KS/L-2)'))return rrKoya(player,-1);return originalStandingValue(player,tie);};""",
    r"""const originalStandingValue=window.standingTieBreakValue;
window.standingTieBreakValue=function(player,tie){
  if(isRoundRobinTournament(t())){
    const text=String(tie||"");
    const limit=text.match(/^Koya System \(KS\/L(-?[12])\)$/);
    if(limit) return player.koyaByLimit?.[limit[1]]??0;
    if(text==="Standard Points (STD)") return player.standardPoints??0;
    if(text==="Tournament Pairing Number (TPN)") return -player.id;
    if(text==="Reverse Tournament Pairing Number (TPN/R)") return player.id;
    if(text==="Sonneborn-Berger Cut-2 (SB-C2) [85]") return player.sonnebornCut2??0;
  }
  return originalStandingValue(player,tie);
};""",
)
html = replace_once(
    html,
    '    const elements=opt.countForfeits?(player.fide2026ElementsForfeits||[]):(player.fide2026ElementsStandard||player.fide2026Elements||[]);\n    return sonnebornVariable2026(elements,mod.strongest,mod.weakest);',
    '    const elements=player.roundRobinSonnebornElements||(opt.countForfeits?(player.fide2026ElementsForfeits||[]):(player.fide2026ElementsStandard||player.fide2026Elements||[]));\n    return sonnebornVariable2026(elements,mod.strongest,mod.weakest);',
)

html = replace_once(
    html,
    'function calculateRoundRobinTieBreakOverrides(players,byId,totalRounds){',
    """function cpStandardTieBreakPoints(player,byId,totalRounds){
  return (player.rounds||[]).slice(0,totalRounds).reduce((sum,game,index)=>{
    if(!game) return sum;
    const points=fidePointsFromRound(game);
    const opponent=byId.get(game.opp)?.rounds?.[index];
    const benchmark=opponent&&!isForfeitLossRound(game)?fidePointsFromRound(opponent):0.5;
    return sum+(points>benchmark?1:points===benchmark?0.5:0);
  },0);
}

function calculateRoundRobinTieBreakOverrides(players,byId,totalRounds){""",
)
html = replace_once(
    html,
    """function standardPoints(p,byId,totalRounds){let s=0;for(let i=0;i<Math.min(Number(totalRounds)||0,p.rounds?.length||0);i++){const g=p.rounds?.[i];if(!g)continue;const mine=pts(g);let theirs=.5;if(g.opp&&byId.has(g.opp)){const og=byId.get(g.opp)?.rounds?.[i];theirs=og?pts(og):.5;}s+=mine>theirs+1e-9?1:mine<theirs-1e-9?0:.5;}return s;}""",
    "const standardPoints=cpStandardTieBreakPoints;",
)
html = replace_once(html, "const pr=progressiveValues(p,totalRounds);", "const pr=progressiveValues(p,Math.min(totalRounds,getCompletedRounds()));")
html = replace_once(html, "if(d==='PS')return Number(player.cp46Ps)||Number(player.progressive)||0;", "if(d==='PS')return player.cp46Ps??player.progressive??0;")
html = replace_once(
    html,
    "if(d==='SB/C2')return Number(player.cp46SbC2)||0;",
    """if(d==='SB/C2'&&isSwiss(getCurrentTournament())){
  const elements=getTieBreakOptions(tie).countForfeits?player.fide2026ElementsForfeits:player.fide2026ElementsStandard;
  return sonnebornVariable2026(elements||[],0,2);
}""",
)
html = replace_once(
    html,
    "p.cp46SbC2=typeof sonnebornVariable2026==='function'?sonnebornVariable2026(p.fide2026ElementsStandard||p.fide2026Elements||[],0,2):0;",
    "",
)

html = replace_once(
    html,
    """ const clone=JSON.parse(JSON.stringify(players||[])); const last=Math.max(0,(Number(totalRounds)||1)-1);
 for(const p of clone){const g=p.rounds?.[last];if(g&&g.opp){g.points=.5;g.result='=';g.played=true;g.kind='played';}}""",
    """ const clone=structuredClone(players);
 const tournament=getCurrentTournament();
 const finalRound=Number(tournament?.settings?.rounds);
 if(finalRound>0&&finalRound<=totalRounds){
   const maps={byKey:new Map(),byNumber:new Map(clone.map(player=>[player.id,player]))};
   for(const player of clone){
     if(player.key) maps.byKey.set(player.key,player);
     if(player.sourcePlayer){
       for(const alias of cpTRFPlayerKeyAliases(player.sourcePlayer,player.sourceIndex)) maps.byKey.set(String(alias),player);
     }
   }
   const draw=(player,opponent,color)=>{
     const last=finalRound-1;
     player.score+=0.5-pts(player.rounds[last]);
     player.rounds[last]={opp:opponent.id,color,points:0.5,result:"=",played:true,kind:"played"};
   };
   for(const board of tournament.pairings?.liveBoards?.[String(finalRound)]||[]){
     const white=cpTRFResolveBoardPlayer(board.whiteKey,maps);
     const black=cpTRFResolveBoardPlayer(board.blackKey,maps);
     if(!white||!black) continue;
     draw(white,black,"w");
     draw(black,white,"b");
   }
 }""",
)
html = replace_once(
    html,
    "p.cp46Fb=Number(fp.buchholz)||0;p.cp46FbC1=Number(fp.buchholzCut1)||0;p.cp46FbC2=Number(fp.buchholzCut2)||0;p.cp46FbM1=Number(fp.buchholzMedian1)||0;p.cp46FbM2=Number(fp.buchholzMedian2)||0;",
    "p.foreBuchholzElements=fp.fide2026ElementsStandard||[];p.foreBuchholzForfeitElements=fp.fide2026ElementsForfeits||[];",
)
html = replace_once(
    html,
    "opponents.map(o=>Number(fore.get(o.id)?.buchholz)||0)",
    "opponents.map(o=>buchholzVariable2026(fore.get(o.id)?.fide2026ElementsStandard||[]))",
)
html = replace_once(
    html,
    "if(d==='FB')return Number(player.cp46Fb)||0;if(d==='FB/C1')return Number(player.cp46FbC1)||0;if(d==='FB/C2')return Number(player.cp46FbC2)||0;if(d==='FB/M1')return Number(player.cp46FbM1)||0;if(d==='FB/M2')return Number(player.cp46FbM2)||0;",
    """if(d==='FB'||d.startsWith('FB/')){
  const mod=tieBreakModifierInfo(tie);
  const elements=getTieBreakOptions(tie).countForfeits?player.foreBuchholzForfeitElements:player.foreBuchholzElements;
  return buchholzVariable2026(elements||[],mod.strongest,mod.weakest);
}""",
)

html = replace_once(
    html,
    '  else if(text.includes("SB-C1")) weakest=1;',
    r"""  else {
    const fixed=text.match(/\((?:SB[-/]|FB\/|ARO\/|PS\/)([CM])([12])\)/);
    if(fixed){
      weakest=Number(fixed[2]);
      if(fixed[1]==="M") strongest=weakest;
    }
  }""",
)
html = replace_once(
    html,
    '  return [11,68,76,80,81,84,85,87,88].includes(tieBreakId(tie));',
    r'  return /\(RTNG(?:\/R)?\)/.test(tie)||[11,68,76,80,81,84,85,87,88].includes(tieBreakId(tie));',
)
html = replace_once(html, "  if(save) save.disabled=false;\n\n  if(id===68){", "  if(save) save.disabled=false;\n  body.innerHTML='';\n\n  if(id===68){")
html = replace_once(html, "  }else if(id===80){\n    const hasCustomCuts", "  }else if(id===80 && !/\\(RTNG(?:\\/R)?\\)/.test(tie)){\n    const hasCustomCuts")
html = replace_once(
    html,
    '        <b>Modifier</b><span>None</span>\n        <b>Unrated opponent</b>',
    '        <b>Modifier</b><span>${mod.strongest?\x60Median-${mod.weakest}\x60:mod.weakest?\x60Cut-${mod.weakest}\x60:"None"}</span>\n        <b>Unrated opponent</b>',
)
html = replace_once(
    html,
    '      <details style="margin-top:10px" ${hasCustomCuts?"open":""}>',
    '      <details style="margin-top:10px" ${mod.weakest?"hidden":hasCustomCuts?"open":""}>',
)
html = replace_once(html, '    const forced=rr;\n    body.innerHTML=', r'    const forced=rr||/\(DE\/P\)/.test(tie);' + "\n    body.innerHTML=")

# Standings rows carry their registered player in sourcePlayer.
html = replace_once(
    html,
    "function playerKey(p){return String(p?.fideId??p?.fideID??p?.localKey??p?.id??'').trim();}",
    """function playerKey(p){
  const player=p?.sourcePlayer||p;
  return [player?.fideId,player?.fideID,player?.localKey,player?.id].map(value=>String(value??"").trim()).find(Boolean)||"";
}""",
)
html = replace_once(html, "function historyOf(p){return (Array.isArray(p?.longEventRatingHistory)", "function historyOf(p){p=p?.sourcePlayer||p;return (Array.isArray(p?.longEventRatingHistory)")
html = replace_once(html, "window.cpBeta70.ratingForRound(p,round)", "window.cpBeta70.ratingForRound(p?.sourcePlayer||p,round)")
html = replace_once(
    html,
    "function currentStandingRound(totalRounds){const n=Math.floor(Number(totalRounds)||0);if(n>0)return n;try{return Math.max(1,Number(getCompletedRounds?.())||1);}catch(_){return 1;}}",
    """function currentStandingRound(totalRounds){
  const completed=Math.max(1,Number(getCompletedRounds())||1);
  const limit=Number(totalRounds);
  return limit>0?Math.min(limit,completed):completed;
}""",
)
html, policy_hook_count = re.subn(
    r"^ const oldSave=window\.saveTieBreakSettingsModal;.*?return oldSave\.apply\(this,arguments\);\};\n",
    "",
    html,
    flags=re.M,
)
if policy_hook_count != 1:
    raise SystemExit("Expected one Desktop rating policy save wrapper")
html = replace_once(
    html,
    "  setTieBreakOptions(tie,next);\n  saveData();",
    """  const ratingPolicy=window.cpBeta73?.readPolicyEditor();
  if(ratingPolicy){
    const tournament=getCurrentTournament();
    const validation=window.cpBeta73.validateConfig({...tournament,tieBreakRatingPolicy:ratingPolicy});
    if(!validation.ok){
      const names=validation.errors.slice(0,5).map(error=>error.name||error.playerKey||"player").join(", ");
      await appAlert("Select a valid rating period for every multi-rating player before saving.\\n\\nMissing: "+names,
        "Tie-Break Rating Policy","warning");
      return false;
    }
    window.cpBeta73.setPolicy(ratingPolicy);
  }
  setTieBreakOptions(tie,next);
  saveData();""",
)
html = replace_once(
    html,
    "settingsBefore=deep(t()?.regulations?.tieBreakOptions||{})",
    "settingsBefore=JSON.stringify([t()?.regulations?.tieBreakOptions,t()?.tieBreakRatingPolicy])",
)
html = replace_once(
    html,
    "JSON.stringify(settingsBefore)!==JSON.stringify(t()?.regulations?.tieBreakOptions||{})",
    "settingsBefore!==JSON.stringify([t()?.regulations?.tieBreakOptions,t()?.tieBreakRatingPolicy])",
)

# Use exact descriptors that the Web's pinned Gacrux build can verify.
html = replace_once(
    html,
    '    if(["WIN","WON","BPG","BWG","REP","AOB"].includes(base)) return mods.length===0;',
    """    if(["WIN","WON","BPG","BWG","REP","STD"].includes(base)) return mods.length===0;
    if(base==="AOB") return mods.length===0||(mods.length===1&&mods[0]==="F");""",
)
html = replace_once(html, '    if(base==="BH"){', '    if(base==="BH"||base==="FB"){')
html = replace_once(
    html,
    '    if(id===1 || /^\\s*POINTS\\b/i.test(text)) return "PTS";',
    r"""    if(/\(STD\)/.test(text)) return "STD";
    if(/\(RTNG(?:\/R)?\)/.test(text)) return "";
    if(id===1 || /^\s*POINTS\b/i.test(text)) return "PTS";

    const fixed=window.cpBeta46?.descriptors.get(text);
    if(fixed==="AOB/F") return fixed;
    if(fixed==="FB"||fixed?.startsWith("FB/")) return getTieBreakOptions(text).countForfeits?fixed+"/P":fixed;
    if(/^(?:ARO\/[CM]|PS\/C)[12]$/.test(fixed||"")) return fixed;
    const koyaLimit=text.match(/\(KS\/L([+-]?[12])\)/);
    if(koyaLimit) return "KS/L"+(Number(koyaLimit[1])>0?"+":"")+koyaLimit[1].replace(/^\+/,"");""",
)
html = replace_once(
    html,
    """    if(!checkerHasUnratedPlayers()) return {needed:false,value:null,source:"all-rated"};""",
    """    const players=getCurrentTournament()?.players||[];
    if(players.some(player=>window.cpBeta73?.historyOf(player)?.length)){
      return {error:"The checker input contains one rating per player and cannot verify stored historical rating periods."};
    }
    if(!checkerHasUnratedPlayers()) return {needed:false,value:null,source:"all-rated"};""",
)
html = replace_once(
    html,
    """        if(descriptor!=="PTS"){
          supported.push(descriptor);
          supportedPairs.push({tie:String(tie),descriptor});
        }
        if(/^(?:ARO|TPR|PTP|APRO|APPO)(?:\\/|$)/.test(descriptor)){
          const sub=checkerRatingSubstitute(tie);
          if(sub.error) unsupported.push({tie:String(tie),descriptor:String(descriptor),reason:sub.error});
          else if(sub.needed) ratingRequests.push({tie:String(tie),descriptor:String(descriptor),value:sub.value});
        }""",
    r"""        if(/^(?:ARO|TPR|PTP|APRO|APPO)(?:\/|$)/.test(descriptor)){
          const sub=checkerRatingSubstitute(tie);
          if(sub.error){
            unsupported.push({tie:String(tie),descriptor,reason:sub.error});
            continue;
          }
          if(sub.needed) ratingRequests.push({tie:String(tie),descriptor,value:sub.value});
        }
        if(descriptor!=="PTS") supportedPairs.push({tie:String(tie),descriptor});""",
)
html = replace_once(
    html,
    "    const supported=[],supportedPairs=[],unsupported=[],ratingRequests=[];",
    "    const supportedPairs=[],unsupported=[],ratingRequests=[];",
)
html = replace_once(
    html,
    """    return {ties,descriptors:["PTS",...supported],supported,supportedPairs,unsupported,unratedRating,ratingRequests};""",
    """    const conflictingRatings=new Set(distinct.length>1?ratingRequests.map(item=>item.tie):[]);
    const comparablePairs=supportedPairs.filter(item=>!conflictingRatings.has(item.tie));
    const supported=comparablePairs.map(item=>item.descriptor);
    return {ties,descriptors:["PTS",...supported],supported,supportedPairs:comparablePairs,unsupported,unratedRating,ratingRequests};""",
)
html = replace_once(
    html,
    "      p.rating,p.fed,p.joinedFromRound\n",
    "      p.rating,p.fed,p.joinedFromRound,p.longEventRatingHistory\n",
)
html = replace_once(
    html,
    "      ties:plan.ties,descriptors:plan.descriptors,options,players,boards,",
    "      ties:plan.ties,descriptors:plan.descriptors,options,players,boards,ratingPolicy:t.tieBreakRatingPolicy,",
)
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
    + f'\n<script src="./autosave.js{asset_version("autosave.js")}"></script>'
    + f'\n<script src="./registration-ui.js{reg_v}"></script>'
    + f'\n<script src="./workspace-ui.js{ws_js_v}"></script>'
    + f'\n<link rel="stylesheet" href="./workspace.css{ws_css_v}">'
    + f'\n<link rel="stylesheet" href="./pdf-export.css{pdf_css_v}">'
    + f'\n<script src="./pdf-export.js{pdf_js_v}"></script>'
    + '\n</body>\n</html>',
)
(output / "workspace.html").write_text(html, encoding="utf-8")
login = Path(__file__).with_name("login.html").read_text(encoding="utf-8")
for relative in ("login.mjs", "login.css"):
    login = replace_once(login, f'"./{relative}"', f'"./{relative}{asset_version(relative)}"')
(output / "index.html").write_text(login, encoding="utf-8")
(output / "USER-MANUAL-EN.html").write_bytes((desktop / "USER-MANUAL-EN.html").read_bytes())
(output / "LICENSE.txt").write_bytes((desktop / "LICENSE").read_bytes())
