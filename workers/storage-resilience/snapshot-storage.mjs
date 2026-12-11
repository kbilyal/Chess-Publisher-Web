// Candidate only: not wired into the production Worker.
// The caller must take the exact object key and full SHA-256 from the authorized
// D1 revision row. Never list or substitute an older snapshot on failure.
const hex = bytes => Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');
export const sha256 = async bytes => hex(await crypto.subtle.digest('SHA-256', bytes));
const integrity = message => Object.assign(new Error(message), { code: 'storage_integrity' });
const unavailable = () => Object.assign(new Error('No verified copy of the exact tournament revision is available.'), { code: 'snapshot_storage_unavailable', status: 503 });
function validateIdentity(key, checksum) {
  if (typeof key !== 'string' || !/^private\/organizers\/[A-Za-z0-9._-]+\/(?:[A-Za-z0-9._-]+\/)+revisions\/\d+-[a-f0-9]{16}\.json$/.test(key) ||
      key.split('/').some(part => part === '.' || part === '..') ||
      !/^[a-f0-9]{64}$/.test(checksum) || !key.endsWith('-' + checksum.slice(0, 16) + '.json')) {
    throw integrity('Invalid private revision storage identity.');
  }
}
async function verify(bytes, checksum) {
  if (!(bytes instanceof Uint8Array) || await sha256(bytes) !== checksum) throw integrity('Snapshot checksum mismatch.');
  return bytes;
}
// Adapters must return null for missing keys, throw for provider errors, and
// enforce bounded request deadlines. putIfAbsent must never replace a key.
export function makeR2Adapter(bucket) {
  return {
    async read(key) {
      const object = await bucket.get(key);
      return object ? new Uint8Array(await object.arrayBuffer()) : null;
    },
    async putIfAbsent(key, bytes) {
      await bucket.put(key, bytes, { onlyIf: new Headers({ 'If-None-Match': '*' }), httpMetadata: { contentType: 'application/json' } });
    }
  };
}
export function createSnapshotStorage({ b2, r2, preferred = 'r2', report = () => {} }) {
  if (!b2 || !r2 || !['r2', 'b2'].includes(preferred)) throw new Error('Both storage adapters are required.');
  const stores = { b2, r2 };
  const emit = (backend, operation, status) => { try { report({ backend, operation, status }); } catch { /* telemetry must not break storage */ } };
  async function readOne(backend, key, checksum) {
    const bytes = await stores[backend].read(key);
    if (bytes === null) return null;
    return verify(bytes, checksum);
  }
  async function writeOne(backend, key, checksum, bytes) {
    const existing = await readOne(backend, key, checksum);
    if (existing === null) await stores[backend].putIfAbsent(key, bytes);
    const saved = await readOne(backend, key, checksum);
    if (saved === null) throw unavailable();
    return backend;
  }
  return {
    async readExact({ key, checksum }) {
      validateIdentity(key, checksum);
      for (const backend of [preferred, preferred === 'r2' ? 'b2' : 'r2']) {
        try {
          const bytes = await readOne(backend, key, checksum);
          if (bytes !== null) {
            emit(backend, 'read', 'verified');
            return { bytes, backend };
          }
          emit(backend, 'read', 'missing');
        } catch (error) {
          emit(backend, 'read', error?.code === 'storage_integrity' ? 'integrity_error' : 'unavailable');
        }
      }
      throw unavailable();
    },
    async writeExact({ key, checksum, bytes }) {
      validateIdentity(key, checksum);
      // Clone before asynchronous work: callers cannot mutate the bytes in flight.
      const payload = await verify(new Uint8Array(bytes), checksum);
      const backends = ['b2', 'r2'];
      const outcomes = await Promise.allSettled(backends.map(backend => writeOne(backend, key, checksum, payload)));
      const durable = [], pending = [];
      outcomes.forEach((outcome, i) => {
        const backend = backends[i];
        if (outcome.status === 'fulfilled') {
          durable.push(backend);
          emit(backend, 'write', 'verified');
        } else {
          pending.push(backend);
          emit(backend, 'write', outcome.reason?.code === 'storage_integrity' ? 'integrity_error' : 'unavailable');
        }
      });
      if (outcomes.some(x => x.status === 'rejected' && x.reason?.code === 'storage_integrity')) throw integrity('Conflicting immutable snapshot bytes. Revision commit blocked.');
      if (!durable.length) throw unavailable();
      // A caller MUST atomically record durable/pending and the new revision
      // using its existing D1 CAS. This module never advances a revision itself.
      return { durable, pending, degraded: pending.length !== 0 };
    }
  };
}
