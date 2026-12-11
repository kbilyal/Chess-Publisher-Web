import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const source = readFileSync('deploy/public-site/desktop-web/autosave.js', 'utf8');
test('provider failure cooldown survives edits and explicit pairing checkpoint; newest data retries', async () => {
  let now = 10000, id = 0, writes = [], fail = true, probes = 0;
  const timers = new Map(), intervals = [], events = {};
  const t = { cloud: { internalId: 'local', cloudTournamentId: 'remote' }, marker: 'first' };
  const data = { currentTournament: 'Test', tournaments: { Test: t } };
  const window = {
    cpDesktopWebAllowed: true,
    cpWebAutoSaveSyncEnabled: () => true,
    cpWebProbeRemoteRevision: async () => { probes++; return null; },
    cpWebReceiveRemoteRevision: async () => {},
    cpWebBackupTournament: async (_name, snapshot) => {
      writes.push(snapshot.marker);
      return fail ? { ok: false, error: { status: 503, code: 'b2_failure' } } : { ok: true, revision: 2 };
    },
    ChessPublisherCloudSyncInternals: {
      tournamentContentHash: async (_name, snapshot) => snapshot.marker,
      storedBaseFingerprint: () => 'old'
    },
    addEventListener: (name, fn) => { events[name] = fn; },
    setInterval: fn => { intervals.push(fn); return 99; },
    clearInterval() {}
  };
  const document = { visibilityState: 'visible', activeElement: null, getElementById: () => null, addEventListener() {} };
  const context = { window, document, navigator: { onLine: true }, data, console,
    Date: { now: () => now },
    setTimeout: (fn, delay) => { const key = ++id; timers.set(key, { fn, at: now + delay }); return key; },
    clearTimeout: key => timers.delete(key)
  };
  vm.runInNewContext(source, context);
  const queue = marker => window.cpWebQueueAutosave({ data: { tournaments: { Test: { ...t, marker } } } });
  queue('first');
  await window.cpWebFlushAutosave();
  assert.deepEqual(writes, ['first']);
  now += 100;
  queue('newest');
  await window.cpWebFlushAutosave({ respectBackoff: true });
  await window.cpWebFlushPairingNow();
  await intervals[0]();
  assert.deepEqual(writes, ['first'], 'New edits and pairing checkpoints cannot defeat backoff.');
  assert.equal(probes, 0, 'No competing background snapshot read during failed-write cooldown.');
  assert.ok([...timers.values()].every(timer => timer.at >= 12500), 'Queued retry must respect original cooldown deadline.');
  now = 12500;
  fail = false;
  await window.cpWebFlushAutosave();
  assert.deepEqual(writes, ['first', 'newest'], 'Only the latest queued content retries.');
  await intervals[0]();
  assert.equal(probes, 1, 'Normal inbound updates resume after successful save.');
});
