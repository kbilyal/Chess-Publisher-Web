// Explicit read-only connection to the signed-in Web workspace. No Google
// credential, cookie, publication token or unrestricted snapshot leaves Web.
const api='https://api.chess-publisher.org';
const idPattern=/^[A-Za-z0-9._:-]{1,200}$/;
const origin='https://chess-publisher.org';
const clean=(value,max=200)=>String(value??'').slice(0,max);
const rating=value=>Number.isFinite(Number(value))?Number(value):0;
export async function readCurrentCloud({fetcher=fetch,currentId,expectedOrganizer}) {
  const id=currentId();
  if(!idPattern.test(id||'')||!idPattern.test(expectedOrganizer||''))throw Error('Open a saved private Cloud tournament first.');
  async function get(path,scoped=false){
    const headers={Accept:'application/json'};
    if(scoped)headers['X-Expected-Organizer']=expectedOrganizer;
    const r=await fetcher(api+path,{method:'GET',credentials:'include',headers,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(45000)});
    if(!r.ok)throw Error('Cloud read failed ('+r.status+'). Sign in again if required.');
    return r.json();
  }
  async function identity(){
    const me=await get('/api/auth/me?optional=1');
    const u=me?.user;
    if(me?.ok!==true||me?.authenticated!==true||!idPattern.test(u?.id||'')||u.organizerId!==expectedOrganizer)throw Error('Google session is not verified for this organizer.');
    return u;
  }
  const user=await identity();
  const response=await get('/api/v1/cloud/tournaments/'+encodeURIComponent(id)+'/snapshot',true);
  const row=response?.tournament;
  const snapshot=response?.snapshot;
  const tournaments=snapshot?.data?.tournaments;
  if(response?.ok!==true||row?.id!==id||!Number.isSafeInteger(row?.revision)||row.revision<1||!tournaments||Object.keys(tournaments).length!==1)throw Error('Unexpected Cloud snapshot identity or revision.');
  const [name,t]=Object.entries(tournaments)[0];
  const snapshotId=snapshot?.cloudWorkspace?.cloudTournamentId||t?.cloud?.cloudTournamentId;
  if(snapshotId&&snapshotId!==id)throw Error('Snapshot belongs to another tournament.');
  if(!t||!Array.isArray(t.players)||t.players.length>20000)throw Error('Invalid tournament players.');
  const confirm=await identity();
  if(confirm.id!==user.id||currentId()!==id)throw Error('The active account or tournament changed. Retry.');
  const boards=t.pairings?.liveBoards||{};
  // Use only explicitly allowed fields, never serialize complete tournament
  // objects that can include private management or Chess-Results credentials.
  return {schema:1,organizerId:expectedOrganizer,userId:user.id,
    tournamentId:id,revision:row.revision,name:clean(row.name||name),
    updatedAt:clean(row.updatedAt,50),
    players:t.players.map(p=>({name:clean(p.name),fideId:clean(p.fideId,30),fed:clean(p.fed,12),rating:rating(p.rating),pairingNumber:rating(p.pairingNumber??p.pairingNo)})),
    rounds:Object.entries(boards).filter(([r,b])=>/^\d{1,3}$/.test(r)&&Array.isArray(b)).map(([r,b])=>({round:Number(r),boards:b.map((game,i)=>({board:i+1,result:clean(game?.result,40),white:clean(game?.whiteName??game?.white??''),black:clean(game?.blackName??game?.black??'')}))}))
  };
}
async function connect(){
  const code=prompt('Open Offline Shield TEST → Connect Google / current tournament. Copy its pairing code here.');
  if(code===null)return;
  if(!/^[a-f0-9-]{36}$/i.test(code.trim()))throw Error('Invalid Shield pairing code.');
  const session=JSON.parse(sessionStorage.getItem('cp.desktop-web.session')||'null');
  const currentId=()=>String(getCurrentTournament()?.cloud?.cloudTournamentId||'');
  const view=await readCurrentCloud({currentId,expectedOrganizer:session?.user?.organizerId});
  if(!confirm('Copy the confirmed Cloud revision '+view.revision+' of "'+view.name+'" to your local Shield? This does not edit the tournament.'))return;
  const r=await fetch('http://127.0.0.1:18789/shield/account/current',{method:'POST',credentials:'omit',redirect:'error',headers:{Authorization:'Bearer '+code.trim(),'Content-Type':'application/json'},body:JSON.stringify(view),signal:AbortSignal.timeout(30000)});
  if(!r.ok)throw Error('Shield rejected the connection ('+r.status+'). Check the pairing code, local-network permission and account.');
  window.appAlert?.('Read-only tournament copy saved to Shield. No Cloud data was changed.','Offline Shield','info');
}
if(typeof window!=='undefined'&&location.origin===origin&&location.pathname.startsWith('/app/')){
  const install=()=>{
    if(!window.cpDesktopWebAllowed||document.getElementById('cpShieldConnect'))return;
    const menu=document.querySelector('#classicMenuBar');
    if(!menu)return;
    const b=document.createElement('button');b.type='button';b.textContent='Connect Shield…';b.id='cpShieldConnect';
    b.addEventListener('click',async()=>{b.disabled=true;try{await connect();}catch(e){window.appAlert?.(e.message,'Offline Shield','warning');}finally{b.disabled=false;}});
    menu.append(b);
  };
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});
  else install();
}
