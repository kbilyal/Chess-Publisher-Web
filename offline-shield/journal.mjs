import { DatabaseSync } from 'node:sqlite';
import { digest } from './release.mjs';

// Isolated storage primitive, not wired to production tournament or Cloud writes.
// Authority provisioning and the server-side fence are prerequisites to integration.
export function openJournal(filename) {
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS streams (
      tournament TEXT PRIMARY KEY, epoch INTEGER NOT NULL,
      base_revision INTEGER NOT NULL, base_hash TEXT NOT NULL,
      head_revision INTEGER NOT NULL, head_hash TEXT NOT NULL,
      ack_revision INTEGER NOT NULL, ack_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS operations (
      tournament TEXT NOT NULL, revision INTEGER NOT NULL,
      id TEXT NOT NULL UNIQUE, previous_hash TEXT NOT NULL,
      hash TEXT NOT NULL, payload TEXT NOT NULL,
      PRIMARY KEY(tournament,revision)
    );`);
  const transaction = fn => {
    db.exec('BEGIN IMMEDIATE');
    try {const value=fn();db.exec('COMMIT');return value;}
    catch(error){db.exec('ROLLBACK');throw error;}
  };
  const get = id => db.prepare('SELECT * FROM streams WHERE tournament=?').get(id);
  const validate = (id,epoch,revision,hash) => {
    if(typeof id!=='string'||!id||!Number.isSafeInteger(epoch)||epoch<1||
      !Number.isSafeInteger(revision)||revision<0||!/^[a-f0-9]{64}$/.test(hash)) throw Error('Invalid stream identity');
  };
  return {
    initialize(id,epoch,revision,hash) {
      validate(id,epoch,revision,hash);
      return transaction(() => {
        const old=get(id);
        if(old) {
          if(old.epoch!==epoch||old.base_revision!==revision||old.base_hash!==hash) throw Error('Existing stream cannot be replaced');
          return old;
        }
        db.prepare('INSERT INTO streams VALUES (?,?,?,?,?,?,?,?)').run(id,epoch,revision,hash,revision,hash,revision,hash);
        return get(id);
      });
    },
    append({tournament,epoch,id,revision,previousHash,payload}) {
      validate(tournament,epoch,revision,previousHash);
      if(typeof id!=='string'||!id||typeof payload!=='string'||!payload) throw Error('Invalid operation');
      const hash=digest(JSON.stringify([tournament,epoch,revision,previousHash,id,payload]));
      return transaction(() => {
        const s=get(tournament);
        if(!s||s.epoch!==epoch) throw Error('Authority mismatch');
        const old=db.prepare('SELECT * FROM operations WHERE id=?').get(id);
        if(old) {
          if(old.tournament!==tournament||old.revision!==revision||old.hash!==hash) throw Error('Operation ID reused with different content');
          return old;
        }
        if(revision!==s.head_revision+1||previousHash!==s.head_hash) throw Error('Revision/hash discontinuity');
        db.prepare('INSERT INTO operations VALUES (?,?,?,?,?,?)').run(tournament,revision,id,previousHash,hash,payload);
        db.prepare('UPDATE streams SET head_revision=?,head_hash=? WHERE tournament=?').run(revision,hash,tournament);
        return db.prepare('SELECT * FROM operations WHERE id=?').get(id);
      });
    },
    pending(tournament,epoch) {
      const s=get(tournament);
      if(!s||s.epoch!==epoch) throw Error('Authority mismatch');
      return db.prepare('SELECT * FROM operations WHERE tournament=? AND revision>? ORDER BY revision').all(tournament,s.ack_revision);
    },
    acknowledge(tournament,epoch,revision,hash) {
      validate(tournament,epoch,revision,hash);
      return transaction(() => {
        const s=get(tournament);
        if(!s||s.epoch!==epoch) throw Error('Authority mismatch');
        if(revision<s.ack_revision||revision>s.head_revision) throw Error('Invalid acknowledgement revision');
        const expected=revision===s.base_revision?s.base_hash:db.prepare('SELECT hash FROM operations WHERE tournament=? AND revision=?').get(tournament,revision)?.hash;
        if(expected!==hash) throw Error('Acknowledgement hash mismatch');
        db.prepare('UPDATE streams SET ack_revision=?,ack_hash=? WHERE tournament=?').run(revision,hash,tournament);
        return get(tournament);
      });
    },
    status:get,
    close:()=>db.close()
  };
}
