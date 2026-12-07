import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {crc32,deflateRawSync} from 'node:zlib';
import {createFideStore,validateArchive,publishedPeriod} from './fide-store.mjs';

function fixture(rating=1700) {
  const name=Buffer.from('list.txt');
  const raw=Buffer.from('ID Name Rating\n'+Array.from({length:80},(_,i)=>String(100000+i)+' Test Player '+rating+'\n').join(''));
  const packed=deflateRawSync(raw), local=Buffer.alloc(30), central=Buffer.alloc(46), end=Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(8,8);
  local.writeUInt32LE(crc32(raw),14);local.writeUInt32LE(packed.length,18);local.writeUInt32LE(raw.length,22);local.writeUInt16LE(name.length,26);
  central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt16LE(8,10);
  central.writeUInt32LE(crc32(raw),16);central.writeUInt32LE(packed.length,20);central.writeUInt32LE(raw.length,24);central.writeUInt16LE(name.length,28);
  end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);
  end.writeUInt32LE(central.length+name.length,12);end.writeUInt32LE(local.length+name.length+packed.length,16);
  return Buffer.concat([local,name,packed,central,name,end]);
}
test('official month and ZIP structural integrity',()=>{
  assert.equal(publishedPeriod('<h1>Download December 2026 FRL</h1>'),'2026-12');
  assert.throws(()=>publishedPeriod('unavailable'),/publication month/);
  const bytes=fixture();
  assert.equal(validateArchive(bytes,50).records,80);
  assert.throws(()=>validateArchive(bytes,100),/Incomplete/);
  const bad=Buffer.from(bytes);
  const cd=bad.readUInt32LE(bad.length-22+16);
  bad.writeUInt32LE(0,cd+16);
  assert.throws(()=>validateArchive(bad,50),/integrity/);
});
test('all three lists commit together, survive restart/offline, skip unchanged and reject stale/partial downloads',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'shield-fide-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  let clock=Date.parse('2026-12-07T10:00:00Z'), month='December', year=2026, broken='', disconnected=false, same=false, stale=false, calls=0;
  let rating=1700;
  const fetcher=async(url,options)=>{
    calls++;
    assert.ok(url.startsWith('https://ratings.fide.com/'));
    if(disconnected)throw Error('offline');
    if(url.endsWith('.phtml'))return new Response('Download '+month+' '+year+' FRL');
    if(broken&&url.includes(broken))return new Response('bad',{status:503});
    if(same){assert.ok(options.headers['If-None-Match']);return new Response(null,{status:304});}
    return new Response(fixture(rating),{headers:{'Last-Modified':new Date(stale?Date.parse('2026-11-06T00:00:00Z'):clock).toUTCString(),ETag:'"'+rating+'"'}});
  };
  const make=()=>createFideStore({dir,fetcher,now:()=>clock,minRecords:50});
  let store=await make();
  assert.equal(store.status(),null);
  const first=await store.check();
  assert.equal(first.period,'2026-12');
  assert.equal(first.files.std.records,80);
  assert.equal(calls,5);
  await store.check();assert.equal(calls,5);
  clock+=86400000;same=true;
  const checked=await store.check();
  assert.equal(checked.id,first.id);assert.equal(calls,10);
  store=await make();disconnected=true;
  assert.equal(store.status().id,first.id);
  await assert.rejects(store.check({force:true}),/offline/);
  assert.deepEqual(await store.archive(first.id,'rapid'),fixture());
  disconnected=false;same=false;rating=1800;broken='rapid';
  await assert.rejects(store.check({force:true}),/503/);
  assert.equal(store.status().id,first.id);
  broken='';stale=true;
  await assert.rejects(store.check({force:true}),/Unconfirmed/);
  assert.equal(store.status().id,first.id);
  stale=false;clock=Date.parse('2027-01-02T00:00:00Z');month='January';year=2027;
  const next=await store.check({force:true});
  assert.equal(next.period,'2027-01');assert.notEqual(next.id,first.id);
  assert.equal(await store.archive(first.id,'std'),null);
  assert.deepEqual(await store.archive(next.id,'blitz'),fixture(1800));
  store=await make();assert.equal(store.status().id,next.id);
});
