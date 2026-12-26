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


# Keep the desktop snapshot intact and stamp the Web TRF and checker labels
# with the same version the browser worker verifies at startup.
engine_version = re.search(r"^export const version = '([0-9.]+)';", (output / "pairing-format.mjs").read_text())[1]
html = html.replace("1.9.57", engine_version)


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
html = replace_once(
    html, "action.appendChild(btn);\n        tr.append(name,rev,updated,action);",
    """action.append(btn,window.cpWebCloudDeleteButton(row));
        tr.append(name,rev,updated,action);""",
)
html = replace_once(html, 'querySelectorAll(".cp-new-online-open")',
                    'querySelectorAll(".cp-new-online-open, .cp-cloud-delete-row")')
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
  const field=document.activeElement;
  const value=field?.value;
  const selection=typeof field?.selectionStart==="number"
    ?[field.selectionStart,field.selectionEnd,field.selectionDirection]:null;
  cpWebCloudRenderDepth++;
  try{return render();}
  finally{
    cpWebCloudRenderDepth--;
    if(selection&&field===document.activeElement&&field.value===value)field.setSelectionRange(...selection);
  }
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
# The usual roster render assigns numbers. Include those same numbers in the
# registration checkpoint so another browser never sees a partial revision.
for registration_label, indent in (("Add Player", "  "), ("Add FIDE Player", "    ")):
    checkpoint = f'{indent}saveData();\n{indent}if(!await cpPersistCriticalMutation("{registration_label}")) return;'
    html = replace_once(html, checkpoint, f'{indent}ensurePairingNumbers();\n' + checkpoint)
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
});
window.addEventListener("pagehide",()=>{
  if(!stateDirty || !autosaveEnabled || !window.cpWebAutoSaveSyncEnabled())return;
  void cpRunAutosaveCheckpoint().catch(error=>console.warn("Cloud pagehide checkpoint:",error));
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
# Browser-only Save As fallback. Keep the desktop source and native picker path
# unchanged. Safari/Firefox can download the same sanitized tournament JSON.
html = replace_once(
    html, "async function fileSaveAsTournament(){",
    '''function cpWebDownloadTournamentBackup(snapshot,name){
  const filename=cpSafeTournamentFileName(name);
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
  return filename;
}

async function cpWebSaveAsDownload(saveContext){
  if(!cpIsTournamentContextCurrent(saveContext)) throw new Error("Tournament changed before Save As.");
  // Capture active fields without waiting before initiating the download.
  saveAll();
  const filename=cpWebDownloadTournamentBackup(getPersistentSnapshot(),saveContext.name);
  // Use the ordinary serialized persistence checkpoint, not a second store.
  // Never bind a downloaded copy as a writable native file or clear dirty
  // state independently of the checkpoint.
  const saved=await fileSaveTournament(true);
  if(cpIsTournamentContextCurrent(saveContext)){
    setStatus(saved
      ? "Download requested: "+filename+" — workspace saved. Check your browser downloads."
      : "Download requested: "+filename+" — workspace save failed. Check your downloads and retry Save.");
    if(!saved) showAppMessage?.("A download was requested, but the workspace could not be saved. Check your downloads and retry Save.",{title:"Save As",type:"warning"});
  }
  return saved;
}

async function fileSaveAsTournament(){''',
)
html = replace_once(
    html,
    '''    try{ saveAll(); }catch{}

    const handle=await cpNativeSaveAsPicker(saveContext.name);''',
    '''    if(typeof window.showSaveFilePicker!=="function"){
      await cpWebSaveAsDownload(saveContext);
      return;
    }
    try{ saveAll(); }catch{}

    const handle=await cpNativeSaveAsPicker(saveContext.name);''',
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
    '''      chessResultsLog("Confirming private Cloud before requesting a new TNR…");
      await window.cpWebSyncPublicationCheckpoint(t);''',
)
html = replace_once(
    html,
    '    await chessResultsLocalJson("/chessresults/publish",{key:cr.key,xml:built.xml});',
    '''    chessResultsLog("Confirming the exact tournament revision in private Cloud before sending XML…");
    const confirmedPublicationRevision=await window.cpWebSyncPublicationCheckpoint(t);
    chessResultsLog(`Private Cloud confirmed revision r${confirmedPublicationRevision}. Sending XML to Chess-Results TNR ${cr.key}…`,"ok");
    await chessResultsLocalJson("/chessresults/publish",{key:cr.key,xml:built.xml});
    published=true;
    chessResultsLog("Chess-Results accepted the XML. Saving the publication receipt to private Cloud…","ok");''',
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
    '''    if(window.cpWebAutoSaveSyncEnabled?.()){
      // The public upload has already been accepted. Persist its receipt in
      // the browser before releasing the Cloud lock; the normal guarded
      // autosave pipeline will deliver that exact receipt without re-uploading XML.
      if(!await writePersistentState(false,true)){
        throw new Error("Chess-Results accepted the XML, but the local publication receipt could not be saved.");
      }
      publicationMessage=[`Published to Chess-Results. TNR ${cr.key} • ${built.players} players • Cloud receipt pending.`,"ok"];
      setStatus(`Chess-Results published: TNR ${cr.key} · Cloud receipt pending.`);
      chessResultsLog("Publication receipt saved locally. Private Cloud confirmation continues automatically.","ok");
    }else{
      const cloudRevision=await window.cpWebSyncPublicationCheckpoint(t);
      publicationMessage=[`Published and saved to private Cloud. TNR ${cr.key} • ${built.players} players • Cloud revision r${cloudRevision}.`,"ok"];
      setStatus(`Chess-Results published: TNR ${cr.key} · Cloud r${cloudRevision}.`);
    }''',
)
html = replace_once(
    html,
    r'''    const message=err?.message||String(err);
    const hasSavedKey=/^\d+$/.test(String(cr.key||""));''',
    r'''    const message=err?.message||String(err);
    if(published){
      const notice="Chess-Results accepted the upload. The publication details are waiting for private Cloud sync. Automatic Cloud save will retry when available (enable AutoSave & Sync if paused). Do not request a new TNR. "+message;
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

# Parallelize only current-period player-review verification downloads.
# Preserve ordered extraction, all source checks and atomic generation activation.
# Manual rating-list refresh retains the original sequential path.
html = replace_once(
    html,
    """async function fetchTextsDirect(){
  const out={};
  for(const type of TYPES){
    if(typeof fetchFideZip!=='function'||typeof extractFirstTextFromZip!=='function') throw new Error('FIDE network downloader is unavailable.');
    const d=await fetchFideZip(type);const text=await extractFirstTextFromZip(d.buffer);
    if(text.length<1000) throw new Error(`${LABELS[type]} downloaded list is empty or incomplete.`);
    // The GitHub mirror can lag behind the monthly FIDE release (browsers cannot read
    // ratings.fide.com directly because it sends no CORS headers). Detect an outdated
    // list from its header (e.g. "AUG26") so missing/new players are not silent.
    let source=d.source||'FIDE download';
    // Monthly list header check (desktop updater keeps authoritative November 2026 lists)
    out[type]={text,source};
  }
  return out;
}""",
    """async function fetchTextsDirect(options={}){
  const out={};
  const concurrent=options.reason==='consistency-check';
  let downloads=null;
  if(concurrent){
    if(typeof fetchFideZip!=='function'||typeof extractFirstTextFromZip!=='function') throw new Error('FIDE network downloader is unavailable.');
    downloads=await Promise.allSettled(TYPES.map(type=>fetchFideZip(type)));
  }
  for(const [index,type] of TYPES.entries()){
    if(typeof fetchFideZip!=='function'||typeof extractFirstTextFromZip!=='function') throw new Error('FIDE network downloader is unavailable.');
    const download=downloads?.[index];
    if(download?.status==='rejected') throw download.reason;
    const d=download?download.value:await fetchFideZip(type);
    const text=await extractFirstTextFromZip(d.buffer);
    if(text.length<1000) throw new Error(`${LABELS[type]} downloaded list is empty or incomplete.`);
    // The GitHub mirror can lag behind the monthly FIDE release (browsers cannot read
    // ratings.fide.com directly because it sends no CORS headers). Detect an outdated
    // list from its header (e.g. "AUG26") so missing/new players are not silent.
    let source=d.source||'FIDE download';
    // Monthly list header check (desktop updater keeps authoritative November 2026 lists)
    out[type]={text,source};
    if(downloads) downloads[index]=null;
  }
  return out;
}""",
)
html = replace_once(
    html,
    "  return await fetchTextsDirect();",
    "  return await fetchTextsDirect(options);",
)

# Store bounded records inside one IndexedDB transaction so Chromium can
# persist a complete FIDE download without losing the active-generation swap.
html = replace_once(
    html,
    "async function cacheGet(key){const db=await openFideCacheDb();return await new Promise((resolve,reject)=>"
    "{const tx=db.transaction(FIDE_CACHE_STORE,'readonly');const req=tx.objectStore(FIDE_CACHE_STORE).get(key);"
    "req.onsuccess=()=>resolve(req.result||null);req.onerror=()=>reject(req.error||new Error('Rating-list cache read failed.'));});}",
    "async function cacheGet(key){try{return await window.cpWebFideCache.read(await openFideCacheDb(), FIDE_CACHE_STORE, key);}catch(err){if(err?.name==='InvalidStateError'||/closing|closed/i.test(String(err?.message||''))){fideCacheDbPromise=null;return await window.cpWebFideCache.read(await openFideCacheDb(), FIDE_CACHE_STORE, key);}throw err;}}",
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
    if relative == "hub/client/hub-snapshot.js":
        js = replace_once(
            js, "rows:players.map((player,index)=>({rank:index+1,",
            "rows:players.map((player,index)=>({rank:player.beta69FinalRank||index+1,",
        )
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

    async function pullCloudToDesktop({canApply,receivedSnapshot}={}){''',
        )
        js = replace_once(
            js,
            '''      if(identity.state==="UNLINKED")return {ok:false,blocked:true,state:"UNLINKED",status:markStatus("UNLINKED","This tournament is not in My Cloud Tournaments. Use SYNC first.")};
      let response;
      try{response=await api.getCurrentSnapshot(token,meta.cloudTournamentId);}''',
            '''      if(identity.state==="UNLINKED")return {ok:false,blocked:true,state:"UNLINKED",status:markStatus("UNLINKED","This tournament is not in My Cloud Tournaments. Use SYNC first.")};
      const receivedRow=receivedSnapshot?.tournament;
      const reuseSnapshot=receivedRow&&text(receivedRow.id)===text(identity.row?.id)&&
        Number(receivedRow.revision)>=Number(identity.row?.revision);
      let response;
      try{response=reuseSnapshot?receivedSnapshot:await api.getCurrentSnapshot(token,meta.cloudTournamentId);}''',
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
            '''    async function syncCurrent({quietConflict=false,canApply,receivedSnapshot}={}){
      if(canApply&&!canApply())return {ok:true,skipped:true};''',
        )
        js = replace_once(
            js,
            '''      const prepared=await prepareRemoteForPush(token,name,t,{unified:true});const meta=prepared.meta;
      let response=null;
      try{response=await api.getCurrentSnapshot(token,meta.cloudTournamentId);}catch(error){if(error?.status!==404&&error?.code!=="not_found")throw error;}''',
            '''      const meta=canApply?metaOf(t):(await prepareRemoteForPush(token,name,t,{unified:true})).meta;
      if(canApply&&!canApply())return {ok:true,skipped:true};
      let response=receivedSnapshot||null;
      if(!response){
        try{response=await api.getCurrentSnapshot(token,meta.cloudTournamentId);}catch(error){if(error?.status!==404&&error?.code!=="not_found")throw error;}
      }''',
        )
        js = replace_once(
            js, '      if(!response?.snapshot){\n        return pushDesktopToCloud({unified:true});',
            '''      if(!response?.snapshot){
        if(canApply)throw new Error("The confirmed Cloud snapshot is temporarily unavailable.");
        return pushDesktopToCloud({unified:true});''',
        )
        js = js.replace('const pulled=await pullCloudToDesktop();', 'const pulled=await pullCloudToDesktop({canApply,receivedSnapshot});')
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
    window.cpWebProbeRemoteRevision=async()=>{
      const name=currentName(),t=currentTournament(),id=text(t?.cloud?.cloudTournamentId);
      if(!name||!t||!id)return null;
      const token=await getToken();
      if(!token)throw new Error("Cloud authorization is not ready. Retrying tournament refresh.");
      const response=await api.getTournament(token,id);
      if(currentName()!==name||currentTournament()!==t||text(t?.cloud?.cloudTournamentId)!==id)return null;
      const revision=Number(response?.tournament?.revision);
      if(response?.ok!==true||text(response.tournament?.id)!==id||!Number.isSafeInteger(revision)||revision<0){
        throw new Error("Cloud did not confirm the tournament revision.");
      }
      const baseRevision=Math.max(0,Number(t.cloud.baseRevision)||0);
      if(revision<baseRevision)throw new Error("Cloud reports an older revision than this device. Local tournament retained; retrying safely.");
      if(revision===baseRevision)return null;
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
    async function receiveCanonicalBoardResults(ticket,token,response){
      await (typeof cpFlushPersistence==="function"?cpFlushPersistence():Promise.resolve());
      const name=currentName(),t=currentTournament();
      const safe=()=>canReceiveWebTournament(ticket,t);
      if(!t||!safe())return {ok:true,skipped:true};
      const before=JSON.stringify(t),baseRevision=Number(t.cloud.baseRevision)||0;
      const baseHash=core.storedBaseFingerprint(t.cloud);
      if(!baseHash||baseRevision<1)return null;
      const localHash=await localFingerprint(name,t);
      // Independent local edits are allowed only after proving the immutable
      // common revision against the stored schema-7 fingerprint.
      const base=localHash===baseHash?clone(t):await baseTournament(token,t.cloud,baseRevision);
      if(!base||await localFingerprint(name,base)!==baseHash||
        text(base.cloud?.internalId)!==text(t.cloud.internalId))return null;
      const remote=response.tournament;
      const revision=Number(remote.revision);
      if(!safe()||JSON.stringify(t)!==before)return {ok:true,skipped:true};
      if(revision<=baseRevision)return {ok:true,skipped:true};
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
      const token=await getToken();if(!token||!canApply())return {ok:true,skipped:true};
      // Score-only reception and whole-tournament reconciliation can use the
      // same authenticated revision. Outbound writes still check the head.
      const receivedSnapshot=await api.getCurrentSnapshot(token,ticket.id);
      const remote=receivedSnapshot?.tournament,revision=Number(remote?.revision);
      if(!canApply())return {ok:true,skipped:true};
      if(receivedSnapshot?.ok!==true||!receivedSnapshot.snapshot||text(remote?.id)!==ticket.id||
        !Number.isSafeInteger(revision)||revision<ticket.revision){
        throw new Error("Cloud did not return the confirmed tournament revision.");
      }
      const received=await receiveCanonicalBoardResults(ticket,token,receivedSnapshot);
      if(received)return received;
      return syncCurrent({quietConflict:true,canApply,receivedSnapshot});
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

# Keep the pinned Desktop artifact intact and apply the standings corrections
# when generating the organizer workspace. These changes do not touch TRF
# encoding, the pairing adapter, or either checker.
html = replace_once(
    html, 'if(round.kind==="pairing-bye") return 1;         // 16.2.1',
    'if(round.kind==="pairing-bye" || round.kind==="full-bye") return 1; // 16.2.1',
)
html = replace_once(
    html,
    'const pr=progressiveValues(p,totalRounds);',
    'const pr=progressiveValues(p,getCompletedRounds());',
)
# Article 8.3 uses the projected scores for both adjusted opponents and the
# participant's own dummy. The scheduled last round may still be pending.
start = html.index("function foreClone(players,totalRounds){")
end = html.index("function standardPoints(", start)
html = replace_once(html, html[start:end], '''function foreClone(players,totalRounds){
 const last=Math.max(0,(Number(totalRounds)||1)-1);
 const clone=players.map(p=>({ ...p, rounds:p.rounds.slice() }));
 const byKey=new Map(clone.map(p=>[String(p.key),p]));
 const byId=new Map(clone.map(p=>[p.id,p]));
 const projected=new Map();
 for(const p of clone){
   const previous=p.rounds[last];
   if(previous?.opp && byId.has(previous.opp)) projected.set(p.id,previous.opp);
 }
 for(const board of getCurrentTournament()?.pairings?.liveBoards?.[last+1]||[]){
   if(!board.whiteKey || !board.blackKey) continue;
   const white=byKey.get(String(board.whiteKey));
   const black=byKey.get(String(board.blackKey));
   if(!white || !black) continue;
   projected.set(white.id,black.id);
   projected.set(black.id,white.id);
 }
 for(const p of clone){
   const opponent=projected.get(p.id);
   if(!opponent) continue;
   const previous=p.rounds[last];
   p.score+=.5-(previous?fidePointsFromRound(previous):0);
   p.rounds[last]={...previous,opp:opponent,result:'=',points:.5,played:true,kind:'played'};
 }
 calculateFide2026TieBreakData(clone,totalRounds);
 return byId;
}
''')
# Article 6.3 first fixes all ranks guaranteed by the original mini-table,
# then reapplies Direct Encounter to the smaller remaining group.
html = replace_once(
    html, '  if(group.length<=1 || depth>group.length+3) return [group];',
    '  if(group.length<=1) return [group];',
)
html = replace_once(
    html,
    '''  if(remaining.length===1) out.push([remaining[0]]);
  else if(remaining.length>1) out.push(remaining);

  return out.length ? out : [group];''',
    '''  if(!out.length) return [group];
  return out.concat(resolveDirectEncounterGroups(remaining,depth+1,tie));''',
)
# Article 6.3's guaranteed-rank procedure applies only to Swiss events.
# In an unfinished round robin with an incomplete mini-table, advance to
# the next announced criterion until all tied participants have met.
html = replace_once(
    html,
    '  // Incomplete Swiss group: do NOT recalculate the mini-table after fixing a',
    '  if(isRoundRobinTournament()) return [group];\n\n  // Incomplete Swiss group: do NOT recalculate the mini-table after fixing a',
)
# The values and shared place must be based on the groups actually seen at
# each criterion, including when a preceding criterion split the score group.
html = replace_once(
    html,
    '''  const resolve=(group,tieIndex)=>{
    if(group.length<=1) return group;
    if(tieIndex>=tieList.length) return fallback(group);''',
    '''  for(const player of players){
    player.directEncounter=0;
    player.directEncounterByCriterion=Object.create(null);
  }
  const resolve=(group,tieIndex)=>{
    if(group.length<=1 || tieIndex>=tieList.length){
      const sportingGroup={};
      for(const player of group) player.standingsSportingGroup=sportingGroup;
      return group.length<=1 ? group : fallback(group);
    }''',
)
html = replace_once(
    html,
    '''      const result=[];
      for(const deGroup of deGroups){
        if(deGroup.length<=1) result.push(...deGroup);
        else result.push(...resolve(deGroup,tieIndex+1));
      }
      return result;''',
    '''      const result=[];
      let position=0;
      for(const deGroup of deGroups){
        const value=group.length-position;
        for(const player of deGroup){
          player.directEncounterByCriterion[tie]??=value;
          player.directEncounter ||= value;
        }
        position+=deGroup.length;
        result.push(...resolve(deGroup,tieIndex+1));
      }
      return result;''',
)
# Singletons formed by a numeric criterion also pass through the terminal
# grouping branch so the same groups are available to the exports.
html = replace_once(
    html,
    '''    for(const bucket of buckets){
      if(bucket.players.length<=1) result.push(...bucket.players);
      else result.push(...resolve(bucket.players,tieIndex+1));
    }''',
    '''    for(const bucket of buckets) result.push(...resolve(bucket.players,tieIndex+1));''',
)
html = replace_once(
    html,
    '''  const selectedDE=tieList.find(isDirectEncounterTie)||"Direct Encounter (DE) [81]";
  assignDirectEncounterDisplayScores(players,selectedDE);
''',
    '',
)
html = replace_once(
    html, '  if(id===11 || id===81) return Number(player.directEncounter)||0;',
    '  if(id===11 || id===81) return Number(player.directEncounterByCriterion ? player.directEncounterByCriterion[tie] : player.directEncounter)||0;',
)
html = replace_once(
    html, "if(d==='DE/P')return Number(player.directEncounter)||0;",
    "if(d==='DE/P')return Number(player.directEncounterByCriterion ? player.directEncounterByCriterion[tie] : player.directEncounter)||0;",
)
html = replace_once(
    html, '''  function officiallyEqual(a,b,ties){
    if(!a||!b)return false;''',
    '''  function officiallyEqual(a,b,ties){
    if(!a||!b)return false;
    if(a.standingsSportingGroup && b.standingsSportingGroup)
      return a.standingsSportingGroup===b.standingsSportingGroup;''',
)
# FIDE Article 8 excludes the Buchholz family in round robins, including
# imported TUNX criteria that could otherwise bypass the catalogue.
html = replace_once(
    html,
    '''  const normalized=r.tieBreaks.map(normalizeTieBreakName).filter(x=>x && x!=="None" && (catalog.includes(x)||isSupportedImportedTunxTieBreak(x)));''',
    '''  const roundRobin=/round robin/i.test(String(tournament?.settings?.tournamentFormat||r.format||""));
  const normalized=r.tieBreaks.map(normalizeTieBreakName).filter(x=>x && x!=="None"
    && (!roundRobin || ![77,84].includes(tieBreakId(x)))
    && (catalog.includes(x)||isSupportedImportedTunxTieBreak(x)));''',
)
html = replace_once(
    html,
    '''  return [...new Set([...base,...imported].map(normalizeTieBreakName).filter(Boolean))];''',
    '''  return [...new Set([...base,...imported].map(normalizeTieBreakName)
    .filter(x=>x && (!/round robin/i.test(format) || ![77,84].includes(tieBreakId(x)))))];''',
)

html = replace_once(
    html,
    '''    p.sonneborn=regularEncounters.reduce((sum,g)=>{
      const opponent=byId.get(g.opp);
      return sum+(Number(opponent?.score)||0)*fidePointsFromRound(g);
    },0);
    p.sonnebornCut1=p.sonneborn; // RR menu exposes standard SB only.''',
    '''    const sbElements=regularEncounters.map(game=>{
      const opponentScore=Number(byId.get(game.opp).score)||0;
      return {sb:opponentScore*fidePointsFromRound(game),sbSignificanceScore:opponentScore,vur:false};
    });
    p.sonneborn=sonnebornVariant2026(sbElements,"SB");
    p.sonnebornCut1=sonnebornVariant2026(sbElements,"C1");
    p.roundRobinSonnebornCut2=sonnebornVariable2026(sbElements,0,2);''',
)
html = replace_once(
    html,
    "if(s.includes('Sonneborn-Berger Cut-2')){const a=rrSbContrib(player).sort((x,y)=>x-y);return a.slice(Math.min(2,a.length)).reduce((x,y)=>x+y,0);}",
    "if(s.includes('Sonneborn-Berger Cut-2'))return Number(player.roundRobinSonnebornCut2)||0;",
)
start = html.index("function rrSbContrib(player){")
end = html.index("function rrKoya(", start)
html = replace_once(html, html[start:end], "")

# Keep the Chess-Results wire format and derive its existing equal flag from
# the same sporting groups used on screen and in the TXT export.
html = replace_once(
    html,
    '''function crPlayersEqual(a,b,ties){
  if(!a || !b) return false;''',
    '''function crPlayersEqual(a,b,ties){
  if(!a || !b) return false;
  if(Number.isFinite(a.beta69FinalRank) && Number.isFinite(b.beta69FinalRank))
    return a.beta69FinalRank===b.beta69FinalRank;
  if(a.standingsSportingGroup && b.standingsSportingGroup)
    return a.standingsSportingGroup===b.standingsSportingGroup;''',
)

html = replace_once(
    html,
    '''  const announcedRounds=parseInt(getCurrentTournament()?.settings?.rounds)||completed||1;
  calculateFide2026TieBreakData(players,announcedRounds);''',
    '''  const announcedRounds=parseInt(getCurrentTournament()?.settings?.rounds)||completed||1;
  if(!isRoundRobinTournament()){
    for(const player of players){
      for(let index=0;index<completed;index++){
        // A sparse slot in a completed Swiss round is a zero-point absence.
        // Generated boards still awaiting results are outside this horizon.
        player.rounds[index]??={opp:0,color:"-",result:"Z",played:false,kind:"zero-bye",points:0};
      }
    }
  }
  calculateFide2026TieBreakData(players,announcedRounds);''',
)
# The TRF snapshot and historical Chess-Results rows use the same announced
# cap and the same completed-round prefix, including explicit zero-point
# absences for players omitted from an older round's board array.
html = replace_once(
    html,
    '''    if(typeof calculateFide2026TieBreakData==="function") calculateFide2026TieBreakData(players,limit);''',
    '''    const announced=Math.max(limit,parseInt(getCurrentTournament()?.settings?.rounds)||limit);
    if(typeof calculateFide2026TieBreakData==="function") calculateFide2026TieBreakData(players,announced);''',
)
html = replace_once(
    html,
    '''    if(typeof calculateNumberedTieBreakData==="function") calculateNumberedTieBreakData(players,byId,limit);
    if(typeof assignDirectEncounterDisplayScores==="function") assignDirectEncounterDisplayScores(players);''',
    '''    if(typeof calculateNumberedTieBreakData==="function") calculateNumberedTieBreakData(players,byId,announced,limit,limit);''',
)
html = replace_once(
    html,
    '''  calculateNumberedTieBreakData(players,byId,announcedRounds);
  const tieList=getSelectedTieBreaksInPriority();''',
    '''  calculateNumberedTieBreakData(players,byId,announcedRounds,completed,getLatestGeneratedRound());
  const tieList=getSelectedTieBreaksInPriority();''',
)
html = replace_once(
    html, '''function foreClone(players,totalRounds){
 const last=Math.max(0,(Number(totalRounds)||1)-1);''',
    '''function foreClone(players,totalRounds,projectThrough){
 const last=Math.max(0,(Number(totalRounds)||1)-1);''',
)
html = replace_once(
    html, ' for(const board of getCurrentTournament()?.pairings?.liveBoards?.[last+1]||[]){',
    ''' const finalBoards=projectThrough>last ? getCurrentTournament()?.pairings?.liveBoards?.[last+1] : [];
 for(const board of finalBoards||[]){''',
)
html = replace_once(
    html,
    'window.calculateNumberedTieBreakData=function(players,byId,totalRounds){const r=originalCalc(players,byId,totalRounds);if(!isSwiss(getCurrentTournament()))return r;const fore=foreClone(players,totalRounds);',
    'window.calculateNumberedTieBreakData=function(players,byId,totalRounds,completed=getCompletedRounds(),projectThrough=getLatestGeneratedRound()){const r=originalCalc(players,byId,totalRounds);if(!isSwiss(getCurrentTournament()))return r;const fore=foreClone(players,totalRounds,projectThrough);',
)
html = replace_once(html, 'const pr=progressiveValues(p,getCompletedRounds());', 'const pr=progressiveValues(p,completed);')
# Progressive Score is a participant-based criterion, not Swiss-only.
# Populate the compatibility fields for Round Robin without running any
# Swiss-only opponent/Fore Buchholz calculations.
html = replace_once(
    html,
    'const r=originalCalc(players,byId,totalRounds);if(!isSwiss(getCurrentTournament()))return r;const fore=foreClone(players,totalRounds,projectThrough);',
    'const r=originalCalc(players,byId,totalRounds);if(!isSwiss(getCurrentTournament())){for(const p of players){const pr=progressiveValues(p,completed);p.cp46Ps=pr.ps;p.cp46PsC1=pr.c1;p.cp46PsC2=pr.c2;}return r;}const fore=foreClone(players,totalRounds,projectThrough);',
)

start = html.index("function crStandingsAfterRound(roundNo,tieList){")
end = html.index("function validateChessResultsIdentity(){", start)
html = replace_once(html, html[start:end], '''function crStandingsAfterRound(roundNo){
  return window.__cpTrfCompliance.standingsThrough(roundNo).players;
}

''')

# Article 10 requires published handling of unrated players. A saved
# unrated-rating option records the arbiter's choice (0 means exclude).
# Keep older rated rankings and configured preferences available on reload.
html = replace_once(
    html,
    '''function getSelectedTieBreaksInPriority(){
  return [...getTournamentTieBreakPriority()];
}''',
    r'''function getSelectedTieBreaksInPriority(){
  const tournament=getCurrentTournament();
  const configured=[...getTournamentTieBreakPriority(tournament)];
  const start=String(tournament?.settings?.startDate||"").slice(0,10);
  if(start && start<"2026-03-01") return configured;

  const usesRating=tie=>[80,88].includes(tieBreakId(tie)) || /\(RTNG(?:\/R)?\)/i.test(tie);
  if(!configured.some(usesRating)) return configured;
  const unrated=(tournament?.players||[]).some(player=>!(Number(player.rating)>0));
  if(!unrated) return configured;

  const options=tournament?.regulations?.tieBreakOptions||{};
  return configured.filter(tie=>!usesRating(tie) || (
    Object.hasOwn(options[tie]||{},"unratedRating") &&
    options[tie].unratedRating!==null && options[tie].unratedRating!=="" &&
    Number.isFinite(Number(options[tie].unratedRating))
  ));
}''',
)

# The August 2024 edition of Article 16.4 used the participant's own
# score without either cap. The checker already chooses that edition
# from the event start date carried in the TRF.
html = replace_once(
    html,
    '''      if(cat===2 || cat===4){
        // Forfeits: cap at scheduled opponent's adjusted score.
        const scheduled=r.opp ? byId.get(r.opp) : null;
        const cap=scheduled ? Number(scheduled.adjustedScore2026)||0 : dummy;
        dummy=Math.min(dummy,cap);
      }else{
        // Other unplayed categories: cap at draw score * number of rounds.
        dummy=Math.min(dummy,0.5*totalRounds);
      }''',
    '''      const startDate=String(getCurrentTournament()?.settings?.startDate||"").slice(0,10);
      const uses2024Rules=startDate>="2024-08-01" && startDate<"2026-03-01";
      if(!uses2024Rules){
        if(cat===2 || cat===4){
          const scheduled=r.opp ? byId.get(r.opp) : null;
          if(scheduled) dummy=Math.min(dummy,Number(scheduled.adjustedScore2026)||0);
        }else{
          dummy=Math.min(dummy,0.5*totalRounds);
        }
      }''',
)

html = replace_once(
    html, 'return !!round && (round.kind==="half-bye" || round.kind==="zero-bye");',
    'return !!round && (round.kind==="half-bye" || round.kind==="zero-bye" || round.kind==="late-entry");',
)
html = replace_once(
    html,
    '''    const notElected=(p.rounds||[]).slice(0,completed).filter(g=>
      g && (g.kind==="half-bye" || g.kind==="zero-bye" || isForfeitLossRound(g))
    ).length;''',
    '''    const notElected=(p.rounds||[]).slice(0,completed).filter(isVURRound).length;''',
)
html = replace_once(
    html,
    '''  // ST-04: if all announced tie-breaks are exhausted, use a persistent
  // drawing-of-lots value. Never invent Rating/Name as an unannounced tie-break.
  const fallback=(group)=>[...group].sort((a,b)=>{
    const diff=getStandingsLotValue(b)-getStandingsLotValue(a);
    if(Math.abs(diff)>1e-15) return diff;
    return Number(a.id||0)-Number(b.id||0);
  });''',
    '''  // Display unresolved players deterministically by pairing number, key, and name.
  // Final standings policy handles explicit drawing of lots or manual order.
  const fallback=(group)=>[...group].sort((a,b)=>(Number(a.id||0)-Number(b.id||0))||String(a.key||"").localeCompare(String(b.key||""))||String(a.name||"").localeCompare(String(b.name||"")));''',
)

html = replace_once(
    html,
    '''    let place=1;
    for(const g of groups){
      const ordered=orderedGroup(g,m);
      if(m===MODES.SAME){
        for(const p of ordered){p.beta69FinalRank=place;p.beta69Tied=g.tied;p.beta69TieGroup=g.key;out.push(p);}
        place+=g.players.length; // competition ranking: 1,1,3
      }else{
        for(const p of ordered){p.beta69FinalRank=place++;p.beta69Tied=g.tied;p.beta69TieGroup=g.key;out.push(p);}
      }
    }
    st.players=out;st.finalTieMode=m;st.unresolvedTieGroups=groups.filter(g=>g.tied).length;return st;''',
    '''    let place=1,unresolved=0;
    const resolution=state();
    for(const g of groups){
      const draw=resolution?.draws?.[g.key]?.values;
      const order=resolution?.manual?.[g.key];
      const drawn=m===MODES.LOTS && draw && g.players.every(p=>Number.isFinite(draw[identity(p)]));
      const orderedManually=m===MODES.MANUAL && Array.isArray(order) &&
        order.length===g.players.length && g.players.every(p=>order.includes(identity(p)));
      const resolved=g.tied && (drawn || orderedManually);
      const ordered=resolved?orderedGroup(g,m):g.players;
      if(g.tied && !resolved) unresolved++;
      for(const p of ordered){
        p.beta69FinalRank=resolved?place++:place;
        p.beta69Tied=g.tied && !resolved;
        p.beta69TieGroup=g.key;
        out.push(p);
      }
      if(!resolved) place+=g.players.length;
    }
    st.players=out;st.finalTieMode=m;st.unresolvedTieGroups=unresolved;return st;''',
)

html = replace_once(
    html,
    '''    p.koya=regularEncounters.reduce((sum,g)=>{
      const opponent=byId.get(g.opp);
      if(!opponent || (Number(opponent.score)||0)+1e-9<koyaThreshold) return sum;
      return sum+fidePointsFromRound(g);
    },0);''',
    '''    const koyaAt=threshold=>regularEncounters.reduce((sum,g)=>{
      const opponent=byId.get(g.opp);
      if((Number(opponent.score)||0)+1e-9<threshold) return sum;
      return sum+fidePointsFromRound(g);
    },0);
    p.koya=koyaAt(koyaThreshold);
    p.koyaLimits={
      "L1":koyaAt(gamesPerPlayer/2+.5),"L2":koyaAt(gamesPerPlayer/2+1),
      "L-1":koyaAt(gamesPerPlayer/2-.5),"L-2":koyaAt(gamesPerPlayer/2-1)
    };''',
)
start = html.index("function rrState(){")
end = html.index("const originalStandingValue=window.standingTieBreakValue;", start)
html = replace_once(html, html[start:end], "")
for code, offset in (("L1", ".5"), ("L2", "1"), ("L-1", "-.5"), ("L-2", "-1")):
    html = replace_once(
        html, f"if(s.includes('Koya System (KS/{code})'))return rrKoya(player,{offset});",
        f"if(s.includes('Koya System (KS/{code})'))return Number(player.koyaLimits?.['{code}'])||0;",
    )
# The pinned interface already displays these entries. Use the same
# catalogue for validation so selecting them survives calculation/reload.
html = replace_once(
    html,
    "const originalPopulateTB=window.populateTieBreakMenus;",
    '''const roundRobinCatalog=window.getTieBreakCatalogForTournament;
if(typeof roundRobinCatalog==='function') window.getTieBreakCatalogForTournament=function(tournament=t()){
  const catalogue=roundRobinCatalog(tournament);
  return isRoundRobinTournament(tournament) ? [...new Set([...catalogue,...RR_TB])] : catalogue;
};
const originalPopulateTB=window.populateTieBreakMenus;''',
)


# Render the competition rank once, from the same snapshot used for the row,
# the search filter, the tie panel and the text and PDF exports.
html = replace_once(
    html,
    '''      if(tournamentComplete && i===0) tr.classList.add("final-gold");

      const rankDisplay=tournamentComplete
        ? (i===0?"🥇":i===1?"🥈":i===2?"🥉":i+1)
        : i+1;''',
    '''      const numericRank=window.cpBeta69.rankOf(p,i);
      const rankDisplay=typeof cpFormatStandingRank==="function"?cpFormatStandingRank(p,i):(p?.beta69Tied?`${numericRank}=`:String(numericRank));
      if(tournamentComplete && numericRank===1) tr.classList.add("final-gold");''',
)
start = html.index("  function patchRanks(st){")
end = html.index("  function buildPlainText(st,bg=false){", start)
html = replace_once(html, html[start:end], "")
html = replace_once(
    html,
    "const r=originalRefresh.apply(this,arguments);const st=window.calculateFinalStandings();patchRanks(st);renderUi(st);return st||r;",
    "const st=originalRefresh.apply(this,arguments);renderUi(st);return st;",
)
html = replace_once(
    html,
    '''    const place=i+1;
    const prefix=place===1?"🥇":place===2?"🥈":place===3?"🥉":`${place}.`;''',
    '''    const prefix=`${typeof cpFormatStandingRank==="function"?cpFormatStandingRank(p,i):(p?.beta69Tied?`${window.cpBeta69.rankOf(p,i)}=`:String(window.cpBeta69.rankOf(p,i)))}.`;''',
)
html = replace_once(
    html, """const place=rankOf(p,i),prefix=place===1?'🥇':place===2?'🥈':place===3?'🥉':`${place}.`""",
    """const prefix=`${typeof cpFormatStandingRank==='function'?cpFormatStandingRank(p,i):(p?.beta69Tied?`${rankOf(p,i)}=`:String(rankOf(p,i)))}.`""",
)

# A saved key alone does not establish a valid draw or manual order.
# applyPolicy validates all members and ranks this group starting at one.
html = replace_once(
    html,
    '''        resolved.players.forEach((p,i)=>ranks.set(Number(p.id),group.baseRank+i));
        descriptors.add(hasDraw?"OTHER_LOT":"OTHER_MANUAL");''',
    '''        for(const p of resolved.players) ranks.set(Number(p.id),group.baseRank+p.beta69FinalRank-1);
        if(!resolved.unresolvedTieGroups) descriptors.add(hasDraw?"OTHER_LOT":"OTHER_MANUAL");''',
)

# Keep the desktop API, but let the Web editor commit the validated change
# through the same persistence checkpoint used by other arbiter operations.
html = replace_once(
    html, "  function manualOrderForGroup(group,orderedIds){",
    """  function manualOrderForGroup(group,orderedIds){
    if(!recordManualOrder(group,orderedIds))return false;
    save(); refresh(); return true;
  }
  function recordManualOrder(group,orderedIds){""",
)
html = replace_once(
    html, "    save(); refresh(); return true;\n  }\n  function orderedGroup(group,currentMode){",
    "    return true;\n  }\n  function orderedGroup(group,currentMode){",
)
start = html.index("  function openManualDialog(){")
end = html.index("  function install(){", start)
editor = Path(__file__).with_name("standings-order.js").read_text(encoding="utf-8")
html = replace_once(html, html[start:end], editor + "\n")

# Special prizes inherit sporting ranks but obey the configured row limit.
# A warning explicitly identifies omitted tied candidates; preview order is not
# an automatic allocation of cash or awards.
html = replace_once(
    html,
    '''  const registeredByKey=new Map((tournament?.players||[]).map((player,index)=>[playerKey(player,index),player]));
  const rankedPlayers=st.players.map(player=>{
    const registered=registeredByKey.get(player.key)||{};
    return {...player,
      birth:String(registered.birth??player.birth??""),
      gender:String(registered.gender??player.gender??""),
      rating:Number(registered.rating??player.rating)||0
    };
  });''',
    '''  const registeredByKey=new Map((tournament?.players||[]).map((player,index)=>[playerKey(player,index),player]));
  const registeredById=new Map((tournament?.players||[]).map(player=>[Number(player.pairingNumber||player.pairingNo||player.id),player]));
  const rankedPlayers=st.players.map(player=>{
    const registered=registeredByKey.get(player.key)||registeredById.get(Number(player.id))||player.sourcePlayer||{};
    const normScore=typeof cpNormalizeHalfPointScore==="function"?cpNormalizeHalfPointScore(player.score):Number(player.score||0);
    return {...player,
      score:Number.isFinite(normScore)?normScore:0,
      birth:String(registered.birth??player.birth??""),
      gender:String(registered.gender??player.gender??""),
      rating:Number(registered.rating??player.rating)||0
    };
  });''',
)
html = replace_once(
    html,
    '  return {year:specialPrizeYear(),places,groups:groups.map(group=>({...group,players:rankedPlayers.filter(group.test).slice(0,places)}))};',
    '''  const tieList=Array.isArray(st.tieList)?st.tieList:[];
  return {year:specialPrizeYear(),places,tieList,groups:groups.map(group=>{
    const eligible=rankedPlayers.filter(group.test);
    let categoryPlace=0;
    const ranked=eligible.map((p,index)=>{
      if(index===0 || p.beta69FinalRank!==eligible[index-1].beta69FinalRank || !Number.isFinite(p.beta69FinalRank))categoryPlace=index+1;
      return {...p,specialPrizePlace:categoryPlace,specialPrizeTied:false};
    });
    const placeCounts=new Map();
    for(const p of ranked)placeCounts.set(p.specialPrizePlace,(placeCounts.get(p.specialPrizePlace)||0)+1);
    for(const p of ranked)p.specialPrizeTied=(placeCounts.get(p.specialPrizePlace)||0)>1;
    const candidates=ranked.filter(p=>p.specialPrizePlace<=places);
    const cutoffTie=candidates.length>places;
    let note="",cutoffScore="",tiedCutoffCount=0,remainingSpots=0;
    if(cutoffTie && ranked.length>=places){
      const cutoffPlayer=ranked[places-1];
      const cutoffPlace=cutoffPlayer.specialPrizePlace;
      cutoffScore=typeof cpExactExportPoints==="function"?cpExactExportPoints(cutoffPlayer.score||0):Number(cutoffPlayer.score||0).toFixed(1);
      tiedCutoffCount=candidates.filter(p=>p.specialPrizePlace===cutoffPlace).length;
      remainingSpots=Math.max(1,places-(cutoffPlace-1));
      note="Unresolved tie at prize cutoff ("+cutoffScore+" pts): "+tiedCutoffCount+" candidates tied for "+remainingSpots+" remaining "+(remainingSpots===1?"place":"places")+" ("+candidates.length+" eligible candidates for "+places+" "+(places===1?"place":"places")+"). All "+candidates.length+" candidates are listed below. Display order is not an award decision; resolve according to tournament regulations before awarding prizes.";
    }
    return {...group,players:cutoffTie?candidates:ranked.slice(0,places),cutoffTie,cutoffScore,tiedCutoffCount,remainingSpots,places,note,tieList};
  })};''',
)
# Saved special-prize results are historical snapshots, not authoritative
# standings. Recalculate on restoration and every standings refresh; never
# write a new snapshot merely because the user opens or refreshes a tournament.
html = replace_once(
    html,
    'function calculateSpecialPrizeGroups(){\n  const config=getSpecialPrizeConfig();\n  const st=calculateFinalStandings();',
    'function calculateSpecialPrizeGroups(st=calculateFinalStandings()){\n  const config=getSpecialPrizeConfig();',
)
stale_prize_render = 'renderSpecialPrizeResults(previous);'
if html.count(stale_prize_render) != 2:
    raise SystemExit("Expected both legacy special-prize restoration hooks")
html = html.replace(stale_prize_render, 'renderSpecialPrizeResults(calculateSpecialPrizeGroups());')
html = replace_once(
    html,
    '  document.getElementById("finalDrawsCount").textContent=recordedGames.filter(result=>result==="½ - ½").length;\n\n  return st;',
    '  document.getElementById("finalDrawsCount").textContent=recordedGames.filter(result=>result==="½ - ½").length;\n\n  if(t?.specialPrizeResult)renderSpecialPrizeResults(calculateSpecialPrizeGroups(st));\n  return st;',
)

# A single integer limit is shared by the controls and every prize consumer.
html = replace_once(
    html,
    'function getSpecialPrizeConfig(){',
    '''function normalizeSpecialPrizePlaces(value){
  if(value==null || String(value).trim()==="")return 3;
  const n=Number(value);
  return Number.isFinite(n)?Math.min(20,Math.max(1,Math.trunc(n))):3;
}
function getSpecialPrizeConfig(){''',
)
html = replace_once(
    html,
    'setVal("specialPrizePlaces",Math.max(1,Number(config.places)||3));',
    'setVal("specialPrizePlaces",normalizeSpecialPrizePlaces(config.places));',
)
html = replace_once(
    html,
    'config.places=Math.min(20,Math.max(1,Number(val("specialPrizePlaces"))||3));',
    'config.places=normalizeSpecialPrizePlaces(val("specialPrizePlaces"));\n  setVal("specialPrizePlaces",config.places);',
)
html = replace_once(
    html,
    'const places=Math.min(20,Math.max(1,Number(config.places)||3));',
    'const places=normalizeSpecialPrizePlaces(config.places);',
)
html = replace_once(
    html,
    '  saveData();\n}\n\nfunction specialPrizeYear(){',
    '  saveData();\n  if(getCurrentTournament()?.specialPrizeResult)renderSpecialPrizeResults(calculateSpecialPrizeGroups());\n}\n\nfunction specialPrizeYear(){',
)

# Onscreen, TXT and PDF use the same category places, cutoff warning,
# full tied candidate list, overall rank, normalized scores and tie-breaks.
html = replace_once(
    html,
    '''  target.innerHTML=result.groups.map(group=>`<div style="margin:9px 0"><b>${escapeHtml(group.name)}</b>
    ${group.players.length?`<table class="final-standings-table"><thead><tr><th>Place</th><th>Name</th><th>FED</th><th>Rtg</th><th>Pts</th></tr></thead><tbody>${group.players.map((p,index)=>`<tr><td class="final-place">${index+1}</td><td><b>${escapeHtml(p.name)}</b></td><td>${escapeHtml(p.fed||"")}</td><td>${Number(p.rating)||0}</td><td class="final-points">${Number(p.score||0).toFixed(1)}</td></tr>`).join("")}</tbody></table>`:`<div class="special-prize-result-note">No eligible players with a recorded birth year / rating.</div>`}
  </div>`).join("");''',
    '''  const spTies=Array.isArray(result.tieList)?result.tieList:[];
  target.innerHTML=result.groups.map(group=>`<div style="margin:9px 0"><b>${escapeHtml(group.name)}</b>${group.note?`<div class="special-prize-result-note" role="status">${escapeHtml(group.note)}</div>`:""}
    ${group.players.length?`<table class="final-standings-table"><thead><tr><th>Place</th><th>Rk</th><th>Name</th><th>FED</th><th>Rtg</th><th>Pts</th>${spTies.map(tb=>`<th>${escapeHtml(cpExactTieBreakLabel(tb))}</th>`).join("")}</tr></thead><tbody>${group.players.map(p=>`<tr><td class="final-place">${escapeHtml(cpFormatSpecialPrizePlace(p))}</td><td>${escapeHtml(cpFormatStandingRank(p))}</td><td><b>${escapeHtml(p.name)}</b></td><td>${escapeHtml(p.fed||"")}</td><td>${Number(p.rating)||0}</td><td class="final-points">${escapeHtml(cpExactExportPoints(p.score||0))}</td>${spTies.map(tb=>`<td class="final-tie tb-compact-col">${escapeHtml(cpExactExportNumber(formatStandingTie(p,tb)))}</td>`).join("")}</tr>`).join("")}</tbody></table>`:`<div class="special-prize-result-note">No eligible players with a recorded birth year / rating.</div>`}
  </div>`).join("");''',
)
html = replace_once(
    html,
    '    text+=`\\n${group.name}\\n`;\n    if(!group.players.length)',
    '    text+=`\\n${group.name}\\n`;\n    if(group.note)text+=group.note+"\\n";\n    if(!group.players.length)',
)
html = replace_once(
    html,
    'text+=`${index+1}. ${p.name} (${p.fed||""}) - ${Number(p.score||0).toFixed(1)} pts, Rtg ${Number(p.rating)||0}\\n`;',
    'const spTies=(Array.isArray(result.tieList)?result.tieList:[]).map(tb=>`${cpExactTieBreakLabel(tb)} ${cpExactExportNumber(formatStandingTie(p,tb))}`).join(", ");text+=`${cpFormatSpecialPrizePlace(p)}. ${p.name} (${p.fed||""}) [Rk ${cpFormatStandingRank(p)}] - ${cpExactExportPoints(p.score||0)} pts, Rtg ${Number(p.rating)||0}${spTies?`, ${spTies}`:""}\\n`;',
)
html = replace_once(
    html,
    '<div class="design-section-title">${escapeHtml(group.name)}</div>${group.players.length?`<table class="design-player-table"><thead><tr><th>Place</th><th>Name</th><th>FED</th><th>Rtg</th><th>Pts</th></tr></thead><tbody>${group.players.map((p,index)=>`<tr><td>${index+1}</td><td><b>${escapeHtml(p.name)}</b></td><td>${escapeHtml(p.fed||"")}</td><td>${Number(p.rating)||0}</td><td>${Number(p.score||0).toFixed(1)}</td></tr>`).join("")}</tbody></table>`:"<p>No eligible players.</p>"}',
    '<div class="design-section-title">${escapeHtml(group.name)}</div>${group.note?`<p class="cp-pdf-prize-note" role="status">${escapeHtml(group.note)}</p>`:""}${group.players.length?`<table class="design-player-table"><thead><tr><th>Place</th><th>Rk</th><th>Name</th><th>FED</th><th>Rtg</th><th>Pts</th>${(result.tieList||[]).map(tb=>`<th>${escapeHtml(cpExactTieBreakLabel(tb))}</th>`).join("")}</tr></thead><tbody>${group.players.map(p=>`<tr><td>${escapeHtml(cpFormatSpecialPrizePlace(p))}</td><td>${escapeHtml(cpFormatStandingRank(p))}</td><td><b>${escapeHtml(p.name)}</b></td><td>${escapeHtml(p.fed||"")}</td><td>${Number(p.rating)||0}</td><td>${escapeHtml(cpExactExportPoints(p.score||0))}</td>${(result.tieList||[]).map(tb=>`<td>${escapeHtml(cpExactExportNumber(formatStandingTie(p,tb)))}</td>`).join("")}</tr>`).join("")}</tbody></table>`:"<p>No eligible players.</p>"}',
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


# Web registration uses structured name entry without changing the existing roster schema.
html = replace_once(html, "<input id=\"manualName\" class=\"wide\" placeholder=\"Name\">", "<input id=\"manualName\" class=\"wide\" placeholder=\"Last name\" aria-label=\"Last name\" autocomplete=\"family-name\"><input id=\"manualFirstName\" class=\"wide\" placeholder=\"First name\" aria-label=\"First name\" autocomplete=\"given-name\">")
html = replace_once(html, "async function addManualPlayer(){\n  const checked=validateRegistrationPlayerFields(\n    val(\"manualName\"),val(\"manualRating\"),val(\"manualFide\"),val(\"manualBirth\")", "function cpRosterName(last,first,fallback=\"\"){\n  const clean=value=>String(value??\"\").replace(/\\s+/g,\" \").trim();\n  const surname=clean(last),given=clean(first);\n  return surname&&given?`${surname}, ${given}`:clean(fallback)||surname||given;\n}\nasync function addManualPlayer(){\n  const checked=validateRegistrationPlayerFields(\n    cpRosterName(val(\"manualName\"),val(\"manualFirstName\")),val(\"manualRating\"),val(\"manualFide\"),val(\"manualBirth\")")
html = replace_once(html, "raw?.name,\n    raw?.rating ?? raw?.fideRating ?? 0,", "cpRosterName(raw?.lastName??raw?.surname,raw?.firstName??raw?.givenName,raw?.name),\n    raw?.rating ?? raw?.fideRating ?? 0,")
html = replace_once(html, "const nameHeaderAliases=[\"name\",\"player\",\"playerName\",\"fullName\"].map(normalizeCsvHeader);\n  if(!nameHeaderAliases.some(alias=>index[alias]!==undefined)){", "const nameHeaderAliases=[\"name\",\"player\",\"playerName\",\"fullName\"].map(normalizeCsvHeader);\n  const lastAliases=[\"lastName\",\"surname\",\"familyName\",\"Фамилия\"];\n  const firstAliases=[\"firstName\",\"givenName\",\"forename\",\"Име\"];\n  const hasHeader=aliases=>aliases.some(alias=>index[normalizeCsvHeader(alias)]!==undefined);\n  if(!hasHeader(nameHeaderAliases) && !(hasHeader(lastAliases)&&hasHeader(firstAliases))){")
html = replace_once(html, "const name=field(row,\"name\",\"player\",\"playerName\",\"fullName\");", "const name=cpRosterName(field(row,...lastAliases),field(row,...firstAliases),field(row,\"name\",\"player\",\"playerName\",\"fullName\"));")
html = replace_once(html, "name:[\"Name\",\"Име\"],\n    fideId:", "name:[\"Name\",\"Име\"],\n    lastName:[\"Last name\",\"Surname\",\"Family name\",\"Фамилия\"],\n    firstName:[\"First name\",\"Given name\",\"Forename\",\"Име\"],\n    fideId:")
html = replace_once(html, "if(hasAlias(n,aliases.name) &&", "if((hasAlias(n,aliases.name)||(hasAlias(n,aliases.lastName)&&hasAlias(n,aliases.firstName))) &&")
html = replace_once(html, "const nameCol=findAlias(header,aliases.name);", "const nameCol=findAlias(header,aliases.name);\n  const lastNameCol=findAlias(header,aliases.lastName);\n  const firstNameCol=findAlias(header,aliases.firstName);")
html = replace_once(html, "const name=String(row[nameCol]||\"\").trim();", "const name=cpRosterName(row[lastNameCol],row[firstNameCol],row[nameCol]);")
html = replace_once(html, "setVal(\"specialPrizePlaces\",normalizeSpecialPrizePlaces(config.places));", "if(document.activeElement!==document.getElementById(\"specialPrizePlaces\"))setVal(\"specialPrizePlaces\",normalizeSpecialPrizePlaces(config.places));")
html = replace_once(html, "function generateSpecialPrizes(){\n  saveSpecialPrizeConfig();", "function generateSpecialPrizes(){\n  // Read the live numeric input even if it has not lost focus yet.\n  const enteredPlaces=normalizeSpecialPrizePlaces(val(\"specialPrizePlaces\"));\n  saveSpecialPrizeConfig();\n  getSpecialPrizeConfig().places=enteredPlaces;\n  setVal(\"specialPrizePlaces\",enteredPlaces);")
# Clear both manual fields on every successful add (Swiss and Round Robin).
if html.count('setVal("manualName","");') != 2:
    raise SystemExit("Expected both manual-entry reset hooks")
html = html.replace('setVal("manualName","");', 'setVal("manualName","");setVal("manualFirstName","");')


# The standings calculation exposes the fixed pairing number as row.id and
# the already-resolved competition rank as beta69FinalRank. The legacy PDF
# template read registration-only fields and printed the row index instead.
# Reuse both canonical values; do not recalculate ranks or change the tie policy.
html = replace_once(
    html,
    '      const sno=Number(p.pairingNumber||p.pairingNo)||"";',
    '      const sno=Number(p.id)||"";',
)
html = replace_once(
    html,
    '        <td class="x-num">${i+1}</td>\n        <td class="x-sno">${sno}</td>',
    '        <td class="x-num">${escapeHtml(cpFormatStandingRank(p,i))}</td>\n        <td class="x-sno">${sno}</td>',
)

# Optional age-category column in the Web standings PDF and fixed-width TXT.
html = replace_once(html, "function buildPrintReport(kind){", "function buildPrintReport(kind,options={}){")
html = replace_once(html, "const st=refreshFinalStandings(),ties=st.tieList||[];\n    const declared=", "const st=refreshFinalStandings(),ties=st.tieList||[];\n    const ageCategory=options.ageCategory?cpStandingsAgeCategoryLookup():null;\n    const declared=")
html = replace_once(html, "${ties.map(tb=>`<td class=\"x-center\">${escapeHtml(cpExactExportNumber(formatStandingTie(p,tb)))}</td>`).join(\"\")}", "${ties.map(tb=>`<td class=\"x-center\">${escapeHtml(cpExactExportNumber(formatStandingTie(p,tb)))}</td>`).join(\"\")}${ageCategory?`<td class=\"x-age-category\">${escapeHtml(ageCategory(p))}</td>`:\"\"}")
html = replace_once(html, "<th class=\"x-points\">Pts</th>${heads}", "<th class=\"x-points\">Pts</th>${heads}${ageCategory?'<th class=\"x-age-category\">Age cat.</th>':\"\"}")
html = replace_once(html, "function buildFixedText(st,bg=false){", "function buildFixedText(st,bg=false,options={}){")
html = replace_once(html, "    let text=String(name).toUpperCase()+'\\n'+(bg?'КРАЙНО КЛАСИРАНЕ':'FINAL STANDINGS')+'\\n';", "    const ageCategory=options.ageCategory?cpStandingsAgeCategoryLookup():null,ageW=12;\n    let text=String(name).toUpperCase()+'\\n'+(bg?'КРАЙНО КЛАСИРАНЕ':'FINAL STANDINGS')+'\\n';")
html = replace_once(html, "ties.forEach(tb=>text+=padFn(typeof shortTieBreakLabel==='function'?shortTieBreakLabel(tb):tb,tbW)); text+='\\n';", "ties.forEach(tb=>text+=padFn(typeof shortTieBreakLabel==='function'?shortTieBreakLabel(tb):tb,tbW)); if(ageCategory)text+=padFn(bg?'Възр. гр.':'Age cat.',ageW); text+='\\n';")
html = replace_once(html, "text+='-'.repeat(rankW+nameW+fedW+rtgW+ptsW+ties.length*tbW)+'\\n';", "text+='-'.repeat(rankW+nameW+fedW+rtgW+ptsW+ties.length*tbW+(ageCategory?ageW:0))+'\\n';")
html = replace_once(html, "ties.forEach(tb=>text+=padFn(typeof formatStandingTie==='function'?formatStandingTie(p,tb):tbValue(p,tb),tbW));text+='\\n';", "ties.forEach(tb=>text+=padFn(typeof formatStandingTie==='function'?formatStandingTie(p,tb):tbValue(p,tb),tbW));if(ageCategory)text+=padFn(ageCategory(p),ageW);text+='\\n';")
# Keep the cutoff in the tournament, including for previously saved tournaments.
html = replace_once(html, '        <div class="special-prize-select-tools"', '''        <div id="youthCutoffSettings">
          <label>Youth age cutoff
            <select id="youthCutoff" aria-describedby="youthCutoffHelp" onchange="saveSpecialPrizeConfig()">
              <option value="calendar">Calendar year</option>
              <option value="firstDay">Age on first day</option>
            </select>
          </label>
          <div id="youthCutoffHelp" aria-live="polite"></div>
          <label class="youth-prize-option">
            <input id="allowHigherYouthGroups" type="checkbox" aria-describedby="higherYouthHelp" onchange="saveSpecialPrizeConfig()">
            <span>Allow younger players to compete in higher age groups</span>
          </label>
          <div id="higherYouthHelp">For example, a U14 player can also rank in U16 and U18 if those groups are selected.</div>
        </div>
        <div class="special-prize-select-tools"''')
html = replace_once(html, 'function renderSpecialPrizeSettings(){\n  const config=getSpecialPrizeConfig();',
                    'function renderSpecialPrizeSettings(){\n  const config=getSpecialPrizeConfig();\n  cpRenderYouthCutoff(config);')
html = replace_once(html, 'function saveSpecialPrizeConfig(){\n  const config=getSpecialPrizeConfig();',
                    '''function saveSpecialPrizeConfig(){
  const config=getSpecialPrizeConfig();
  config.youthCutoff=val("youthCutoff")==="firstDay"?"firstDay":"calendar";
  config.allowHigherYouthGroups=document.getElementById("allowHigherYouthGroups").checked;
  cpRenderYouthCutoff(config);''')
youth_code = Path(__file__).with_name("youth-eligibility.js").read_text(encoding="utf-8")
youth_start = html.index("function specialPrizeAgeCategories(config){")
youth_end = html.index("  const seniors=[65,50]", youth_start)
html = replace_once(html, html[youth_start:youth_end], youth_code + '''
function specialPrizeAgeCategories(config){
  const year=specialPrizeYear();
  const picked=new Set(config.ages||[]);
  const output=cpYouthCutoff(config).groups;
''')


# TXT keeps bye types in the opponent field even when results are hidden.
# Reserve enough space for each choice before applying fixed-width formatting.
html = replace_once(html, 'function pairingsExportTextColumns(options){', '''
const cpArbiterTextChoices = "[ ] 1-0 [ ] ½-½ [ ] 0-1";
function cpPairingsTextValue(row,key,options){
  if(!row.black){
    const code=String(row.result||"").trim().toUpperCase();
    const bye=isByeResult(code)||/^(BYE|0[.,]5 BYE)$/.test(code);
    if(key==="blackName")return bye ? code : cpExactPlayerName(row,"black");
    if(key.startsWith("black") || (key==="result" && bye))return "";
  }
  if(key==="result" && options.resultMode==="boxes"){
    return row.white && row.black ? cpArbiterTextChoices : "";
  }
  return pairingsExportClassicValue(row,key,options);
}
function pairingsExportTextColumns(options){''')
html = replace_once(html, 'key:"result",label:"Res.",w:7,a:"center"',
                    'key:"result",label:"Res.",w:options.resultMode==="boxes"?cpArbiterTextChoices.length:7,a:"center"')
html = replace_once(html, 'peTextFit(pairingsExportClassicValue(r,c.key,options),c.w,c.a)',
                    'peTextFit(cpPairingsTextValue(r,c.key,options),c.w,c.a)')

# Optional age category in the registration Participants TXT report.
html = replace_once(html, "function exportParticipantsTxt(){\n  return withExportLanguage(()=>{\n  const a=[...getCurrentTournament().players].sort((x,y)=>y.rating-x.rating);if(!a.length){appAlert(\"No players to export.\");return}", "function cpBuildParticipantsExportText(options={}){\n  const a=[...getCurrentTournament().players].sort((x,y)=>y.rating-x.rating);if(!a.length)return \"\";\n  const ageCategory=options.ageCategory?cpStandingsAgeCategoryLookup():null;")
html = replace_once(html, "pad(\"Fide Id\",13)+\"Birth\\r\\n\"+\"-\".repeat(80)+\"\\r\\n\";", "pad(\"Fide Id\",13)+(ageCategory?pad(\"Birth\",13)+\"Age cat.\":\"Birth\")+\"\\r\\n\"+\"-\".repeat(ageCategory?100:80)+\"\\r\\n\";")
html = replace_once(html, "+(p.birth===\"-\"?\"\":p.birth)+\"\\r\\n\");", "+(ageCategory?pad(p.birth===\"-\"?\"\":p.birth,13)+ageCategory(p):(p.birth===\"-\"?\"\":p.birth))+\"\\r\\n\");")
html = replace_once(html, "  printTextReport(text,\"Participants\");\n  });\n}", "  return text;\n}\nfunction exportParticipantsTxt(){\n  return withExportLanguage(()=>{\n    const text=cpBuildParticipantsExportText();\n    if(!text){appAlert(\"No players to export.\");return;}\n    printTextReport(text,\"Participants\");\n  });\n}")

# Remove the legacy branding/timestamp footer from shared PDF report markup.
html = replace_once(html, "  const footer=`<div class=\"print-footer\">♟ Tournament Manager & Publisher • ${new Date().toLocaleString(\"bg-BG\",{hour12:false})}</div></div>`;", "  const footer=`</div>`;")

# Refresh the quick-result palette when a round has no boards (reset, delete,
# or tournament/round switch). The pinned renderer only selected a board
# when the list was nonempty, leaving the previous player names and score.
html = replace_once(
    html,
    '  if(!boards.length){selectedLiveBoardIndex=0;return;}\n  selectedLiveBoardIndex=Math.max(0,Math.min(index,boards.length-1));',
    '  if(!boards.length){selectedLiveBoardIndex=0;updateResultPaletteSelection();return;}\n  selectedLiveBoardIndex=Math.max(0,Math.min(index,boards.length-1));',
)
html = replace_once(
    html,
    '      selectLivePairingBoard(selectedLiveBoardIndex);\n    }\n  }else{\n    // rating cells and player names',
    '      selectLivePairingBoard(selectedLiveBoardIndex);\n    }else{\n      selectLivePairingBoard(0);\n    }\n  }else{\n    // rating cells and player names',
)

# =========================================================================
# Standings score/decimal normalization, explicit shared ranks, and
# Safari-safe synchronous print / delayed Blob download hardening.
# =========================================================================
html = replace_once(
    html,
    """function cpExactExportPoints(value){
  const raw=String(value??"").trim();
  const parsed=Number(raw.replace("½",".5").replace(",","."));
  if(!Number.isFinite(parsed))return raw;
  const whole=Math.trunc(parsed),frac=Math.round((parsed-whole)*100)/100;
  if(Math.abs(frac)<1e-9)return String(whole);
  if(Math.abs(frac-0.5)<1e-9)return `${whole?whole:""}½`;
  return String(parsed).replace(".",",");
}
function cpExactExportNumber(value){
  if(value===null||value===undefined||value==="")return "";
  return String(value).replace(".",",");
}""",
    """function cpParseNumericScore(value){
  if(typeof value==="number")return Number.isFinite(value)?value:NaN;
  if(value===null||value===undefined)return NaN;
  const raw=String(value).replace(/\\u00A0/g," ").replace(/[\\u2212\\u2013\\u2014]/g,"-").trim();
  if(!raw)return NaN;
  const half=raw.match(/^([+-])?\\s*(?:(\\d+)\\s*)?(?:[½\\u00BD]|1\\s*[/⁄]\\s*2)$/);
  if(half){
    const sign=half[1]==="-"?-1:1;
    const whole=half[2]?Number(half[2]):0;
    return sign*(whole+0.5);
  }
  const normalized=raw.replace(/\\s+/g,"").replace(",",".");
  if(!/^[+-]?(?:\\d+\\.?\\d*|\\.\\d+)$/.test(normalized))return NaN;
  const parsed=Number(normalized);
  return Number.isFinite(parsed)?parsed:NaN;
}
function cpNormalizeHalfPointScore(value){
  const parsed=cpParseNumericScore(value);
  if(!Number.isFinite(parsed))return NaN;
  const snapped=Math.round(parsed*2)/2;
  if(Math.abs(parsed-snapped)<1e-6)return Object.is(snapped,-0)?0:snapped;
  const rounded=Math.round(parsed*1000)/1000;
  return Object.is(rounded,-0)?0:rounded;
}
function cpExactExportPoints(value){
  const normalized=cpNormalizeHalfPointScore(value);
  if(!Number.isFinite(normalized))return String(value??"").trim();
  return normalized.toFixed(1);
}
function cpExactExportNumber(value){
  if(value===null||value===undefined||value==="")return "";
  const parsed=typeof value==="number"?(Number.isFinite(value)?value:NaN):cpParseNumericScore(value);
  if(!Number.isFinite(parsed))return String(value).replace(/,/g,".");
  return String(value).trim().replace(/,/g,".");
}
function cpFormatStandingRank(player,index=0){
  const rank=window.cpBeta69?.rankOf?window.cpBeta69.rankOf(player,index):(Number(player?.beta69FinalRank)||Number(index)+1);
  return player?.beta69Tied?`${rank}=`:String(rank);
}
function cpFormatSpecialPrizePlace(player){
  const place=player?.specialPrizePlace;
  if(place===undefined||place===null||place==="")return "";
  return player?.specialPrizeTied?`${place}=`:String(place);
}
function cpRecordExportTelemetry(entry){
  try{
    const list=Array.isArray(window.__cpExportTelemetry)?window.__cpExportTelemetry:[];
    const record={ts:new Date().toISOString(),...entry};
    list.push(record);
    if(list.length>50)list.splice(0,list.length-50);
    window.__cpExportTelemetry=list;
    if(typeof CustomEvent==="function")window.dispatchEvent(new CustomEvent("cp:export-telemetry",{detail:record}));
  }catch(_){}
}
function cpSafeWindowPrint(label="report"){
  if(window.__cpLegacyPrintBusy){
    cpRecordExportTelemetry({action:"print",status:"blocked-reentrant",label});
    return false;
  }
  window.__cpLegacyPrintBusy=true;
  let cleaned=false,timer=0,armTimer=0;
  const ua=String(navigator?.userAgent||"");
  const isSafari=/Safari/i.test(ua)&&!/(Chrome|Chromium|CriOS|Edg|EdgiOS|OPR|OPiOS|Firefox|FxiOS)/i.test(ua);
  const finish=()=>{
    if(cleaned)return;
    cleaned=true;
    clearTimeout(timer);
    clearTimeout(armTimer);
    try{window.removeEventListener("afterprint",finish);}catch(_){}
    try{window.removeEventListener("focus",finish);}catch(_){}
    try{window.removeEventListener("pointerdown",finish);}catch(_){}
    window.__cpLegacyPrintBusy=false;
  };
  try{
    try{document.activeElement?.blur?.();}catch(_){}
    if(document.body)void document.body.offsetHeight;
    window.addEventListener("afterprint",finish,{once:true});
    if(isSafari){
      armTimer=setTimeout(()=>{
        if(cleaned)return;
        try{window.addEventListener("focus",finish,{once:true});}catch(_){}
        try{window.addEventListener("pointerdown",finish,{once:true});}catch(_){}
      },600);
    }
    cpRecordExportTelemetry({action:"print",status:"started",label});
    window.print();
    cpRecordExportTelemetry({action:"print",status:"completed",label});
    timer=setTimeout(finish,60000);
    return true;
  }catch(err){
    finish();
    const msg=err?.message||String(err);
    cpRecordExportTelemetry({action:"print",status:"error",label,error:msg});
    try{if(typeof appAlert==="function")appAlert("Could not open the print dialog: "+msg,"Print","error");}catch(_){}
    return false;
  }
}
function cpSafeDownloadBlob(blob,fileName,revokeDelayMs=60000){
  const label=String(fileName||"download");
  const maxBytes=25*1024*1024;
  if(blob&&blob.size>maxBytes){
    const msg="Export exceeds the safe browser download limit (25 MB).";
    cpRecordExportTelemetry({action:"download",status:"error",label,bytes:blob.size,error:msg});
    try{if(typeof appAlert==="function")appAlert(msg,"Export","error");}catch(_){}
    return false;
  }
  let url="",a=null;
  try{
    url=URL.createObjectURL(blob);
    a=document.createElement("a");
    a.href=url;a.download=label;a.style.display="none";
    document.body.appendChild(a);
    cpRecordExportTelemetry({action:"download",status:"started",label,bytes:blob?.size||0});
    a.click();
    cpRecordExportTelemetry({action:"download",status:"completed",label,bytes:blob?.size||0});
    const capturedUrl=url,capturedLink=a;
    setTimeout(()=>{try{capturedLink.remove();}catch(_){}try{URL.revokeObjectURL(capturedUrl);}catch(_){}},revokeDelayMs);
    return true;
  }catch(err){
    try{a?.remove();}catch(_){}
    if(url)try{URL.revokeObjectURL(url);}catch(_){}
    const msg=err?.message||String(err);
    cpRecordExportTelemetry({action:"download",status:"error",label,error:msg});
    try{if(typeof appAlert==="function")appAlert("Could not download file: "+msg,"Export","error");}catch(_){}
    return false;
  }
}""",
)

html = replace_once(
    html,
    """function formatStandingTie(player, tie){
  const v=standingTieBreakValue(player,tie);
  if(!tie || tie==="None") return "";

  const id=tieBreakId(tie);

  // Display formatting only. Sorting always uses the full numeric tie-break
  // value from standingTieBreakValue(); never round a value before ranking.
  // FIDE Buchholz-family values are shown to one decimal for a stable table
  // layout (12.0, 12.5), while Sonneborn-Berger/AOB are shown to two decimals
  // (11.00, 9.25). Ratings-based ARO/TPR-style criteria keep FIDE integer
  // rounding where the criterion requires it.
  if(id===85 || String(tie).includes("Average of Opponents' Buchholz")){
    return Number(v).toFixed(2);
  }
  if(id===84){
    return Number(v).toFixed(1);
  }
  if(id===80 || id===88){
    return String(fideRoundHalfUp(v));
  }

  return Number.isInteger(Number(v)) ? String(Number(v)) : Number(v).toFixed(1);
}""",
    """function formatStandingTie(player, tie){
  const v=standingTieBreakValue(player,tie);
  if(!tie || tie==="None") return "";

  const text=String(tie).trim();
  const id=tieBreakId(text);
  const num=Number.isFinite(Number(v))?Number(v):0;
  const clean=Object.is(num,-0)?0:num;

  // Consistent ASCII decimal separator (`.`) across UI, TXT, and PDF exports.
  if(id===85 || id===77 || /Sonneborn|Average of Opponents'?\\s+Buchholz|\\bSB(?:[:/\\-\\s]|$)|\\bAOB(?:[:/\\-\\s]|$)/i.test(text)){
    return clean.toFixed(2);
  }
  if(id===84 || id===86 || id===87 || /Buchholz|\\bBH(?:[:/\\-\\s]|$)|\\bFB(?:[:/\\-\\s]|$)|Progressive|\\bPS(?:[:/\\-\\s]|$)|Koya|\\bKS(?:[:/\\-\\s]|$)/i.test(text)){
    return clean.toFixed(1);
  }
  if(id===80 || id===88 || /Average Rating of Opponents|Performance Tie-Break|\\bARO(?:[:/\\-\\s]|$)|\\bTPR(?:[:/\\-\\s]|$)|\\bPTP(?:[:/\\-\\s]|$)|\\bAPRO(?:[:/\\-\\s]|$)|\\bAPPO(?:[:/\\-\\s]|$)/i.test(text)){
    return String(fideRoundHalfUp(clean));
  }
  const rounded=Math.round(clean);
  return Math.abs(clean-rounded)<1e-9 ? String(Object.is(rounded,-0)?0:rounded) : clean.toFixed(1);
}""",
)

# Normalized half-point scores in Standings UI & explicit shared-rank title attribute
html = replace_once(
    html,
    '        <td class="final-place">${rankDisplay}</td>',
    '        <td class="final-place"${p.beta69Tied?\' title="Shared rank (exact tie after all configured tie-breaks)"\':""}>${escapeHtml(rankDisplay)}</td>',
)
html = replace_once(
    html,
    '        <td class="final-points">${Number(p.score||0).toFixed(1)}</td>',
    '        <td class="final-points">${escapeHtml(cpExactExportPoints(p.score||0))}</td>',
)
html = replace_once(
    html,
    """,fed=p.fed?` ${p.fed}`:'';
      text+=`${prefix} ${typeof standingPlayerDisplayName==='function'?standingPlayerDisplayName(p):p.name}${fed} — ${Number(p.score||0).toFixed(1)}`;""",
    """,fed=p.fed?` ${p.fed}`:'';
      const pts=typeof cpExactExportPoints==='function'?cpExactExportPoints(p.score||0):Number(p.score||0).toFixed(1);
      text+=`${prefix} ${typeof standingPlayerDisplayName==='function'?standingPlayerDisplayName(p):p.name}${fed} — ${pts}`;""",
)
html = replace_once(
    html,
    "st.players.forEach((p,i)=>{text+=padFn(rankOf(p,i),rankW)+padFn(typeof standingPlayerDisplayName==='function'?standingPlayerDisplayName(p):p.name,nameW)+padFn(p.fed||'',fedW)+padFn(p.rating||0,rtgW)+padFn(Number(p.score||0).toFixed(1),ptsW);",
    "st.players.forEach((p,i)=>{const rankLabel=typeof cpFormatStandingRank==='function'?cpFormatStandingRank(p,i):(p?.beta69Tied?`${rankOf(p,i)}=`:String(rankOf(p,i)));const ptsLabel=typeof cpExactExportPoints==='function'?cpExactExportPoints(p.score||0):Number(p.score||0).toFixed(1);text+=padFn(rankLabel,rankW)+padFn(typeof standingPlayerDisplayName==='function'?standingPlayerDisplayName(p):p.name,nameW)+padFn(p.fed||'',fedW)+padFn(p.rating||0,rtgW)+padFn(ptsLabel,ptsW);",
)
html = replace_once(
    html,
    """    const fed=p.fed?` ${p.fed}`:"";

    text+=`${prefix} ${standingPlayerDisplayName(p)}${fed} — ${Number(p.score||0).toFixed(1)}`;""",
    """    const fed=p.fed?` ${p.fed}`:"";

    text+=`${prefix} ${standingPlayerDisplayName(p)}${fed} — ${cpExactExportPoints(p.score||0)}`;""",
)

# Eliminate async setTimeout(()=>window.print(),30) inside legacy print flows
html = replace_once(
    html,
    "async function runPairingsExport(){",
    "function runPairingsExport(){",
)
assert html.count("setTimeout(()=>window.print(),30)") == 8, f"Expected 8 setTimeout print calls, found {html.count('setTimeout(()=>window.print(),30)')}"
html = html.replace("setTimeout(()=>window.print(),30)", "cpSafeWindowPrint('legacy-report')")

# Delay URL.revokeObjectURL in all legacy Blob downloads so Safari never aborts downloads
for before_dl, after_dl in (
    (
        "const url=URL.createObjectURL(blob),a=document.createElement(\"a\");\n  a.href=url;a.download=fileName;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);",
        "cpSafeDownloadBlob(blob,fileName);",
    ),
    (
        "const blob=new Blob([\"\\uFEFF\",text],{type:\"text/plain;charset=utf-8\"}),url=URL.createObjectURL(blob),a=document.createElement(\"a\");\n  a.href=url;a.download=`${safeFileName(data.currentTournament)}_${suffix}.txt`;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);",
        "const blob=new Blob([\"\\uFEFF\",text],{type:\"text/plain;charset=utf-8\"});\n  cpSafeDownloadBlob(blob,`${safeFileName(data.currentTournament)}_${suffix}.txt`);",
    ),
    (
        "const blob=new Blob([JSON.stringify(pack,null,2)],{type:\"application/json\"}),url=URL.createObjectURL(blob),a=document.createElement(\"a\");\n  a.href=url;a.download=\"chess-publisher_Backup.json\";a.click();URL.revokeObjectURL(url);",
        "const blob=new Blob([JSON.stringify(pack,null,2)],{type:\"application/json\"});\n  cpSafeDownloadBlob(blob,\"chess-publisher_Backup.json\");",
    ),
    (
        "const url=URL.createObjectURL(blob),a=document.createElement(\"a\");\n    a.href=url;a.download=`${safeFileName(data.currentTournament)}_Gacrux_R${range.fromRound}-R${range.toRound}.trfx`;a.click();URL.revokeObjectURL(url);",
        "cpSafeDownloadBlob(blob,`${safeFileName(data.currentTournament)}_Gacrux_R${range.fromRound}-R${range.toRound}.trfx`);",
    ),
    (
        "const url=URL.createObjectURL(blob),a=document.createElement(\"a\");\n    a.href=url;a.download=fileName;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);",
        "cpSafeDownloadBlob(blob,fileName);",
    ),
    (
        "const url=URL.createObjectURL(blob),a=document.createElement(\"a\");a.href=url;a.download=result.suggestedName;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);",
        "cpSafeDownloadBlob(blob,result.suggestedName);",
    ),
    (
        "const blob=new Blob([result.text],{type:'text/plain;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=fileName;a.click();URL.revokeObjectURL(url);",
        "const blob=new Blob([result.text],{type:'text/plain;charset=utf-8'});cpSafeDownloadBlob(blob,fileName);",
    ),
):
    html = replace_once(html, before_dl, after_dl)
# Catch remaining multi-line synchronous revokeObjectURL calls inside document.body.appendChild(a) blocks
remaining_sync_revoke = "document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);"
html = html.replace(
    remaining_sync_revoke,
    "document.body.appendChild(a);a.click();const __cpUrl=url,__cpLink=a;setTimeout(()=>{try{__cpLink.remove();}catch(_){}try{URL.revokeObjectURL(__cpUrl);}catch(_){}},60000);",
)
assert not re.search(r"a\.click\(\);(?:a\.remove\(\);)?URL\.revokeObjectURL\(url\);", html), "Found remaining synchronous URL.revokeObjectURL(url) call!"

# Safari/iOS viewport safe-area and Web App metadata
html = replace_once(
    html,
    '<meta name="viewport" content="width=device-width, initial-scale=1.0">',
    '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">\n'
    '<meta name="apple-mobile-web-app-capable" content="yes">\n'
    '<meta name="apple-mobile-web-app-status-bar-style" content="default">\n'
    '<meta name="apple-mobile-web-app-title" content="Chess-Publisher">\n'
    '<meta name="format-detection" content="telephone=no">',
)

# Safari IndexedDB recovery: reset cached Promise on close/versionchange/error/blocked
# and retry once on InvalidStateError after Safari closes a backgrounded handle.
html = replace_once(
    html,
    '''    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error||new Error("IndexedDB open failed."));
  });

  return idbPromise;''',
    '''    req.onblocked=()=>{
      idbPromise=null;
      reject(new Error("IndexedDB open was blocked by another tab."));
    };
    req.onsuccess=()=>{
      const db=req.result;
      db.onclose=()=>{idbPromise=null;};
      db.onversionchange=()=>{try{db.close();}catch(_){}idbPromise=null;};
      resolve(db);
    };
    req.onerror=()=>{
      idbPromise=null;
      reject(req.error||new Error("IndexedDB open failed."));
    };
  });

  return idbPromise;''',
)
html = replace_once(
    html,
    '''async function idbWriteSnapshot(snapshot){
  const db=await openAppDb();

  return new Promise((resolve,reject)=>{
    const tx=db.transaction(IDB_STORE_NAME,"readwrite");
    const store=tx.objectStore(IDB_STORE_NAME);
    store.put(snapshot,IDB_STATE_KEY);

    tx.oncomplete=()=>resolve(true);
    tx.onerror=()=>reject(tx.error||new Error("IndexedDB save failed."));
    tx.onabort=()=>reject(tx.error||new Error("IndexedDB save was aborted."));
  });
}

async function idbReadSnapshot(){
  const db=await openAppDb();

  return new Promise((resolve,reject)=>{
    const tx=db.transaction(IDB_STORE_NAME,"readonly");
    const store=tx.objectStore(IDB_STORE_NAME);
    const req=store.get(IDB_STATE_KEY);

    req.onsuccess=()=>resolve(req.result||null);
    req.onerror=()=>reject(req.error||new Error("IndexedDB read failed."));
  });
}''',
    '''function cpIsIdbClosedError(err){
  return err?.name==="InvalidStateError"||/closing|closed/i.test(String(err?.message||""));
}

async function idbWriteSnapshot(snapshot,retried=false){
  try{
    const db=await openAppDb();
    return await new Promise((resolve,reject)=>{
      let tx;
      try{tx=db.transaction(IDB_STORE_NAME,"readwrite");}catch(err){reject(err);return;}
      const store=tx.objectStore(IDB_STORE_NAME);
      store.put(snapshot,IDB_STATE_KEY);

      tx.oncomplete=()=>resolve(true);
      tx.onerror=()=>reject(tx.error||new Error("IndexedDB save failed."));
      tx.onabort=()=>reject(tx.error||new Error("IndexedDB save was aborted."));
    });
  }catch(err){
    if(!retried&&cpIsIdbClosedError(err)){
      idbPromise=null;
      return idbWriteSnapshot(snapshot,true);
    }
    throw err;
  }
}

async function idbReadSnapshot(retried=false){
  try{
    const db=await openAppDb();
    return await new Promise((resolve,reject)=>{
      let tx;
      try{tx=db.transaction(IDB_STORE_NAME,"readonly");}catch(err){reject(err);return;}
      const store=tx.objectStore(IDB_STORE_NAME);
      const req=store.get(IDB_STATE_KEY);

      req.onsuccess=()=>resolve(req.result||null);
      req.onerror=()=>reject(req.error||new Error("IndexedDB read failed."));
    });
  }catch(err){
    if(!retried&&cpIsIdbClosedError(err)){
      idbPromise=null;
      return idbReadSnapshot(true);
    }
    throw err;
  }
}''',
)
html = replace_once(
    html,
    '''    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error||new Error("FIDE cache open failed."));
  });

  return fideCacheDbPromise;''',
    '''    req.onblocked=()=>{
      fideCacheDbPromise=null;
      reject(new Error("FIDE cache open was blocked by another tab."));
    };
    req.onsuccess=()=>{
      const db=req.result;
      db.onclose=()=>{fideCacheDbPromise=null;};
      db.onversionchange=()=>{try{db.close();}catch(_){}fideCacheDbPromise=null;};
      resolve(db);
    };
    req.onerror=()=>{
      fideCacheDbPromise=null;
      reject(req.error||new Error("FIDE cache open failed."));
    };
  });

  return fideCacheDbPromise;''',
)

# Safari popup-blocker hardening: pre-open blank tab synchronously before async Chess-Results link requests
html = replace_once(
    html,
    '''    if(!window.chrome?.webview?.postMessage){
      const auth=await chessResultsLocalJson("/chessresults/delete-authorize",{key:oldKey,clientId:cr.clientId});
      if(!auth?.canDelete) throw new Error(auth?.reason||"Chess-Results deletion was not authorized for this local tournament.");
      if(auth?.alreadyDeleted){
        const verified=await chessResultsLocalJson("/chessresults/unlink",{key:oldKey,clientId:cr.clientId,serverError:""});
        if(!verified?.canUnlink) throw new Error(verified?.reason||"The already-deleted tournament could not be released locally.");
      }else{
        if(!auth?.adminUrl) throw new Error("Chess-Results did not return authenticated Admin access.");
        window.open(auth.adminUrl,"_blank","noopener");
        chessResultsLog(`Authenticated Admin page opened for TNR ${oldKey}. Portable mode cannot auto-click the destructive server button; delete it there, then use Unlink deleted tournament.`,"warn");
        setChessResultsUiMessage("Authenticated Admin page opened. In portable/browser mode, click Delete Tournament there, then use Unlink deleted tournament.","warn");
        return;
      }
    }''',
    '''    if(!window.chrome?.webview?.postMessage){
      let __cpPopup=null;
      try{__cpPopup=window.open("","_blank");}catch(_){}
      let auth;
      try{
        auth=await chessResultsLocalJson("/chessresults/delete-authorize",{key:oldKey,clientId:cr.clientId});
      }catch(err){
        try{if(__cpPopup&&!__cpPopup.closed)__cpPopup.close();}catch(_){}
        throw err;
      }
      if(!auth?.canDelete){
        try{if(__cpPopup&&!__cpPopup.closed)__cpPopup.close();}catch(_){}
        throw new Error(auth?.reason||"Chess-Results deletion was not authorized for this local tournament.");
      }
      if(auth?.alreadyDeleted){
        try{if(__cpPopup&&!__cpPopup.closed)__cpPopup.close();}catch(_){}
        const verified=await chessResultsLocalJson("/chessresults/unlink",{key:oldKey,clientId:cr.clientId,serverError:""});
        if(!verified?.canUnlink) throw new Error(verified?.reason||"The already-deleted tournament could not be released locally.");
      }else{
        if(!auth?.adminUrl){
          try{if(__cpPopup&&!__cpPopup.closed)__cpPopup.close();}catch(_){}
          throw new Error("Chess-Results did not return authenticated Admin access.");
        }
        if(__cpPopup&&!__cpPopup.closed){
          try{__cpPopup.opener=null;}catch(_){}
          __cpPopup.location.replace(auth.adminUrl);
        }else{
          window.open(auth.adminUrl,"_blank","noopener");
        }
        chessResultsLog(`Authenticated Admin page opened for TNR ${oldKey}. Portable mode cannot auto-click the destructive server button; delete it there, then use Unlink deleted tournament.`,"warn");
        setChessResultsUiMessage("Authenticated Admin page opened. In portable/browser mode, click Delete Tournament there, then use Unlink deleted tournament.","warn");
        return;
      }
    }''',
)
html = replace_once(
    html,
    '''  try{
    chessResultsLog(`Requesting fresh Admin access URL for TNR ${cr.key}…`,"info");
    const payload=await chessResultsLocalJson("/chessresults/admin-link",{key:cr.key,language:1});
    window.open(payload.url,"_blank","noopener");
    chessResultsLog(`Admin page opened for TNR ${cr.key}.`,"ok");
  }catch(err){''',
    '''  let __cpPopup=null;
  try{__cpPopup=window.open("","_blank");}catch(_){}
  try{
    chessResultsLog(`Requesting fresh Admin access URL for TNR ${cr.key}…`,"info");
    const payload=await chessResultsLocalJson("/chessresults/admin-link",{key:cr.key,language:1});
    if(__cpPopup&&!__cpPopup.closed){
      try{__cpPopup.opener=null;}catch(_){}
      __cpPopup.location.replace(payload.url);
    }else if(!window.open(payload.url,"_blank","noopener")){
      chessResultsLog("Browser blocked the Chess-Results Admin popup. Allow pop-ups for this site and retry.","warn");
      setChessResultsUiMessage("Browser blocked the Admin tab. Allow pop-ups for this site and click Open Admin again.","warn");
      return;
    }
    chessResultsLog(`Admin page opened for TNR ${cr.key}.`,"ok");
  }catch(err){
    try{if(__cpPopup&&!__cpPopup.closed)__cpPopup.close();}catch(_){}''',
)
html = replace_once(
    html,
    '''    chessResultsLog(`Resolving fresh Chess-Results UploadData URL for TNR ${cr.key}…`,"info");
    const payload=await chessResultsLocalJson("/chessresults/admin-link",{key:cr.key,language:1,section:"upload"});
    if(!payload?.url) throw new Error("Chess-Results did not return an UploadData URL.");
    window.open(payload.url,"_blank","noopener");''',
    '''    let __cpPopup=null;
    try{__cpPopup=window.open("","_blank");}catch(_){}
    chessResultsLog(`Resolving fresh Chess-Results UploadData URL for TNR ${cr.key}…`,"info");
    let payload;
    try{
      payload=await chessResultsLocalJson("/chessresults/admin-link",{key:cr.key,language:1,section:"upload"});
    }catch(err){
      try{if(__cpPopup&&!__cpPopup.closed)__cpPopup.close();}catch(_){}
      throw err;
    }
    if(!payload?.url){
      try{if(__cpPopup&&!__cpPopup.closed)__cpPopup.close();}catch(_){}
      throw new Error("Chess-Results did not return an UploadData URL.");
    }
    if(__cpPopup&&!__cpPopup.closed){
      try{__cpPopup.opener=null;}catch(_){}
      __cpPopup.location.replace(payload.url);
    }else if(!window.open(payload.url,"_blank","noopener")){
      chessResultsLog("Browser blocked the Chess-Results Upload Data popup. Allow pop-ups for this site and retry.","warn");
      setChessResultsUiMessage("Browser blocked the Upload Data tab. Allow pop-ups for this site and retry.","warn");
      return;
    }''',
)

# Safari clipboard fallback for Chess-Results live log copy
html = replace_once(
    html,
    '''  try{
    await navigator.clipboard.writeText(plain);
    setStatus("Chess-Results live log copied.");
  }catch{
    setStatus("Could not copy the Chess-Results live log.");
  }''',
    '''  try{
    await navigator.clipboard.writeText(plain);
    setStatus("Chess-Results live log copied.");
  }catch{
    let copied=false;
    let ta=null;
    try{
      ta=document.createElement("textarea");
      ta.value=plain;
      ta.setAttribute("readonly","true");
      ta.style.cssText="position:fixed;top:-9999px;left:-9999px;opacity:0";
      document.body.appendChild(ta);
      ta.focus();ta.select();ta.setSelectionRange(0,plain.length);
      copied=Boolean(document.execCommand&&document.execCommand("copy"));
    }catch(_){copied=false;}finally{try{ta?.remove();}catch(_){}}
    setStatus(copied?"Chess-Results live log copied.":"Could not copy the Chess-Results live log.");
  }''',
)

# Historical corrections belong to the organizer workspace only. Keep the
# desktop pin intact and fail the build if its integration points move.
html = replace_once(html, 'if(elements[vurIndex].sb > elements[globalIndex].sb)',
                    'if(elements[vurIndex].sb >= elements[globalIndex].sb)')
html = replace_once(html, '<span id="roundEditState" class="badge">Round status</span>',
    '''<span id="roundEditState" class="badge">Round status</span>
    <button type="button" id="correctGame">Correct Result…</button>
    <button type="button" id="correctionTimes">Round status…</button>
    <button type="button" id="correctionHistory">History…</button>
    <button type="button" id="correctionReturn">Active round</button>''')
html = replace_once(html, '<label>FIDE Mode</label>',
    '<label>Result corrections</label><button type="button" id="correctionSettings">Policy and deadlines…</button><label>FIDE Mode</label>')
# Retire the broad edit session, retaining the pinned public entry point.
start = html.index("async function startPreviousRoundCorrection(){")
end = html.index("function endPreviousRoundCorrection(", start)
html = html[:start] + "function startPreviousRoundCorrection(){return window.cpCorrectSelected();}\n" + html[end:]
html = replace_once(html, '  installEditWindow();ensureButton();refreshUi();', '')
start = html.index('  appAlert(', html.index('function ensureSelectedRoundEditable('))
end = html.index('  return false;', start)
html = html[:start] + """  appAlert(`Round ${selected} is locked. To change a recorded result, select the board and choose Correct Result…`);
""" + html[end:]
html = replace_once(html, '    t.pairings.liveBoards={};\n    if(resetPurgedKeys.size)',
                    '    window.cpCorrections?.reset(t,null,true);\n    t.pairings.liveBoards={};\n    if(resetPurgedKeys.size)')
html = replace_once(html, '  delete t.pairings.liveBoards[String(latest)];',
                    '  window.cpCorrections?.reset(t,latest,true);\n  delete t.pairings.liveBoards[String(latest)];')
for function, call in [('resetCurrentRoundResults', 't,selected'), ('clearAllTournamentResults', 't')]:
    offset = html.index('  if(!ok) return;', html.index('async function '+function+'(){')) + len('  if(!ok) return;')
    html = html[:offset] + '\n  window.cpCorrections?.reset(' + call + ');' + html[offset:]
html = replace_once(html, 'function isSelectedRoundEditable(){', '''function isSelectedRoundEditable(){
  if(window.cpCorrections?.locked(getCurrentTournament(),getSelectedPairingRoundNumber())) return false;''')
html = replace_once(html, '    pairing.liveBoards=prior;',
    '    pairing.liveBoards=window.cpCorrections ? cpCorrections.historical(t,round,prior) : prior;')
html = replace_once(html, '  t.pairings.liveBoards[String(round)]=boards;\n  t.pairings.round=String(round);',
    '''  t.pairings.liveBoards[String(round)]=boards;
  window.cpCorrections?.generated(t,round);
  t.pairings.round=String(round);''')
html = replace_once(html, '    tournament.pairings.liveBoards=schedule;',
    '''    tournament.pairings.liveBoards=schedule;
    for(const n of Object.keys(schedule)) window.cpCorrections?.generated(tournament,Number(n));''')
html = replace_once(html, '  function cpTrfImportedRankMap(t,throughRound,rows){',
    '''  function cpTrfImportedRankMap(t,throughRound,rows){
    if(window.cpCorrections?.active(t).some(e=>e.scope==="official" && e.round<=throughRound)) return null;''')
html = replace_once(html, '      const result=cpBuildFideTRF(version,stableCheck.throughRound,{strict:true,prevalidated:stableCheck});',
    '''      if(reportTournament!==stableCheck.t || reviewToken!==JSON.stringify(stableCheck.t.pairings.corrections))
        throw new Error("Correction history changed. Review the report again.");
      const result=pending?.size
        ? cpCorrections.rating(stableCheck.t,stableCheck.throughRound,()=>{
            const projected=cpValidateFideTRF(version,stableCheck.throughRound,{strict:true,syncUi:false});
            return cpBuildFideTRF(version,stableCheck.throughRound,{strict:true,prevalidated:projected});
          })
        : cpBuildFideTRF(version,stableCheck.throughRound,{strict:true,prevalidated:stableCheck});''')
html = replace_once(html, '      const check=cpValidateFideTRF(version,range.toRound,{strict:true,syncUi:true});',
    '''      const reportTournament=getCurrentTournament();
      if(reportTournament?.pairings?.corrections?.history?.length && !window.cpCorrections)
        throw new Error("Correction history unavailable. Reload the workspace before exporting.");
      const pending=window.cpCorrections?.pending(reportTournament);
      const reviewToken=JSON.stringify(reportTournament?.pairings?.corrections);
      if(pending?.size){
        if(!cpCorrections.state(getCurrentTournament()).completed || Number(range.toRound)!==Number(getCurrentTournament().settings.rounds))
          throw new Error("Confirm tournament completion in Round status and select all rounds for the rating submission.");
        if(!await appConfirm("Apply "+pending.size+" rating-only correction(s)? TRF has one result per game. This rating copy recalculates points and ranks. Keep the official standings separately.",label)) return;
      }
      const check=cpValidateFideTRF(version,range.toRound,{strict:true,syncUi:true});''')
# The independent checker must compare the exact rating view just serialized.
# Construct expected rows synchronously and restore the official view before I/O.
html = replace_once(html, 'await window.cpRunTrf26ExchangeChecker(result.text,result.toRound,{requireRoundDates:true})',
                    'await window.cpRunTrf26ExchangeChecker(result.text,result.toRound,{requireRoundDates:true,ratingCopy:!!pending?.size})')
html = replace_once(html, 'async function runTrf26ExchangeChecker(trf,round,{requireRoundDates=true}={})',
                    'async function runTrf26ExchangeChecker(trf,round,{requireRoundDates=true,ratingCopy=false}={})')
html = replace_once(html, '      const req=buildTrf26ExchangeRequest(trf,round);',
                    '''      const req=ratingCopy
        ? cpCorrections.rating(getCurrentTournament(),round,()=>buildTrf26ExchangeRequest(trf,round))
        : buildTrf26ExchangeRequest(trf,round);''')
for asset in ('corrections.js', 'correction-ui.js', 'correction.css'):
    (output / asset).write_bytes(Path(__file__).with_name(asset).read_bytes())

# Default sequence restoration calls setSequence, which also renders the summary.
# Avoid restoring twice and recursing until the browser stack is exhausted.
html = replace_once(html, 'refreshSequenceSummary(t);return next.slice();',
    'refreshSequenceSummary(t,true);return next.slice();')
html = replace_once(html, 'function refreshSequenceSummary(t=currentTournament()){\n  try{restoreSequenceFromShadow(t,{persist:false});',
    'function refreshSequenceSummary(t=currentTournament(),restored=false){\n  try{if(!restored)restoreSequenceFromShadow(t,{persist:false});')
html = replace_once(html, '<div id="specialPrizeRatingChoices" class="special-prize-ratings"></div>',
    '<div id="specialPrizeRatingChoices" class="special-prize-ratings"></div><button id="arbPrizeRules" type="button">Prize priority and local categories</button>')

# Emit leaves before importers so updated worker and library code cannot be
# paired with a cached planner from a previous workspace build.
dependencies = ["xlsx.mjs"]
for module in ("spreadsheet.mjs", "reports.mjs", "prizes.mjs", "presets.mjs", "sheet-worker.mjs", "arbiter.mjs", "arbiter.css"):
    source = Path(__file__).with_name(module).read_text(encoding="utf-8")
    for dependency in dependencies:
        reference = f"'./{dependency}'"
        if reference in source:
            source = source.replace(reference, f"'./{dependency}{asset_version(dependency)}'")
    (output / module).write_text(source, encoding="utf-8")
    dependencies.append(module)
html = html.replace('accept=".xlsx,.csv,.xml', 'accept=".xlsx,.xls,.csv,.tsv,.xml')

# Keep the production shared-place calculation and unresolved cutoff notices.
html = replace_once(html, 'function calculateSpecialPrizeGroups(st=calculateFinalStandings()){\n  const config=getSpecialPrizeConfig();',
    'function calculateSpecialPrizeGroups(st=calculateFinalStandings(),config=getSpecialPrizeConfig()){')
html = replace_once(html, '  const tieList=Array.isArray(st.tieList)?st.tieList:[];\n  return {year:specialPrizeYear(),places,tieList,groups:groups.map(group=>{\n    const eligible=rankedPlayers.filter(group.test);',
    """  const tieList=Array.isArray(st.tieList)?st.tieList:[];
  const custom=config.exclusive||config.reserve||config.local?.length||config.priority?.length;
  const ordered=custom?window.cpPrizeGroups(config,specialPrizeAgeCategories(config)):groups;
  const claimed=new Set();
  return {year:specialPrizeYear(),places,tieList,groups:ordered.map(group=>{
    const eligible=rankedPlayers.filter((player,i)=>i>=(config.reserve||0)&&!claimed.has(player.key)&&
      group.test(group.kind==="local"?(registeredByKey.get(player.key)||player):player));""")
html = replace_once(html, '    const cutoffTie=candidates.length>places;',
    """    const cutoffTie=candidates.length>places;
    if(config.exclusive){
      // A cutoff tie is not an award. Keep unresolved players eligible below.
      for(const player of candidates){
        if(!player.key)throw Error("Missing player identity. Check the starting list.");
        if(!cutoffTie||player.specialPrizePlace!==candidates[places-1].specialPrizePlace)claimed.add(player.key);
      }
    }""")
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
    + f'\n<link rel="stylesheet" href="./arbiter.css{asset_version("arbiter.css")}">'
    + f'\n<script type="module" src="./arbiter.mjs{asset_version("arbiter.mjs")}"></script>'
    + f'\n<link rel="stylesheet" href="./pdf-export.css{pdf_css_v}">'
    + f'\n<script src="./pdf-export.js{pdf_js_v}"></script>'
    + f'\n<script src="./corrections.js{asset_version("corrections.js")}"></script>'
    + f'\n<script src="./correction-ui.js{asset_version("correction-ui.js")}"></script>'
    + f'\n<link rel="stylesheet" href="./correction.css{asset_version("correction.css")}">'
    + '\n</body>\n</html>',
)
(output / "workspace.html").write_text(html, encoding="utf-8")
login = Path(__file__).with_name("login.html").read_text(encoding="utf-8")
for relative in ("login.mjs", "login.css"):
    login = replace_once(login, f'"./{relative}"', f'"./{relative}{asset_version(relative)}"')
(output / "index.html").write_text(login, encoding="utf-8")
(output / "USER-MANUAL-EN.html").write_bytes((desktop / "USER-MANUAL-EN.html").read_bytes())
(output / "LICENSE.txt").write_bytes((desktop / "LICENSE").read_bytes())
