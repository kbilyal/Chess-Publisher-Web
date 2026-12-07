import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {randomUUID,randomBytes} from 'node:crypto';
import {createAccountBridge} from './account-bridge.mjs';
import {readCurrentCloud} from '../deploy/public-site/desktop-web/shield-connect.mjs';
const web='https://chess-publisher.org',id='cloud_fixture',org='org_fixture',userId='usr_fixture';
const raw={ok:true,tournament:{id,revision:7,name:'Private QA',updatedAt:'2026-12-07'},snapshot:{cloudWorkspace:{cloudTournamentId:id},data:{tournaments:{'Private QA':{cloud:{cloudTournamentId:id},players:[{name:'Alpha Test',fideId:'1234',fed:'BUL',rating:1700,pairingNumber:1,secret:'never export'}],pairings:{liveBoards:{'1':[{whiteName:'Alpha Test',blackName:'Beta Test',result:'1-0'}]}},chessResults:{manageToken:'never export'}}}}}};
const me={ok:true,authenticated:true,user:{id:userId,organizerId:org}};
const json=x=>new Response(JSON.stringify(x),{headers:{'Content-Type':'application/json'}});
function fetcher({wrong=false,change=false,wrongSnapshot=false}={}){
  let reads=0;
  return async(url,init)=>{
    assert.equal(init.method,'GET');assert.equal(init.credentials,'include');
    if(url.includes('/api/auth/me')){reads++;return json(wrong?{...me,authenticated:false}:change&&reads>1?{...me,user:{...me.user,id:'different'}}:me);}
    assert.equal(init.headers['X-Expected-Organizer'],org);
    return json(wrongSnapshot?{...raw,tournament:{...raw.tournament,id:'different'}}:raw);
  };
}
test('real Web adapter requests verified identity and snapshot read only, strips secrets and rejects switched accounts',async()=>{
  const read=opts=>readCurrentCloud({fetcher:fetcher(opts),currentId:()=>id,expectedOrganizer:org});
  const v=await read();
  assert.equal(v.revision,7);assert.equal(v.players[0].name,'Alpha Test');assert.equal(v.rounds[0].boards[0].result,'1-0');
  assert.ok(!JSON.stringify(v).includes('never export'));
  await assert.rejects(read({wrong:true}),/Google session/);
  await assert.rejects(read({change:true}),/changed/);
  await assert.rejects(read({wrongSnapshot:true}),/identity/);
});
test('paired loopback read-only cache survives restart and rejects untrusted, cross-account and stale copies',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'shield-account-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const token=randomUUID(),key=randomBytes(32);
  let handler=await createAccountBridge({dir,token,key});
  const server=createServer((req,res)=>{void handler(req,res,'/shield/account/current');});
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(()=>new Promise(ok=>server.close(ok)));
  const url='http://127.0.0.1:'+server.address().port+'/shield/account/current';
  const v=await readCurrentCloud({fetcher:fetcher(),currentId:()=>id,expectedOrganizer:org});
  const send=(body,origin=web,code=token)=>fetch(url,{method:'POST',headers:{Origin:origin,Authorization:'Bearer '+code,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const read=()=>fetch(url,{headers:{Authorization:'Bearer '+token}});
  assert.equal((await send(v,'https://evil.example')).status,403);
  assert.equal((await send(v,web,'bad')).status,401);
  assert.equal((await send({...v,unexpected:'never retain'})).status,200);
  assert.equal((await send(v)).status,200);
  assert.equal((await send({...v,revision:6})).status,409);
  assert.equal((await send({...v,name:'Different'})).status,409);
  assert.equal((await send({...v,organizerId:'another',revision:8})).status,409);
  assert.equal((await fetch(url,{headers:{Origin:web,Authorization:'Bearer '+token}})).status,403);
  assert.equal((await fetch(url)).status,401);
  assert.equal((await send({...v,revision:8})).status,200);
  handler=await createAccountBridge({dir,token,key});
  const saved=(await (await read()).json()).current;
  assert.equal(saved.revision,8);assert.equal(saved.organizerId,org);
  assert.equal(saved.players.length,1);assert.ok(!('unexpected' in saved));
  if(process.platform!=='win32')assert.equal((await stat(join(dir,'current-read-only.json'))).mode&0o077,0);
  const disk=String(await readFile(join(dir,'current-read-only.json')));
  assert.ok(!disk.includes('never retain')&&!disk.includes('Alpha Test')&&!disk.includes(org));
  await assert.rejects(createAccountBridge({dir,token,key:randomBytes(32)}),/Unreadable account cache/);
});
