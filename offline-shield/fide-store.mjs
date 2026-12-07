import { mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { inflateRawSync, crc32 } from 'node:zlib';
import { digest } from './release.mjs';

export const types=['std','rapid','blitz'];
const names={std:'standard',rapid:'rapid',blitz:'blitz'};
const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
const official='https://ratings.fide.com';
const maxZip=80*1024*1024,maxText=200*1024*1024;
const day=86400000;
export function publishedPeriod(html) {
  const match=html.match(/Download\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20\d\d)\s+FRL/i);
  if(!match) throw Error('Cannot determine official FIDE publication month');
  return match[2]+'-'+String(months.findIndex(m=>m.toLowerCase()===match[1].toLowerCase())+1).padStart(2,'0');
}
function utcPeriod(date) {return new Date(date).toISOString().slice(0,7);}

// Validate a single-file FIDE ZIP with size bounds and CRC before storing it.
// Actual rating semantics and generation activation use the existing Web parser.
export function validateArchive(buf, minRecords=5000) {
  if(buf.length<22||buf.length>maxZip) throw Error('Invalid archive size');
  let end=-1;
  for(let i=buf.length-22;i>=Math.max(0,buf.length-65557);i--) {
    if(buf.readUInt32LE(i)===0x06054b50 && i+22+buf.readUInt16LE(i+20)===buf.length){end=i;break;}
  }
  if(end<0||buf.readUInt16LE(end+4)!==0||buf.readUInt16LE(end+6)!==0||buf.readUInt16LE(end+8)!==1||buf.readUInt16LE(end+10)!==1) throw Error('Expected single-file ZIP');
  const cd=buf.readUInt32LE(end+16),size=buf.readUInt32LE(end+12);
  if(cd+size!==end||size<46||buf.readUInt32LE(cd)!==0x02014b50) throw Error('Invalid central directory');
  const flags=buf.readUInt16LE(cd+8),method=buf.readUInt16LE(cd+10),crc=buf.readUInt32LE(cd+16),compressed=buf.readUInt32LE(cd+20),plain=buf.readUInt32LE(cd+24),nameLen=buf.readUInt16LE(cd+28),offset=buf.readUInt32LE(cd+42);
  if(flags&1||![0,8].includes(method)||plain<1000||plain>maxText||offset+30>cd||46+nameLen>size||!buf.subarray(cd+46,cd+46+nameLen).toString().toLowerCase().endsWith('.txt')) throw Error('Unsupported or invalid rating archive');
  if(buf.readUInt32LE(offset)!==0x04034b50) throw Error('Invalid local header');
  const start=offset+30+buf.readUInt16LE(offset+26)+buf.readUInt16LE(offset+28);
  if(start+compressed>cd) throw Error('Invalid compressed payload');
  const packed=buf.subarray(start,start+compressed);
  const out=method===0?packed:inflateRawSync(packed,{maxOutputLength:maxText});
  if(out.length!==plain||crc32(out)!==crc) throw Error('ZIP integrity failure');
  const header=out.subarray(0,512).toString().split(/\r?\n/)[0];
  if(!/\bID\b/i.test(header)||!/\bNAME\b/i.test(header)) throw Error('Missing FIDE rating list header');
  let records=0;
  // Only a structural sanity check: full authoritative parsing is shared with Web.
  for(let i=0;i<out.length;i++) if((i===0||out[i-1]===10)&&out[i]>=48&&out[i]<=57) records++;
  if(records<minRecords) throw Error('Incomplete FIDE archive');
  return {records};
}
async function bounded(response,max) {
  if(!response.ok) throw Error('FIDE HTTP '+response.status);
  const expected=Number(response.headers.get('content-length')||0);
  if(expected>max) throw Error('FIDE response too large');
  const chunks=[];let total=0;
  const reader=response.body.getReader();
  try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>max)throw Error('FIDE response too large');chunks.push(Buffer.from(value));}}
  finally{await reader.cancel().catch(()=>{});}
  return Buffer.concat(chunks,total);
}

export async function createFideStore({dir,fetcher=fetch,now=()=>Date.now(),minRecords=5000}) {
  await mkdir(dir,{recursive:true,mode:0o700});
  let active=null;
  const pointer=join(dir,'active.json');
  function validMeta(m){return m?.schema===1&&/^20\d\d-(0[1-9]|1[0-2])$/.test(m.period)&&/^[a-f0-9]{64}$/.test(m.id)&&types.every(t=>/^[a-f0-9]{64}$/.test(m.files?.[t]?.hash));}
  async function load() {
    try{
      const meta=JSON.parse(await readFile(pointer,'utf8'));
      if(!validMeta(meta))return;
      for(const type of types){
        const buf=await readFile(join(dir,meta.id,type+'.zip'));
        if(digest(buf)!==meta.files[type].hash)throw Error('Cached FIDE hash mismatch');
      }
      active=meta;
    }catch{active=null;}
  }
  await load();
  let inflight,lastAttempt=0;
  async function get(url,options={}) {
    return fetcher(url,{...options,redirect:'error',signal:AbortSignal.timeout(120000)});
  }
  async function refresh() {
    const page=async()=>publishedPeriod((await bounded(await get(official+'/download_lists.phtml'),2*1024*1024)).toString());
    const period=await page();
    if(period>utcPeriod(now())||active&&period<active.period) throw Error('Unexpected FIDE publication period');
    const data={},meta={schema:1,period,files:{},checkedAt:new Date(now()).toISOString()};
    for(const type of types){
      const previous=active?.period===period?active.files[type]:null;
      const headers={};
      if(previous?.etag)headers['If-None-Match']=previous.etag;
      else if(previous?.modified)headers['If-Modified-Since']=previous.modified;
      const r=await get(official+'/download/'+names[type]+'_rating_list.zip',{headers});
      if(r.status===304&&previous){
        data[type]=await readFile(join(dir,active.id,type+'.zip'));
        if(digest(data[type])!==previous.hash)throw Error('Cached FIDE hash mismatch');
        meta.files[type]=previous;
      }else{
        if(!r.ok)throw Error('FIDE HTTP '+r.status);
        const modified=r.headers.get('last-modified');
        // A date-stamped official page plus a matching archive timestamp guards
        // against stale intermediary copies. Unknown dates fail closed.
        if(!modified||!Number.isFinite(Date.parse(modified))||utcPeriod(modified)!==period)throw Error('Unconfirmed FIDE archive period: '+type);
        const buf=await bounded(r,maxZip);
        const {records}=validateArchive(buf,minRecords);
        if(active?.files[type]?.records && records<active.files[type].records*0.7)throw Error('Unexpected FIDE record-count drop');
        data[type]=buf;
        meta.files[type]={hash:digest(buf),records,etag:r.headers.get('etag')||'',modified};
      }
    }
    if(await page()!==period)throw Error('FIDE publication changed during download');
    meta.id=digest(JSON.stringify([period,...types.map(t=>meta.files[t].hash)]));
    if(active?.id!==meta.id){
      const staging=join(dir,'.stage-'+randomUUID());
      await mkdir(staging,{mode:0o700});
      try{
        for(const t of types)await writeFile(join(staging,t+'.zip'),data[t],{flag:'wx',mode:0o600});
        try{await rename(staging,join(dir,meta.id));}catch(e){if(!['EEXIST','ENOTEMPTY'].includes(e.code))throw e;for(const t of types)if(digest(await readFile(join(dir,meta.id,t+'.zip')))!==meta.files[t].hash)throw Error('Existing FIDE generation corrupted');}
      }finally{await rm(staging,{recursive:true,force:true});}
    }
    const tmp=join(dir,'.active-'+randomUUID());
    try{await writeFile(tmp,JSON.stringify(meta),{flag:'wx',mode:0o600});await rename(tmp,pointer);}finally{await rm(tmp,{force:true});}
    active=meta;
    return meta;
  }
  return {
    status:()=>active?structuredClone(active):null,
    async archive(id,type){
      if(!/^[a-f0-9]{64}$/.test(id)||!types.includes(type)||id!==active?.id)return null;
      const expected=active.files[type].hash;
      const buf=await readFile(join(dir,id,type+'.zip'));
      if(digest(buf)!==expected)throw Error('Cached FIDE hash mismatch');
      return buf;
    },
    check({force=false}={}){
      if(inflight)return inflight;
      if(!force&&((lastAttempt&&now()-lastAttempt<3600000)||(active&&now()-Date.parse(active.checkedAt)<day)))return Promise.resolve(active);
      lastAttempt=now();
      inflight=refresh().finally(()=>{inflight=null;});
      return inflight;
    }
  };
}
