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

function outageHarness(backup) {
  let now = 10000, id = 0;
  const timers = new Map(), writes = [], events = {};
  const first = { cloud: { internalId: 'local-a', cloudTournamentId: 'remote-a' }, marker: 'a' };
  const second = { cloud: { internalId: 'local-b', cloudTournamentId: 'remote-b' }, marker: 'b' };
  const data = { currentTournament: 'A', tournaments: { A: first, B: second } };
  const window = {
    cpDesktopWebAllowed: true,
    cpWebAutoSaveSyncEnabled: () => true,
    cpWebBackupTournament: async (name, snapshot) => { writes.push(name); return backup(name, snapshot); },
    ChessPublisherCloudSyncInternals: { tournamentContentHash: async (_name, snapshot) => snapshot.marker, storedBaseFingerprint: () => 'old' },
    addEventListener(name, fn) { events[name] = fn; }, setInterval() { return 99; }, clearInterval() {}
  };
  const document = { visibilityState: 'visible', activeElement: null, getElementById: () => null, addEventListener() {} };
  vm.runInNewContext(source, { window, document, navigator: { onLine: true }, data, console, Date: { now: () => now },
    setTimeout: (fn, delay) => { const key = ++id; timers.set(key, { fn, at: now + delay, delay }); return key; },
    clearTimeout: key => timers.delete(key) });
  return { window, timers, writes, data, events, advance(ms) { now += ms; }, queue: tournaments => window.cpWebQueueAutosave({ data: { tournaments } }) };
}
test('shared provider failure stops the batch and rotates pending work fairly', async () => {
  let failed = true;
  const h = outageHarness(async () => failed ? { ok: false, error: { status: 503 } } : { ok: true, revision: 2 });
  h.queue(h.data.tournaments);
  await h.window.cpWebFlushAutosave();
  assert.deepEqual(h.writes, ['A'], 'Do not hit the failing dependency for every tournament.');
  failed = false;
  await h.window.cpWebFlushAutosave();
  assert.deepEqual(h.writes, ['A', 'B', 'A'], 'Both exact queued jobs remain; the failed job cannot starve others.');
});
test('foreground wait times out without releasing a live writer or losing a queued retry', async () => {
  let release, entered;
  const started = new Promise(resolve => { entered = resolve; });
  const result = new Promise(resolve => { release = resolve; });
  const h = outageHarness(async () => { entered(); return result; });
  h.queue({ A: h.data.tournaments.A });
  const upload = h.window.cpWebFlushAutosave();
  await started;
  let ran = false;
  const command = h.window.cpWebRunCloudExclusive(async () => { ran = true; });
  const rejected = assert.rejects(command, /Cloud save is still pending/);
  const timeout = [...h.timers.entries()].find(([, timer]) => timer.delay === 10000);
  assert.ok(timeout, 'Foreground lock wait has a finite deadline.');
  h.timers.delete(timeout[0]); timeout[1].fn();
  await rejected;
  assert.equal(ran, false);
  assert.equal(h.window.__cpOnlineCloudBusy, true, 'Do not unlock an unconfirmed live writer.');
  assert.ok([...h.timers.values()].some(t => t.delay === 250), 'Refused command re-arms pending work.');
  release({ ok: false, error: { status: 503 } });
  await upload;
  assert.equal(h.window.__cpOnlineCloudBusy, false);
  assert.ok([...h.timers.values()].some(t => t.at >= 12500), 'Original writer schedules its recovery after settling.');
});
test('refused exclusive operation does not cancel the sole autosave timer', async () => {
  const h = outageHarness(async () => ({ ok: true, revision: 2 }));
  h.queue({ A: h.data.tournaments.A });
  h.window.__cpOnlineCloudBusy = true;
  await assert.rejects(h.window.cpWebRunCloudExclusive(async () => { throw Error('must not run'); }), /Another Cloud sync/);
  assert.ok(h.timers.size > 0);
  h.window.__cpOnlineCloudBusy = false;
  await h.window.cpWebFlushAutosave();
  assert.deepEqual(h.writes, ['A']);
});

test('second device does not report current after a failed or deferred remote reception', async () => {
  let now = 10000, id = 0, receives = 0, probes = 0, mode = 'failed';
  const timers = new Map(), intervals = [];
  const tournament = { cloud: { internalId: 'local', cloudTournamentId: 'remote', baseRevision: 1 }, marker: 'old' };
  const data = { currentTournament: 'Test', tournaments: { Test: tournament } };
  const status = { textContent: '', dataset: {}, hidden: false };
  const window = {
    cpDesktopWebAllowed: true,
    cpWebAutoSaveSyncEnabled: () => true,
    cpWebProbeRemoteRevision: async () => { probes++; return tournament.cloud.baseRevision < 2 ? { id: 'remote', name: 'Test', revision: 2 } : null; },
    cpWebReceiveRemoteRevision: async () => {
      receives++;
      if (mode === 'failed') return { ok: false, error: { status: 503, code: 'b2_failure' } };
      if (mode === 'deferred') return { ok: true, skipped: true };
      tournament.cloud.baseRevision = 2;
      tournament.marker = 'new';
      return { ok: true, revision: 2 };
    },
    ChessPublisherCloudSyncInternals: { tournamentContentHash: async () => tournament.marker, storedBaseFingerprint: () => tournament.marker },
    addEventListener() {}, setInterval: fn => { intervals.push(fn); return 99; }, clearInterval() {}
  };
  const document = { visibilityState: 'visible', activeElement: null, getElementById: key => key === 'cpWebCloudSaveStatus' ? status : null, addEventListener() {} };
  vm.runInNewContext(source, { window, document, navigator: { onLine: true }, data, console,
    Date: { now: () => now },
    setTimeout: (fn, delay) => { const key = ++id; timers.set(key, { fn, at: now + delay }); return key; },
    clearTimeout: key => timers.delete(key) });
  await window.cpWebRefreshOpenTournament();
  assert.equal(receives, 1);
  assert.equal(tournament.cloud.baseRevision, 1);
  assert.equal(status.dataset.cpCloudState, 'pending');
  await window.cpWebRefreshOpenTournament();
  assert.equal(probes, 1, 'A failed receive must respect backoff.');
  now += 1000;
  mode = 'deferred';
  await window.cpWebRefreshOpenTournament();
  assert.equal(receives, 2);
  assert.equal(status.dataset.cpCloudState, 'pending', 'Deferred reception is not successful reception.');
  now += 1000;
  mode = 'recovered';
  await window.cpWebRefreshOpenTournament();
  assert.equal(receives, 3);
  assert.equal(tournament.cloud.baseRevision, 2);
  assert.equal(tournament.marker, 'new');
  assert.equal(status.dataset.cpCloudState, 'ok', 'Only the confirmed newer revision may mark the receiver current.');
});

test('server Retry-After hint delays subsequent autosave retries without hammering Hub', async () => {
  let now = 10000, id = 0;
  const timers = new Map(), writes = [];
  const t = { cloud: { internalId: 'local', cloudTournamentId: 'remote' }, marker: 'v1' };
  const data = { currentTournament: 'Test', tournaments: { Test: t } };
  const window = {
    cpDesktopWebAllowed: true,
    cpWebAutoSaveSyncEnabled: () => true,
    cpWebBackupTournament: async (_name, snapshot) => {
      writes.push(snapshot.marker);
      window.__cpLastHubRetryAfter = { untilMs: now + 18000, status: 503 };
      return { ok: false, error: { status: 503, code: 'storage_circuit_open' } };
    },
    ChessPublisherCloudSyncInternals: { tournamentContentHash: async (_n, s) => s.marker, storedBaseFingerprint: () => 'old' },
    addEventListener() {}, setInterval() { return 99; }, clearInterval() {}
  };
  const document = { visibilityState: 'visible', activeElement: null, getElementById: () => null, addEventListener() {} };
  vm.runInNewContext(source, { window, document, navigator: { onLine: true }, data, console,
    Date: { now: () => now },
    setTimeout: (fn, delay) => { const key = ++id; timers.set(key, { fn, at: now + delay, delay }); return key; },
    clearTimeout: key => timers.delete(key) });
  window.cpWebQueueAutosave({ data: { tournaments: { Test: t } } });
  await window.cpWebFlushAutosave();
  assert.equal(writes.length, 1);
  assert.ok([...timers.values()].some(timer => timer.at >= now + 18000), 'Autosave must honor server Retry-After cooldown.');
});

test('a background conflict cannot sync the open tournament and survives until reviewed', async () => {
  const h = outageHarness(async () => ({ updateAvailable: true }));
  const calls = [];
  h.window.cpCloudSyncCurrent = async ({ canApply }) => {
    assert.equal(canApply(), true);
    calls.push(h.data.currentTournament);
    return { conflict: true };
  };
  h.window.cpCloudResolveConflict = () => calls.push('review');
  h.queue({ B: h.data.tournaments.B });
  await h.window.cpWebFlushAutosave();
  await assert.rejects(h.window.cpWebReviewDisplayedConflict(), /Open “B”/);
  assert.deepEqual(calls, []);
  h.data.currentTournament = 'B';
  await h.window.cpWebReviewDisplayedConflict();
  assert.deepEqual(calls, ['B', 'review']);
});

test('review rechecks the tournament after waiting and before opening a resolver', async () => {
  const h = outageHarness(async () => ({ error: { code: 'cloud_true_conflict' } }));
  h.queue(h.data.tournaments);
  await h.window.cpWebFlushAutosave();
  let syncs = 0;
  h.window.cpCloudSyncCurrent = async ({canApply}) => {
    syncs++;
    h.data.currentTournament = 'A';
    assert.equal(canApply(), false);
    return { conflict: true };
  };
  h.window.cpCloudResolveConflict = () => assert.fail('stale dialog');
  const review = h.window.cpWebReviewDisplayedConflict();
  h.data.currentTournament = 'B';
  await assert.rejects(review, /Open “A”/);
  assert.equal(syncs, 0);
  await h.window.cpWebReviewDisplayedConflict();
  assert.equal(syncs, 1);
  h.data.tournaments.A.cloud.cloudTournamentId = 'replacement';
  await assert.rejects(h.window.cpWebReviewDisplayedConflict(), /warning has changed/);
  assert.equal(syncs, 1);
});

test('120-second write cooldown survives reconnect, new edits and explicit flush', async () => {
  const versions = [];
  const h = outageHarness(async (_, t) => {
    versions.push(t.marker);
    return versions.length === 1 ? {ok:false,error:{status:429,retryAfter:120}} : {ok:true,revision:2};
  });
  const a = h.data.tournaments.A;
  h.queue({A:a});
  await h.window.cpWebFlushAutosave();
  assert.equal([...h.timers.values()].at(-1).delay,120000);
  h.advance(60000);
  h.events.online();
  h.queue({A:{...a,marker:'latest'}});
  await h.window.cpWebFlushAutosave();
  await h.window.cpWebFlushPairingNow();
  assert.deepEqual(versions,['a']);
  h.advance(59999);
  await h.window.cpWebFlushAutosave();
  assert.deepEqual(versions,['a']);
  h.advance(1);
  await h.window.cpWebFlushAutosave();
  assert.deepEqual(versions,['a','latest']);
});

test('a failed receive respects the full server delay and blocks competing writes', async () => {
  const h = outageHarness(async () => ({ok:true,revision:3}));
  let probes = 0;
  h.window.cpWebProbeRemoteRevision = async () => {
    probes++;
    return probes === 1 ? {name:'A',id:'remote-a',revision:2} : null;
  };
  h.window.cpWebReceiveRemoteRevision = async () => ({ok:false,error:{status:503,retryAfter:120}});
  await h.window.cpWebRefreshOpenTournament();
  h.advance(119999);
  h.events.online();
  h.queue({A:h.data.tournaments.A});
  await h.window.cpWebFlushAutosave();
  await h.window.cpWebRefreshOpenTournament();
  assert.equal(probes,1);
  assert.deepEqual(h.writes,[]);
  h.advance(1);
  await h.window.cpWebRefreshOpenTournament();
  await h.window.cpWebFlushAutosave();
  assert.equal(probes,2);
  assert.deepEqual(h.writes,['A']);
});

test('private Cloud deletion protects the active record, queued saves and background conflicts by identity', async () => {
  const h = outageHarness(async () => ({ updateAvailable: true }));
  const block = h.window.cpWebCloudDeleteBlock;
  assert.match(block('remote-a', 'local-a'), /active/);
  assert.equal(block('remote-b', 'local-b'), '');
  h.queue({ B: h.data.tournaments.B });
  assert.match(block('remote-b', 'local-b'), /pending/);
  assert.match(block('replacement-id', 'local-b'), /pending/);
  assert.equal(block('remote-c', 'local-c'), '');
  await h.window.cpWebFlushAutosave();
  assert.match(block('remote-b', 'local-b'), /conflict/);
  assert.equal(block('remote-c', 'local-c'), '');
});
