import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openJournal } from './journal.mjs';
import { createRecovery, Divergence } from './recovery.mjs';

const zero='0'.repeat(64), tournament='synthetic-shield-event', epoch=7;
async function setup(t) {
  const dir=await mkdtemp(join(tmpdir(),'shield-recovery-'));
  let local=openJournal(join(dir,'local.sqlite'));
  const remote=openJournal(join(dir,'replica.sqlite'));
  local.initialize(tournament,epoch,120,zero);
  remote.initialize(tournament,epoch,120,zero);
  t.after(async()=>{local.close();remote.close();await rm(dir,{recursive:true,force:true});});
  let connected=true, lose=false, commits=0, hook=null;
  const head=()=>{const r=remote.status(tournament);return {tournament,epoch:r.epoch,revision:r.head_revision,hash:r.head_hash};};
  const transport={
    async status(){if(!connected)throw Error('Network unavailable');return head();},
    async commit(op){
      if(!connected)throw Error('Network unavailable');
      const row=remote.append(op);
      commits++;
      if(hook){const callback=hook;hook=null;await callback();}
      if(lose){lose=false;throw Error('Lost acknowledgement');}
      return {...head(),operationId:row.id};
    }
  };
  return {
    get local(){return local;},remote,transport,
    reopen(){local.close();local=openJournal(join(dir,'local.sqlite'));},
    offline(){connected=false;},online(){connected=true;},loseAck(){lose=true;},
    onCommit(fn){hook=fn;},count:()=>commits,
    edit(id,payload){const s=local.status(tournament);return local.append({tournament,epoch,id,revision:s.head_revision+1,previousHash:s.head_hash,payload:JSON.stringify(payload)});}
  };
}

test('reconnect after lost acknowledgement and process restart; no duplicate or lost operation',async t=>{
  const f=await setup(t);
  f.offline();
  f.edit('add-1',{type:'ADD_PLAYER',id:'p1'});
  f.edit('score-1',{type:'SET_RESULT',id:'g1',result:'1-0'});
  await assert.rejects(createRecovery(f.local,f.transport)(tournament,epoch),/Network unavailable/);
  assert.equal(f.local.pending(tournament,epoch).length,2);
  f.online();f.loseAck();
  await assert.rejects(createRecovery(f.local,f.transport)(tournament,epoch),/Lost acknowledgement/);
  assert.equal(f.remote.status(tournament).head_revision,121);
  assert.equal(f.local.status(tournament).ack_revision,120);
  f.reopen();
  f.edit('score-2',{type:'SET_RESULT',id:'g1',result:'0-1'});
  const recover=createRecovery(f.local,f.transport);
  f.onCommit(()=>f.edit('add-2',{type:'ADD_PLAYER',id:'p2'}));
  const a=recover(tournament,epoch),b=recover(tournament,epoch);
  assert.equal(a,b);
  await a;
  assert.equal(f.count(),4);
  assert.equal(f.remote.status(tournament).head_revision,124);
  assert.equal(f.local.status(tournament).head_hash,f.remote.status(tournament).head_hash);
  assert.deepEqual(f.local.pending(tournament,epoch),[]);
  assert.deepEqual(f.remote.pending(tournament,epoch).map(op=>op.id),['add-1','score-1','score-2','add-2']);
  await recover(tournament,epoch);
  assert.equal(f.count(),4);
});

test('different cloud history, stale epoch and forged receipt never overwrite or acknowledge local data',async t=>{
  const f=await setup(t);
  f.edit('local-edit',{players:['local']});
  const badEpoch={...f.transport,status:async()=>({...await f.transport.status(),epoch:8})};
  await assert.rejects(createRecovery(f.local,badEpoch)(tournament,epoch),Divergence);
  assert.equal(f.local.status(tournament).ack_revision,120);
  const badReceipt={...f.transport,commit:async()=>({tournament,epoch,revision:121,hash:zero,operationId:'local-edit'})};
  await assert.rejects(createRecovery(f.local,badReceipt)(tournament,epoch),Divergence);
  assert.equal(f.local.status(tournament).ack_revision,120);
  f.remote.append({tournament,epoch,id:'other-edit',revision:121,previousHash:zero,payload:'different'});
  await assert.rejects(createRecovery(f.local,f.transport)(tournament,epoch),/Remote history differs/);
  assert.equal(f.local.pending(tournament,epoch)[0].id,'local-edit');
  assert.equal(f.remote.pending(tournament,epoch)[0].id,'other-edit');
  assert.equal(f.count(),0);
});
