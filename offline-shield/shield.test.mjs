import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { makeManifest, digest, manifestName } from './release.mjs';
import { createShield } from './server.mjs';
import { openJournal } from './journal.mjs';

test('verified local release serves exact assets without upstream; rejects alteration and writes', async t => {
  const root=await mkdtemp(join(tmpdir(),'cp-shield-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(join(root,'runtime'));
  for(const name of ['index.html','workspace.html','host.js','autosave.js','engine-adapter.js','pairing-worker.mjs','runtime/test.wasm']) await writeFile(join(root,name),name);
  const manifest=JSON.stringify(await makeManifest(root,'test'));
  await writeFile(join(root,manifestName),manifest);
  await assert.rejects(createShield({root,manifestHash:'0'.repeat(64),port:0}),/Manifest hash/);
  const server=await createShield({root,manifestHash:digest(manifest),port:0});
  t.after(()=>new Promise(ok=>server.close(ok)));
  const base='http://127.0.0.1:'+server.address().port;
  const get=await fetch(base+'/app/runtime/test.wasm?v=123');
  assert.equal(get.headers.get('content-type'),'application/wasm');
  assert.equal(await get.text(),'runtime/test.wasm');
  assert.equal((await (await fetch(base+'/shield/health')).json()).tournamentReady,false);
  assert.equal((await fetch(base+'/app/host.js',{method:'POST'})).status,405);
  assert.equal((await fetch(base+'/app/missing.js')).status,404);
  assert.equal(await new Promise((ok,fail)=>{const req=request(base+'/app/',{headers:{Host:'untrusted.example'}},res=>{res.resume();ok(res.statusCode);});req.on('error',fail);req.end();}),403);
  await writeFile(join(root,'host.js'),'modified');
  assert.equal((await fetch(base+'/app/host.js')).status,503);
  await assert.rejects(createShield({root,manifestHash:digest(manifest),port:0}),/integrity mismatch/);
});

test('journal persists across restart and prevents duplicate, divergent and stale writes',async t=>{
  const root=await mkdtemp(join(tmpdir(),'cp-journal-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const path=join(root,'journal.sqlite'), base='0'.repeat(64);
  let journal=openJournal(path);
  journal.initialize('test',7,120,base);
  const op={tournament:'test',epoch:7,id:'op1',revision:121,previousHash:base,payload:'{"result":"1-0"}'};
  const one=journal.append(op);
  assert.equal(journal.append(op).hash,one.hash);
  assert.throws(()=>journal.append({...op,payload:'different'}),/reused/);
  assert.throws(()=>journal.append({...op,id:'stale',epoch:6}),/Authority/);
  assert.throws(()=>journal.append({...op,id:'gap',revision:123}),/discontinuity/);
  const two=journal.append({...op,id:'op2',revision:122,previousHash:one.hash,payload:'{"result":"0-1"}'});
  journal.close();
  journal=openJournal(path);
  try {
    assert.deepEqual(journal.pending('test',7).map(x=>x.id),['op1','op2']);
    assert.throws(()=>journal.acknowledge('test',7,122,base),/hash mismatch/);
    journal.acknowledge('test',7,121,one.hash);
    assert.deepEqual(journal.pending('test',7).map(x=>x.id),['op2']);
    journal.acknowledge('test',7,122,two.hash);
    assert.deepEqual(journal.pending('test',7),[]);
    assert.throws(()=>journal.acknowledge('test',7,121,one.hash),/revision/);
    assert.throws(()=>journal.initialize('test',8,122,two.hash),/cannot be replaced/);
  } finally {journal.close();}
});
