import test from 'node:test';
import assert from 'node:assert/strict';
import { createSnapshotStorage, sha256, makeR2Adapter } from './snapshot-storage.mjs';

const bytes = new TextEncoder().encode('{"data":{"tournaments":{"Fixture":{}}}}');
const checksum = await sha256(bytes);
const key = 'private/organizers/org-fixture/tournaments/cloud-fixture/revisions/000001-' + checksum.slice(0,16) + '.json';
const revision = { key, checksum, bytes };
function store() {
  const values = new Map();
  return { values, down: false, writes: 0,
    async read(key) { if (this.down) throw Error('503'); return values.get(key)?.slice() ?? null; },
    async putIfAbsent(key, data) { if (this.down) throw Error('503'); if (!values.has(key)) { values.set(key, data.slice()); this.writes++; } }
  };
}
function fixture() {
  const b2 = store(), r2 = store(), events = [];
  return { b2, r2, events, storage: createSnapshotStorage({ b2, r2, report: event => events.push(event) }) };
}
test('both copies, exact read and idempotent retry', async () => {
  const { b2, r2, storage } = fixture();
  assert.deepEqual(await storage.writeExact(revision), { durable: ['b2','r2'], pending: [], degraded: false });
  assert.equal((await storage.readExact(revision)).backend, 'r2');
  await storage.writeExact(revision);
  assert.equal(b2.writes, 1); assert.equal(r2.writes, 1);
});
test('B2 outage: verified R2 copy, pending B2 repair, no revision substitution', async () => {
  const { b2, r2, storage } = fixture(); b2.down = true;
  assert.deepEqual(await storage.writeExact(revision), { durable: ['r2'], pending: ['b2'], degraded: true });
  assert.deepEqual((await storage.readExact(revision)).bytes, bytes);
  await assert.rejects(storage.readExact({ ...revision, key: key.replace('000001','000002') }), { code: 'snapshot_storage_unavailable' });
  b2.down = false;
  await storage.writeExact(revision); r2.down = true;
  assert.equal((await storage.readExact(revision)).backend, 'b2');
});
test('R2 outage and legacy B2 read', async () => {
  const { b2, r2, storage } = fixture(); r2.down = true;
  assert.deepEqual(await storage.writeExact(revision), { durable: ['b2'], pending: ['r2'], degraded: true });
  assert.deepEqual((await storage.readExact(revision)).bytes, bytes);
  assert.equal(b2.writes, 1);
});
test('both providers unavailable: no commit permission', async () => {
  const { b2, r2, storage } = fixture(); b2.down = r2.down = true;
  await assert.rejects(storage.writeExact(revision), { code: 'snapshot_storage_unavailable' });
  await assert.rejects(storage.readExact(revision), { code: 'snapshot_storage_unavailable' });
});
test('checksum mismatch is never returned, valid replica may serve exact revision', async () => {
  const { b2, r2, events, storage } = fixture();
  await storage.writeExact(revision);
  r2.values.set(key, new Uint8Array([9]));
  assert.equal((await storage.readExact(revision)).backend, 'b2');
  assert.ok(events.some(x => x.backend === 'r2' && x.status === 'integrity_error'));
  await assert.rejects(storage.writeExact(revision), { code: 'storage_integrity' });
  assert.deepEqual(r2.values.get(key), new Uint8Array([9]));
  b2.values.set(key, new Uint8Array([8]));
  await assert.rejects(storage.readExact(revision), { code: 'snapshot_storage_unavailable' });
});
test('invalid input or wrong digest cannot write', async () => {
  const { b2, r2, storage } = fixture();
  await assert.rejects(storage.writeExact({ ...revision, bytes: new Uint8Array([1]) }), { code: 'storage_integrity' });
  await assert.rejects(storage.readExact({ ...revision, key: key.replace('org-fixture','..') }), { code: 'storage_integrity' });
  assert.equal(b2.writes + r2.writes, 0);
});
test('R2 adapter uses atomic conditional creation', async () => {
  const bucket = { async put(k, data, opts) { assert.equal(k,key); assert.equal(opts.onlyIf.get('If-None-Match'), '*'); return null; }, async get() { return { arrayBuffer: async () => bytes.slice().buffer }; } };
  const adapter = makeR2Adapter(bucket);
  await adapter.putIfAbsent(key, bytes);
  assert.deepEqual(await adapter.read(key), bytes);
});
