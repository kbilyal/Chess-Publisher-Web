import test from 'node:test';
import assert from 'node:assert/strict';
import '../deploy/public-site/desktop-web/corrections.js';
const c=globalThis.cpCorrections;
const at=n=>new Date(Date.UTC(2026,3,1,10,n)).toISOString();
function fixture() {
  return {settings:{rounds:9,fideRated:'Yes'},pairings:{
    corrections:{rounds:{1:{results:at(0),deadline:at(5)},2:{generated:at(10),published:at(11),started:at(12),finished:at(20)}}},
    liveBoards:{1:[{board:12,whiteKey:'a',blackKey:'b',result:'1 - 0',manual:true,swapped:true},
      {whiteKey:'c',blackKey:'',result:'PAB'},{whiteKey:'d',blackKey:'',result:'½ BYE'}],
      2:[{whiteKey:'a',blackKey:'d',result:'-'},{whiteKey:'c',blackKey:'b',result:'0 - 1'}]}}};
}
const input={gameId:c.key(1,fixture().pairings.liveBoards[1][0]),round:1,reportedAt:at(14),corrected:'0 - 1'};
const run=(t,n)=>c.eligibility(t,1,{reportedAt:at(n)});
for(const [n,scope] of [[4,'official'],[5,'review'],[6,'review'],[10,'review'],[11,'official'],[12,'official'],[14,'official'],[20,'review'],[21,'rating'],[200,'rating']]) {
  test('Article 4.3 notification minute '+n,()=>{
    const result=run(fixture(),n);
    assert.equal(result.scope||'review',scope);
    if(scope==='review') assert.ok(result.review);
  });
}
test('missing timing, premature pairing, final, delayed and completed events',()=>{
  const t=fixture(), times=t.pairings.corrections.rounds;
  assert.throws(()=>c.eligibility(t,1,{}));
  assert.ok(c.eligibility(t,9,input).review);
  times[2].generated=at(2);
  assert.match(run(t,3).review,/before the deadline/);
  times[2].generated=at(10);
  t.pairings.liveBoards[3]=[{}];
  assert.match(run(t,13).review,/Delayed/);
  t.pairings.corrections.completed=at(40);
  assert.equal(run(t,42).scope,'rating');
  for(const [r,k] of [[1,'deadline'],[1,'results'],[2,'finished'],[2,'generated']]) {
    const a=fixture();
    delete a.pairings.corrections.rounds[r][k];
    assert.match(run(a,13).review,/missing/);
  }
  delete t.pairings.corrections;
  assert.ok(run(t,14).review);
});
test('policy, targeted mutation, duplicate, reversal and verification history',()=>{
  const t=fixture(), p=t.pairings, before=structuredClone(p.liveBoards);
  p.corrections.policy='Flexible';
  assert.throws(()=>c.apply(t,input));
  t.settings.fideRated='No';
  c.apply(t,input);
  assert.throws(()=>c.apply(t,input));
  assert.throws(()=>c.apply(t,{...input,corrected:'invalid'}));
  assert.deepEqual(c.historical(t,2,p.liveBoards),before);
  assert.deepEqual(c.historical(t,3,p.liveBoards),p.liveBoards);
  const control=structuredClone(before);
  control[1][0].result=input.corrected;
  assert.deepEqual(p.liveBoards,control);
  c.apply(t,{...input,corrected:'1 - 0'});
  assert.deepEqual(p.liveBoards,before);
  assert.equal(c.history(t).length,2);
  assert.notEqual(c.history(t)[0].id,c.history(t)[1].id);
  const change=(i,value)=>c.apply(t,{...input,gameId:c.key(1,p.liveBoards[1][i]),corrected:value});
  assert.throws(()=>change(1,'0 BYE'));
  change(2,'0 BYE');
  assert.equal(p.liveBoards[1][2].result,'0 BYE');
});
test('rating override never leaks after failure, reload or reversal',()=>{
  const t=fixture(), before=structuredClone(t.pairings.liveBoards);
  const late={...input,reportedAt:at(25)};
  c.apply(t,late);
  assert.throws(()=>c.rating(t,9,()=>true));
  const copy=JSON.parse(JSON.stringify(t));
  copy.pairings.corrections.completed=at(50);
  assert.throws(()=>c.rating(copy,8,()=>true));
  assert.throws(()=>c.rating(copy,9,()=>{throw Error('interrupted');}),/interrupted/);
  assert.equal(c.rating(copy,9,()=>copy.pairings.liveBoards[1][0].result),'0 - 1');
  assert.deepEqual(copy.pairings.liveBoards,before);
  c.apply(copy,{...late,corrected:'1 - 0'});
  assert.equal(c.pending(copy).size,0);
});
