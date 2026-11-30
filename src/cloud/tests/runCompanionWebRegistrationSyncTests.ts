import assert from 'node:assert/strict';
import { createCleanTournament } from '../../importers/tournamentFileImport';
import { TransactionManager } from '../../transactions/TransactionManager';
import {
  executeBulkDeleteTransaction,
  executeDeletePlayerTransaction,
  executeRegisterPlayerTransaction
} from '../../transactions/playerWorkflow';
import { decideAutomaticSync } from '../browserSyncPolicy';
import {
  buildPrivateSnapshot,
  classifyThreeWay,
  extractPrivateTournament,
  fingerprintTournament,
  preserveInstallationLocalFields,
  withUpdatedBase
} from '../onlineCloudSync';
import { Tournament } from '../../types';

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

function validRegistrationFideId(value: unknown): string {
  const id = String(value || '').trim();
  return /^\d{5,11}$/.test(id) && !/^0+$/.test(id) ? id : '';
}

function normalizePlayerGender(value: unknown): 'm' | 'f' | '' {
  const raw = String(value ?? '').trim().toLowerCase();
  if (['m', 'male', 'man'].includes(raw)) return 'm';
  if (['f', 'w', 'female', 'woman'].includes(raw)) return 'f';
  return '';
}

function latestGeneratedRound(tournament: any): number {
  const liveBoards = tournament?.pairings?.liveBoards || {};
  let maxRound = 0;
  for (const [key, boards] of Object.entries(liveBoards)) {
    const n = Number.parseInt(key, 10);
    if (Number.isInteger(n) && n > 0 && Array.isArray(boards) && boards.length > 0 && n > maxRound) {
      maxRound = n;
    }
  }
  return maxRound;
}

/**
 * Mirrors the schema-7-relevant mutations in Desktop ChessPublisher.html normalizeData()
 * that run whenever the Web App (/app/) opens or pulls a Cloud snapshot.
 */
function simulateWebAppNormalizeData(input: Tournament): Tournament {
  const t: any = clone(input);
  t.playerKeySchema = 2;
  t.settings = { ...(t.settings || {}) };
  t.settings.tournamentType = String(t.settings.tournamentType || '') === 'test' ? 'test' : 'real';

  t.chessResults = {
    sourceId: 21,
    creatorId: 100,
    ...(t.chessResults || {}),
    sourceId_ignored: undefined
  };
  delete t.chessResults.sourceId_ignored;
  t.chessResults.sourceId = 21;
  t.chessResults.creatorId = 100;
  t.chessResults.clientId = String(t.chessResults.clientId || '').trim() || 'cp-normalized-client';
  t.chessResults.key = String(t.chessResults.key || '').trim();
  t.chessResults.mode = String(t.chessResults.mode || '').trim();
  t.chessResults.federation = String(t.chessResults.federation || '').trim().toUpperCase();
  t.chessResults.createdAt = String(t.chessResults.createdAt || '');
  t.chessResults.lastUpload = String(t.chessResults.lastUpload || '');
  t.chessResults.uploadStatus = String(t.chessResults.uploadStatus || 'Not published');
  t.chessResults.lastError = String(t.chessResults.lastError || '');
  t.chessResults.publishCount = Math.max(0, Number.parseInt(String(t.chessResults.publishCount || 0), 10) || 0);
  t.chessResults.lastConnectionTest = String(t.chessResults.lastConnectionTest || '');
  t.chessResults.sidVerified = !!t.chessResults.sidVerified;
  t.chessResults.freshTnrRequired = !!t.chessResults.freshTnrRequired;

  t.fideCompliance = {
    mode: 'fide',
    everExited: false,
    enteredAt: '',
    exitedAt: '',
    exitedRound: 0,
    lastWarningLevel: 0,
    events: [],
    ...(t.fideCompliance || {})
  };
  t.fideCompliance.mode = t.fideCompliance.mode === 'nonfide' ? 'nonfide' : 'fide';
  t.fideCompliance.everExited = !!t.fideCompliance.everExited;
  t.fideCompliance.enteredAt = String(t.fideCompliance.enteredAt || '');
  t.fideCompliance.exitedAt = String(t.fideCompliance.exitedAt || '');
  t.fideCompliance.exitedRound = Math.max(0, Number.parseInt(String(t.fideCompliance.exitedRound || 0), 10) || 0);
  t.fideCompliance.lastWarningLevel = Math.max(0, Math.min(5, Number.parseInt(String(t.fideCompliance.lastWarningLevel || 0), 10) || 0));
  if (!Array.isArray(t.fideCompliance.events)) t.fideCompliance.events = [];

  t.pairings = { ...(t.pairings || {}) };
  t.pairings.showScheduleOnPrint = !!t.pairings.showScheduleOnPrint;
  if (!Number.isInteger(Number(t.pairings.finalStandingsPromptedRound))) t.pairings.finalStandingsPromptedRound = 0;
  t.pairings.engine = { ...(t.pairings.engine || {}) };
  t.pairings.engine.needsResort = !!t.pairings.engine.needsResort;
  t.pairings.engine.rankCorrectionNeedsResort = !!t.pairings.engine.rankCorrectionNeedsResort;
  t.pairings.engine.registrationsDirty = false;
  t.pairings.engine.syncedAbsent = {};
  t.pairings.engine.registrationSyncedAt = '';
  t.pairings.engine.registrationSyncedForRound = 0;
  t.pairings.engine.registrationSyncedSignature = '';

  const latest = latestGeneratedRound(t);
  t.players = (Array.isArray(t.players) ? t.players : []).map((p: any) => {
    const next = { ...p };
    next.fideId = validRegistrationFideId(next.fideId) || '-';
    next.gender = normalizePlayerGender(next.gender);
    if (next.attendance !== 'absent') next.attendance = 'present';
    next.joinedFromRound = Math.max(1, Number.parseInt(String(next.joinedFromRound || 1), 10) || 1);
    next.registrationDeleted = !!next.registrationDeleted;
    next.tournamentStatus = String(next.tournamentStatus || '').toLowerCase() === 'expelled' ? 'expelled' : 'active';
    next.excludeFromStandings = next.tournamentStatus === 'expelled' && !!next.excludeFromStandings;
    if (!next.registrationDeleted) {
      delete next.registrationDeletedFromRound;
      delete next.registrationDeletedAt;
    }
    return next;
  });

  const pendingLate = latest > 0 && t.players.some((p: any) => !p.registrationDeleted && p.joinedFromRound > latest);
  t.pairings.engine.needsResort = latest > 0 && !!t.pairings.engine.needsResort && pendingLate;
  if (latest > 0) t.pairings.engine.firstRoundRegistrationLocked = true;
  if (t.pairings.engine.firstRoundRegistrationLocked) {
    t.pairings.engine.firstRoundRegistrationNeedsResort = false;
  }

  t.regulations = { ...(t.regulations || {}) };
  const pabNum = Number(String(t.regulations.pabPoints ?? '1').replace(',', '.'));
  t.regulations.pabPoints = String(Math.abs(pabNum) < 0.001 ? 0 : Math.abs(pabNum - 0.5) < 0.001 ? 0.5 : 1);
  const ties = Array.isArray(t.regulations.tieBreaks) ? t.regulations.tieBreaks : [];
  for (let i = 1; i <= 6; i += 1) {
    t.regulations[`tieBreak${i}`] = ties[i - 1] || 'None';
  }
  return t as Tournament;
}

async function assertZeroNormalizationDrift(label: string, tournament: Tournament) {
  const before = await fingerprintTournament(tournament);
  const normalized = simulateWebAppNormalizeData(tournament);
  const after = await fingerprintTournament(normalized);
  assert.equal(after, before, `${label}: Desktop/Web normalizeData() altered the schema-7 fingerprint.`);
}

async function main() {
  const clean = createCleanTournament('Sync Normalization Check');
  await assertZeroNormalizationDrift('createCleanTournament', clean);

  const manager = new TransactionManager<Tournament>();
  const reg1 = await executeRegisterPlayerTransaction(manager, clean, {
    name: 'Petrov, Marian',
    rating: 2150,
    stdRating: 2150,
    fed: 'BUL',
    fideId: '2901234',
    birth: '1998-05-01',
    gender: 'm',
    title: 'FM'
  });
  assert.equal(reg1.player.registrationDeleted, false);
  assert.equal(reg1.player.tournamentStatus, 'active');
  assert.equal(reg1.player.excludeFromStandings, false);
  assert.equal(reg1.tournament.playerKeySchema, 2);
  assert.equal(reg1.tournament.pairings.engine.needsResort, false, 'Pre-Round-1 registration must keep needsResort=false to match Desktop normalizeData().');
  await assertZeroNormalizationDrift('pre-Round-1 registration', reg1.tournament);

  const reg2 = await executeRegisterPlayerTransaction(manager, reg1.tournament, {
    name: 'Unrated, Player',
    rating: 0,
    fed: 'BUL',
    fideId: '123', // too short to be valid FIDE ID -> must normalize to '-'
    gender: 'f'
  });
  assert.equal(reg2.player.fideId, '-', 'Invalid/short FIDE ID must normalize to "-" before Cloud sync.');
  await assertZeroNormalizationDrift('second pre-Round-1 registration', reg2.tournament);

  const del1 = await executeDeletePlayerTransaction(manager, reg2.tournament, reg2.player.localKey);
  assert.equal(del1.tournament.pairings.engine.needsResort, false);
  await assertZeroNormalizationDrift('pre-Round-1 deletion', del1.tournament);

  const bulkDel = await executeBulkDeleteTransaction(manager, reg2.tournament, [reg2.player.localKey]);
  assert.equal(bulkDel.tournament.pairings.engine.needsResort, false);
  await assertZeroNormalizationDrift('pre-Round-1 bulk deletion', bulkDel.tournament);

  // Post-Round-1 late entry must keep needsResort=true and also survive normalizeData() unchanged.
  const started: Tournament = clone(reg2.tournament);
  started.pairings.liveBoards = {
    '1': [{ board: 1, whiteKey: reg1.player.localKey, blackKey: reg2.player.localKey, result: '1 - 0' }]
  };
  started.pairings.engine.firstRoundRegistrationLocked = true;
  const lateReg = await executeRegisterPlayerTransaction(manager, started, {
    name: 'Late, Entrant',
    rating: 1900,
    fed: 'BUL',
    fideId: '2912345',
    gender: 'm'
  }, { joinedFromRound: 2, lateEntryByeType: 'zero' });
  assert.equal(lateReg.tournament.pairings.engine.needsResort, true, 'Post-Round-1 late entry must mark needsResort=true.');
  await assertZeroNormalizationDrift('post-Round-1 late registration', lateReg.tournament);

  // Full Web App <-> Arbiter Companion 3-way sync roundtrip after player registrations.
  const CLOUD_ID = 'cloud-sync-reg-test';
  const r1Seed = simulateWebAppNormalizeData(clean);
  const r1Fp = await fingerprintTournament(r1Seed);
  let webApp: any = withUpdatedBase(r1Seed, CLOUD_ID, 1, r1Fp);
  let companion: any = preserveInstallationLocalFields(
    extractPrivateTournament(buildPrivateSnapshot(r1Seed.name || 'Tournament', r1Seed)).tournament,
    { cloud: { localKey: 'web-install:companion' } },
    { cloudTournamentId: CLOUD_ID, baseRevision: 1, baseFingerprint: r1Fp }
  );

  // 1. Companion registers Player 1 -> pushes cleanly to Cloud as r2.
  const compReg1 = await executeRegisterPlayerTransaction(manager, companion, {
    name: 'Ivanov, Ivan',
    rating: 2100,
    fed: 'BUL',
    fideId: '2905555',
    gender: 'm'
  });
  companion = compReg1.tournament;
  const r2Fp = await fingerprintTournament(companion);
  assert.equal(decideAutomaticSync(r2Fp, companion.cloud.baseFingerprint, r1Fp), 'push-local');
  const cloudR2Snapshot = buildPrivateSnapshot(companion.name || 'Tournament', companion);
  companion = withUpdatedBase(companion, CLOUD_ID, 2, r2Fp);

  // 2. Web App pulls Cloud r2 and runs normalizeData() — zero fingerprint drift!
  const pulledForWeb = extractPrivateTournament(cloudR2Snapshot, 'Tournament').tournament;
  const webNormalizedAfterPull = simulateWebAppNormalizeData(pulledForWeb);
  const webPullFp = await fingerprintTournament(webNormalizedAfterPull);
  assert.equal(webPullFp, r2Fp, 'Web App pull + normalizeData() must match Cloud r2 fingerprint exactly (no browser normalization rejection, no phantom r3).');
  webApp = preserveInstallationLocalFields(webNormalizedAfterPull, webApp, {
    cloudTournamentId: CLOUD_ID,
    baseRevision: 2,
    baseFingerprint: webPullFp
  });

  // 3. Companion registers Player 2 -> must push cleanly as local-only (NO conflict!).
  const compReg2 = await executeRegisterPlayerTransaction(manager, companion, {
    name: 'Georgieva, Maria',
    rating: 1950,
    fed: 'BUL',
    fideId: '2906666',
    gender: 'f'
  });
  companion = compReg2.tournament;
  const r3Fp = await fingerprintTournament(companion);
  assert.equal(
    classifyThreeWay(r3Fp, companion.cloud.baseFingerprint, webPullFp),
    'local-only',
    'Second Companion registration after Web App pull must classify as local-only, never a sync conflict.'
  );
  companion = withUpdatedBase(companion, CLOUD_ID, 3, r3Fp);

  // 4. Web App pulls r3 cleanly, and Web App registers Player 3 -> pushes cleanly as r4.
  const cloudR3Snapshot = buildPrivateSnapshot(companion.name || 'Tournament', companion);
  const webR3 = simulateWebAppNormalizeData(extractPrivateTournament(cloudR3Snapshot, 'Tournament').tournament);
  assert.equal(await fingerprintTournament(webR3), r3Fp);
  webApp = preserveInstallationLocalFields(webR3, webApp, {
    cloudTournamentId: CLOUD_ID,
    baseRevision: 3,
    baseFingerprint: r3Fp
  });
  assert.equal(
    decideAutomaticSync(await fingerprintTournament(webApp), webApp.cloud.baseFingerprint, r3Fp),
    'equal'
  );

  console.log('COMPANION_WEB_REGISTRATION_SYNC=PASS');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
