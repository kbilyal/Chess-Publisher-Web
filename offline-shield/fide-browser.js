// Local package adapter. Use the existing three-list atomic importer, never
// independently change tournament player ratings or duplicate chess parsing.
(()=>{
  if(location.hostname!=='127.0.0.1')return;
  let busy=false;
  async function check(){
    if(busy||document.visibilityState==='hidden')return;
    if(typeof window.cpBeta72RatingLists?.updateRatingLists!=='function'||typeof extractFirstTextFromZip!=='function')return;
    if(typeof fideImportInProgress!=='undefined'&&fideImportInProgress)return;
    const input=document.activeElement;
    if(input?.matches?.('input,textarea,select,[contenteditable=true]'))return;
    busy=true;
    try{
      const res=await fetch('/shield/fide/status',{cache:'no-store'});
      const meta=(await res.json()).active;
      if(!meta?.id||!meta.period)return;
      const existing=window.cpBeta72RatingLists.managerSnapshot();
      if(existing?.lists&&['std','rapid','blitz'].every(t=>existing.lists[t]?.periodKey>meta.period||existing.lists[t]?.period>meta.period))return;
      const key='cp.shield.fide.active';
      if(localStorage.getItem(key)===meta.id&&window.cpBeta72RatingLists.activeGeneration)return;
      // Do not change the active search generation mid-tournament if one is
      // already available. The next quiet session can activate the disk copy.
      if(window.cpBeta72RatingLists.activeGeneration&&typeof getLatestGeneratedRound==='function'&&getLatestGeneratedRound()>0)return;
      const stagedTexts={};
      for(const type of ['std','rapid','blitz']){
        const r=await fetch('/shield/fide/'+meta.id+'/'+type+'.zip',{cache:'no-store'});
        if(!r.ok)throw Error('Shield rating archive unavailable');
        stagedTexts[type]={text:await extractFirstTextFromZip(await r.arrayBuffer()),source:'FIDE official (Shield local cache)'};
      }
      if(await window.cpBeta72RatingLists.updateRatingLists({manual:false,periodKey:meta.period,stagedTexts}))localStorage.setItem(key,meta.id);
    }catch(e){console.debug('Shield FIDE import deferred:',e.message);}
    finally{busy=false;}
  }
  window.cpShieldFideRefresh=check;
  window.addEventListener('load',()=>setTimeout(check,8000),{once:true});
  setInterval(check,60000);
})();
