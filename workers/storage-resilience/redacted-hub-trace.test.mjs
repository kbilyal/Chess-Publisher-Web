import assert from 'node:assert/strict';
import test from 'node:test';
import {summarizeTrace,aggregate} from './redacted-hub-trace.mjs';
test('only fixed categories and error codes are retained',()=>{
  const row=summarizeTrace({event:{request:{url:'https://example.test/api/v1/cloud/tournaments/private-id/snapshot?token=private-token',method:'GET',headers:{Authorization:'secret'}},response:{status:503}},outcome:'ok',wallTime:43012,logs:[{message:['b2_download_failed','private-player']}],exceptions:[]});
  assert.deepEqual(row,{route:'cloud-current-snapshot',method:'GET',status:503,outcome:'ok',wallMs:43012,codes:['b2_download_failed']});
  const result=JSON.stringify(aggregate([row,row]));
  assert.match(result,/"count":2/);
  assert.match(result,/"wallMaxMs":43012/);
  for(const secret of ['private-id','private-token','secret','private-player'])assert.ok(!result.includes(secret));
});
test('unknown paths are discarded and arbitrary status strings are not retained',()=>{
  assert.equal(summarizeTrace({event:{request:{url:'https://example.test/private',method:'GET'}}}),null);
  const row=summarizeTrace({event:{request:{url:'https://example.test/api/v1/arbiter/results',method:'POST'},response:{status:'private'}},outcome:'private',logs:[],exceptions:[]});
  assert.equal(row.status,0); assert.equal(row.outcome,'other'); assert.equal(row.wallMs,null);
});
