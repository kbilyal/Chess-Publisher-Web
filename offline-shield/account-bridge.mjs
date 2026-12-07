import {mkdir,readFile,open,rename,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID,timingSafeEqual,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {digest} from './release.mjs';
const webOrigin='https://chess-publisher.org';
const id=/^[A-Za-z0-9._:-]{1,200}$/;
const max=8*1024*1024;
const text=(v,n)=>typeof v==='string'&&v.length<=n;
function validate(v){
  if(v?.schema!==1||!id.test(v.organizerId||'')||!id.test(v.userId||'')||!id.test(v.tournamentId||'')||!Number.isSafeInteger(v.revision)||v.revision<1||!text(v.name,200)||!text(v.updatedAt,50)||!Array.isArray(v.players)||v.players.length>20000||!Array.isArray(v.rounds)||v.rounds.length>100)throw Error('Invalid read-only projection');
  // Reconstruct rather than retain arbitrary fields sent by clients.
  const players=v.players.map(p=>{
    if(!text(p?.name,200)||!text(p.fideId,30)||!text(p.fed,12)||!Number.isFinite(p.rating)||!Number.isFinite(p.pairingNumber))throw Error('Invalid player');
    return {name:p.name,fideId:p.fideId,fed:p.fed,rating:p.rating,pairingNumber:p.pairingNumber};
  });
  const rounds=v.rounds.map(r=>{
    if(!Number.isSafeInteger(r?.round)||r.round<1||!Array.isArray(r.boards)||r.boards.length>10000)throw Error('Invalid round');
    return {round:r.round,boards:r.boards.map(b=>{
      if(!Number.isSafeInteger(b?.board)||b.board<1||!text(b.result,40)||!text(b.white,200)||!text(b.black,200))throw Error('Invalid board');
      return {board:b.board,result:b.result,white:b.white,black:b.black};
    })};
  });
  return {schema:1,organizerId:v.organizerId,userId:v.userId,tournamentId:v.tournamentId,revision:v.revision,name:v.name,updatedAt:v.updatedAt,players,rounds};
}
export async function createAccountBridge({dir,token,key}){
  if(!Buffer.isBuffer(key)||key.length!==32)throw Error('A 256-bit account cache key is required');
  const aad=Buffer.from('ChessPublisher Shield account projection v1');
  function seal(v){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);c.setAAD(aad);const bytes=Buffer.concat([c.update(JSON.stringify(v),'utf8'),c.final()]);return JSON.stringify({schema:1,iv:iv.toString('base64'),tag:c.getAuthTag().toString('base64'),ciphertext:bytes.toString('base64')});}
  function unseal(v){if(v?.schema!==1||typeof v.ciphertext!=='string')throw Error('Unencrypted account cache');const iv=Buffer.from(v.iv,'base64'),tag=Buffer.from(v.tag,'base64');if(iv.length!==12||tag.length!==16)throw Error('Invalid encrypted cache');const c=createDecipheriv('aes-256-gcm',key,iv);c.setAAD(aad);c.setAuthTag(tag);return JSON.parse(Buffer.concat([c.update(Buffer.from(v.ciphertext,'base64')),c.final()]).toString('utf8'));}
  if(!/^[a-f0-9-]{36}$/i.test(token||''))throw Error('Invalid local pairing token');
  await mkdir(dir,{recursive:true,mode:0o700});
  const path=join(dir,'current-read-only.json');
  let saved=null,queue=Promise.resolve();
  try{const data=JSON.parse(await readFile(path,'utf8'));saved=validate(unseal(data));}catch(e){if(e.code!=='ENOENT')throw Error('Unreadable account cache; preserve it for review');}
  const equalToken=authorization=>{
    const a=Buffer.from(authorization||''),b=Buffer.from('Bearer '+token);
    return a.length===b.length&&timingSafeEqual(a,b);
  };
  async function save(v){
    v=validate(v);
    if(saved&&(saved.organizerId!==v.organizerId||saved.userId!==v.userId))throw Error('Different account: cache is isolated.');
    if(saved&&saved.tournamentId===v.tournamentId){
      if(v.revision<saved.revision)throw Error('Stale Cloud revision');
      if(v.revision===saved.revision){
        if(digest(JSON.stringify(v))!==digest(JSON.stringify(saved)))throw Error('Divergent same-revision copy');
        return;
      }
    }
    const tmp=join(dir,'.read-'+randomUUID());
    try{
      const h=await open(tmp,'wx',0o600);
      try{await h.writeFile(seal(v));await h.sync();}finally{await h.close();}
      await rename(tmp,path);saved=v;
    }finally{await rm(tmp,{force:true});}
  }
  const serial=v=>{const p=queue.then(()=>save(v));queue=p.catch(()=>{});return p;};
  return async(req,res,path)=>{
    const origin=req.headers.origin;
    const cors=origin===webOrigin?{'Access-Control-Allow-Origin':webOrigin,'Vary':'Origin'}:{};
    const reply=(status,data,extra={})=>{
      res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...cors,...extra});
      res.end(JSON.stringify(data));
    };
    if(path!=='/shield/account/current')return false;
    if(req.method==='OPTIONS'){
      if(origin!==webOrigin){reply(403,{ok:false});return true;}
      res.writeHead(204,{...cors,'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Private-Network':'true','Cache-Control':'no-store'});res.end();return true;
    }
    if(!equalToken(req.headers.authorization)){reply(401,{ok:false});return true;}
    if(req.method==='GET'){
      // Cross-origin web pages may submit only, never read the local cache.
      if(origin&&origin!=='http://'+req.headers.host){reply(403,{ok:false});return true;}
      reply(200,{ok:true,current:saved});return true;
    }
    if(req.method!=='POST'||origin!==webOrigin||!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')){reply(403,{ok:false});return true;}
    try{
      const chunks=[];let n=0;
      for await(const b of req){n+=b.length;if(n>max){reply(413,{ok:false});return true;}chunks.push(b);}
      await serial(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      reply(200,{ok:true});
    }catch{reply(409,{ok:false});}
    return true;
  };
}
