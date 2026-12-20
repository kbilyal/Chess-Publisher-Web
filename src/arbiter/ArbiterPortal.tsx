import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Loader2, ShieldCheck, Smartphone, Wifi, WifiOff } from 'lucide-react';
import { arbiterApi, ArbiterTournamentView } from './arbiterApi';
import './arbiter-confirmation.css';

const DEVICE_KEY = 'cp.arbiter.device.v1';
const standardResults = ['1 - 0', '½ - ½', '0 - 1'] as const;
const standardResultLabels = { '1 - 0': 'White wins', '½ - ½': 'Draw', '0 - 1': 'Black wins' };
const specialResults = ['1F - 0F', '0F - 1F', '0F - 0F'] as const;
const allowedResults = [...standardResults, ...specialResults] as const;
const CLEAR_RESULT = '-' as const;
const administrativeEntryTypes = new Set(['PAB', 'REQUESTED_BYE', 'ZERO_POINT_BYE', 'UNPAIRED', 'ABSENT', 'WITHDRAWN']);

type ArbiterResult = typeof allowedResults[number];
type ArbiterSubmissionResult = ArbiterResult | typeof CLEAR_RESULT;
type OverwriteApproval = { from: string; to: ArbiterSubmissionResult };
type OverwriteConfirmation = {
  key: string;
  round: number;
  board: number;
  whiteKey: string;
  blackKey: string;
  whiteName: string;
  blackName: string;
  currentResult: string;
  nextResult: ArbiterSubmissionResult;
  source: 'selection' | 'sync-preflight';
};
type ResultObservation = {
  key: string;
  round: number;
  board: number;
  whiteKey: string;
  blackKey: string;
  result: string;
};
type ExternalResultNotice = {
  key: string;
  previousResult: string;
};

function safeReadStorage(area: Storage | undefined, key: string) {
  try {
    return area?.getItem(key) || '';
  } catch {
    return '';
  }
}

function safeWriteStorage(area: Storage | undefined, key: string, value: string) {
  try {
    area?.setItem(key, value);
  } catch {}
}

function safeRemoveStorage(area: Storage | undefined, key: string) {
  try {
    area?.removeItem(key);
  } catch {}
}

function accessCodeFromUrl() {
  return new URLSearchParams(window.location.search).get('arbiter')?.trim() || '';
}

function deviceId() {
  const existing = safeReadStorage(localStorage, DEVICE_KEY);
  if (existing) return existing;
  const id = `arbiter-web:${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
  safeWriteStorage(localStorage, DEVICE_KEY, id);
  return id;
}

function sessionStorageKey(accessCode: string) {
  return `cp.arbiter.session.${accessCode.slice(0, 20)}`;
}

function loadSavedDrafts(key: string): Record<string, string> {
  const raw = safeReadStorage(typeof sessionStorage !== 'undefined' ? sessionStorage : undefined, key);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const valid: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string' && isAllowedSubmissionResult(v)) valid[k] = v;
    }
    return valid;
  } catch {
    return {};
  }
}

function latestRound(view: ArbiterTournamentView | null) {
  if (!view) return 0;
  return Object.keys(view.pairings?.liveBoards || {})
    .map(Number)
    .filter(value => Number.isFinite(value) && value > 0)
    .reduce((max, value) => Math.max(max, value), 0);
}

function playerLabel(view: ArbiterTournamentView, key: string) {
  const player = view.players.find(item => item.localKey === key);
  if (!player) return { name: key || '—', meta: '' };
  const title = player.title ? `${player.title} ` : '';
  return {
    name: `${title}${player.name}`.trim(),
    meta: `${player.fed || 'FID'} · ${player.rating || '—'}${player.fideId && player.fideId !== '-' ? ` · FIDE ${player.fideId}` : ''}`
  };
}

function matchingBoard(view: ArbiterTournamentView, round: number, board: number, whiteKey: string, blackKey: string) {
  const boards = view.pairings?.liveBoards?.[String(round)] || [];
  const candidate = boards.find(item => Number(item.board) === Number(board));
  if (!candidate) return null;
  if (String(candidate.whiteKey || '') !== whiteKey || String(candidate.blackKey || '') !== blackKey) return null;
  return candidate;
}

function isNormalGame(board: { whiteKey?: string; blackKey?: string; entryType?: string }) {
  return Boolean(board.whiteKey && board.blackKey) && !administrativeEntryTypes.has(String(board.entryType || ''));
}

function isAllowedResult(result: string): result is ArbiterResult {
  return allowedResults.includes(result as ArbiterResult);
}

function isAllowedSubmissionResult(result: string): result is ArbiterSubmissionResult {
  return result === CLEAR_RESULT || isAllowedResult(result);
}

function recordedResult(result: unknown) {
  return String(result || CLEAR_RESULT);
}

function resultLabel(result: string) {
  return result === CLEAR_RESULT ? 'No result' : result;
}

function resultObservationKey(round: number, board: number, whiteKey: string, blackKey: string) {
  return JSON.stringify([round, Number(board), whiteKey, blackKey]);
}

function snapshotResults(view: ArbiterTournamentView) {
  const snapshot: Record<string, ResultObservation> = {};
  for (const [roundText, boards] of Object.entries(view.pairings?.liveBoards || {})) {
    const round = Number(roundText);
    if (!Number.isInteger(round) || round <= 0) continue;
    for (const board of boards) {
      if (!isNormalGame(board)) continue;
      const boardNumber = Number(board.board);
      if (!Number.isInteger(boardNumber) || boardNumber <= 0) continue;
      const whiteKey = String(board.whiteKey || '');
      const blackKey = String(board.blackKey || '');
      const identity = resultObservationKey(round, boardNumber, whiteKey, blackKey);
      snapshot[identity] = {
        key: identity,
        round,
        board: boardNumber,
        whiteKey,
        blackKey,
        result: recordedResult(board.result)
      };
    }
  }
  return snapshot;
}

function currentResultForNotice(notice: ExternalResultNotice, snapshot: Record<string, ResultObservation> | null) {
  const pairing = snapshot?.[notice.key];
  return pairing && pairing.result !== notice.previousResult ? pairing : undefined;
}

export const ArbiterPortal: React.FC = () => {
  const accessCode = useMemo(accessCodeFromUrl, []);
  const storageKey = useMemo(() => sessionStorageKey(accessCode), [accessCode]);
  const draftsStorageKey = `${storageKey}.drafts`;
  const [sessionToken, setSessionToken] = useState(() => accessCode ? safeReadStorage(localStorage, storageKey) : '');
  const [name, setName] = useState('');
  const [view, setView] = useState<ArbiterTournamentView | null>(null);
  const resultSnapshot: Record<string, ResultObservation> | null = useMemo(() => view ? snapshotResults(view) : null, [view]);
  const [sessionName, setSessionName] = useState('');
  const [activeRound, setActiveRound] = useState(0);
  const [followNewestRound, setFollowNewestRound] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, string>>(() => accessCode ? loadSavedDrafts(`${storageKey}.drafts`) : {});
  const [boardQuery, setBoardQuery] = useState('');
  const [expandedExtras, setExpandedExtras] = useState<Record<string, boolean>>({});
  const [overwriteConfirmation, setOverwriteConfirmation] = useState<OverwriteConfirmation | null>(null);
  const [externalResultNotices, setExternalResultNotices] = useState<ExternalResultNotice[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [discardedDrafts, setDiscardedDrafts] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [refreshState, setRefreshState] = useState<'loading' | 'live' | 'stale'>('loading');
  const pollRef = useRef<number | null>(null);
  const overwriteApprovalsRef = useRef<Record<string, OverwriteApproval>>({});
  const observedResultsRef = useRef<Record<string, ResultObservation> | null>(null);
  const ownResultWritesRef = useRef<Record<string, string>>({});
  const acceptedViewRef = useRef<ArbiterTournamentView | null>(null);
  const loadInFlightRef = useRef(false);
  const pollFailuresRef = useRef(0);
  const nextPollAtRef = useRef(0);
  const busyRef = useRef(false);
  const sessionTokenRef = useRef(sessionToken);
  busyRef.current = busy;
  sessionTokenRef.current = sessionToken;

  const newestRound = latestRound(view);
  useEffect(() => {
    if (busy || overwriteConfirmation) return;
    const currentBoards = view?.pairings.liveBoards[String(activeRound)];
    if (!currentBoards) {
      setActiveRound(newestRound);
      setFollowNewestRound(true);
      return;
    }
    const hasDrafts = !view?.pairings.finalizedRounds?.[String(activeRound)]
      && currentBoards.some(board => {
        const draft = drafts[resultObservationKey(activeRound, board.board, board.whiteKey, board.blackKey)];
        return isNormalGame(board) && draft && draft !== recordedResult(board.result);
      });
    if (followNewestRound && !hasDrafts) setActiveRound(newestRound);
  }, [activeRound, busy, drafts, followNewestRound, newestRound, overwriteConfirmation, view]);

  const acceptTournamentView = (next: ArbiterTournamentView) => {
    const previous = acceptedViewRef.current;
    if (previous?.id === next.id && previous.revision > next.revision) return;
    acceptedViewRef.current = next;
    setView(current => current?.id === next.id && current.revision > next.revision ? current : next);
  };

  const loadTournament = async (token = sessionToken, quiet = false) => {
    if (!token || loadInFlightRef.current) return;
    if (quiet && (!navigator.onLine || document.visibilityState === 'hidden' || busyRef.current || Date.now() < nextPollAtRef.current)) return;
    loadInFlightRef.current = true;
    if (!quiet) setBusy(true);
    try {
      const known = quiet && pollFailuresRef.current === 0 ? acceptedViewRef.current : null;
      const response = known ? await arbiterApi.pollTournament(token, known) : await arbiterApi.tournament(token);
      if (sessionTokenRef.current !== token) return;
      if (response?.unchanged === true) {
        if (response.ok !== true || !known || !response.session?.name || response.tournament?.id !== known.id ||
            response.tournament.revision !== known.revision) {
          throw new Error('Cloud returned an invalid unchanged-revision response.');
        }
        pollFailuresRef.current = 0;
        nextPollAtRef.current = 0;
        setSessionName(response.session.name);
        setRefreshState('live');
        return known;
      }
      if (response?.ok !== true || !response.session?.name || !response.tournament?.id ||
          !Number.isSafeInteger(response.tournament.revision) || !Array.isArray(response.tournament.players) ||
          !response.tournament.pairings?.liveBoards) {
        throw new Error('Cloud returned incomplete tournament data. Retrying connection safely.');
      }
      acceptTournamentView(response.tournament);
      setSessionName(response.session.name);
      pollFailuresRef.current = 0;
      nextPollAtRef.current = 0;
      setRefreshState('live');
      if (!quiet) setMessage('Connected · live Cloud state is current.');
      return response.tournament;
    } catch (error: any) {
      if (sessionTokenRef.current !== token) throw error;
      setRefreshState('stale');
      // A failing storage dependency must not be hammered by every connected phone.
      // Keep the first retry at 5s (or server Retry-After), then back off to 10/20/40/60s with jitter.
      pollFailuresRef.current += 1;
      const serverRetryMs = Number(error?.retryAfterSec) > 0 ? Math.min(60000, Number(error.retryAfterSec) * 1000) : 0;
      const retryDelay = Math.min(60000, 5000 * 2 ** Math.min(4, pollFailuresRef.current - 1));
      const jitter = pollFailuresRef.current > 1 ? Math.random() * 1000 : 0;
      nextPollAtRef.current = (pollFailuresRef.current === 1 && serverRetryMs === 0)
        ? 0
        : Date.now() + Math.max(retryDelay + jitter, serverRetryMs);
      if (error?.status === 401 || error?.status === 403) {
        safeRemoveStorage(localStorage, storageKey);
        // Keep invitation-scoped drafts until a newly authorized session can
        // validate their exact round, board and player identities against Cloud.
        overwriteApprovalsRef.current = {};
        ownResultWritesRef.current = {};
        setOverwriteConfirmation(null);
        setDiscardedDrafts(false);
        setExternalResultNotices([]);
        setSessionToken('');
        acceptedViewRef.current = null;
        setView(null);
        setMessage('Session is no longer valid. Rejoin using your name. Unsent results are kept in this tab; if the invitation was revoked, ask the organizer for a new QR code.');
      } else if (!quiet) {
        setMessage(error?.message || 'Could not synchronize the tournament.');
      }
      throw error;
    } finally {
      loadInFlightRef.current = false;
      if (!quiet) setBusy(false);
    }
  };

  useEffect(() => {
    if (!accessCode) return;
    const area = typeof sessionStorage !== 'undefined' ? sessionStorage : undefined;
    if (Object.keys(drafts).length) safeWriteStorage(area, draftsStorageKey, JSON.stringify(drafts));
    else safeRemoveStorage(area, draftsStorageKey);
  }, [accessCode, drafts, draftsStorageKey]);

  useEffect(() => {
    if (!Object.keys(drafts).length) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeUnload);
    return () => window.removeEventListener('beforeunload', warnBeforeUnload);
  }, [drafts]);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      pollFailuresRef.current = 0;
      nextPollAtRef.current = 0;
      if (sessionTokenRef.current) void loadTournament(sessionTokenRef.current, true).catch(() => undefined);
    };
    const onOffline = () => setOnline(false);
    const onWake = () => {
      if (document.visibilityState === 'hidden') return;
      pollFailuresRef.current = 0;
      nextPollAtRef.current = 0;
      if (sessionTokenRef.current) void loadTournament(sessionTokenRef.current, true).catch(() => undefined);
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) onWake();
    };
    const onPageHide = () => {
      if (!accessCode) return;
      const area = typeof sessionStorage !== 'undefined' ? sessionStorage : undefined;
      if (Object.keys(drafts).length) safeWriteStorage(area, draftsStorageKey, JSON.stringify(drafts));
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onWake);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onWake);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessCode, drafts, draftsStorageKey]);

  useEffect(() => {
    if (!sessionToken) return;
    pollFailuresRef.current = 0;
    nextPollAtRef.current = 0;
    void loadTournament(sessionToken).catch(() => undefined);
    pollRef.current = window.setInterval(() => void loadTournament(sessionToken, true).catch(() => undefined), 5000);
    const synchronizeWhenActive = () => {
      if (document.visibilityState === 'visible') void loadTournament(sessionToken, true).catch(() => undefined);
    };
    window.addEventListener('focus', synchronizeWhenActive);
    document.addEventListener('visibilitychange', synchronizeWhenActive);
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
      window.removeEventListener('focus', synchronizeWhenActive);
      document.removeEventListener('visibilitychange', synchronizeWhenActive);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionToken]);

  useEffect(() => {
    if (!view || !resultSnapshot) {
      observedResultsRef.current = null;
      return;
    }

    const previousSnapshot = observedResultsRef.current;
    observedResultsRef.current = resultSnapshot;

    const resolvedDraftKeys: string[] = [];
    let discarded = false;
    for (const [key, draft] of Object.entries(drafts)) {
      const pairing = resultSnapshot[key];
      // Older drafts also have no matching pairing because their keys lack player identities.
      if (!pairing || view.pairings.finalizedRounds?.[String(pairing.round)]) {
        resolvedDraftKeys.push(key);
        discarded = true;
      } else if (draft === pairing.result) {
        resolvedDraftKeys.push(key);
      }
    }
    if (resolvedDraftKeys.length) {
      setDrafts(current => {
        const next = { ...current };
        for (const key of resolvedDraftKeys) delete next[key];
        return next;
      });
      for (const key of resolvedDraftKeys) delete overwriteApprovalsRef.current[key];
    }
    if (discarded) setDiscardedDrafts(true);
    if (!previousSnapshot || previousSnapshot === resultSnapshot) return;

    const notices: ExternalResultNotice[] = [];

    for (const [identity, current] of Object.entries(resultSnapshot)) {
      const previous = previousSnapshot[identity];
      if (!previous || previous.result === current.result) continue;

      const ownExpectedResult = ownResultWritesRef.current[current.key];
      if (ownExpectedResult === current.result) {
        delete ownResultWritesRef.current[current.key];
        continue;
      }
      if (ownExpectedResult) delete ownResultWritesRef.current[current.key];

      delete overwriteApprovalsRef.current[current.key];

      // First-time result entry from Desktop/Cloud is synchronized silently.
      // A correction/clear of an already recorded result requires an explicit warning.
      if (previous.result === CLEAR_RESULT) continue;

      notices.push({ key: current.key, previousResult: previous.result });
    }

    setExternalResultNotices(current => {
      const stillRelevant = current.filter(notice => currentResultForNotice(notice, resultSnapshot));
      const previouslyQueued = new Set(current.map(notice => notice.key));
      const newNotices = notices.filter(notice => !previouslyQueued.has(notice.key));
      return stillRelevant.length === current.length && !newNotices.length ? current : [...stillRelevant, ...newNotices];
    });
  }, [view, drafts, resultSnapshot]);

  const join = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!accessCode || name.trim().length < 2) return;
    setBusy(true);
    setMessage('');
    try {
      const response = await arbiterApi.join(accessCode, name.trim(), deviceId());
      if (response?.ok !== true || !response.sessionToken?.trim() || !response.session?.name || !response.tournament?.id) {
        throw new Error('Cloud did not confirm the guest login. Please try joining again.');
      }
      try {
        localStorage.setItem(storageKey, response.sessionToken);
      } catch {}
      setSessionToken(response.sessionToken);
      setSessionName(response.session.name);
      setMessage(`Welcome, ${response.session.name}.`);
    } catch (error: any) {
      setMessage(error?.message || 'Could not join this tournament.');
    } finally {
      setBusy(false);
    }
  };

  const applyDraftChange = (
    key: string,
    currentResult: string,
    nextResult: ArbiterSubmissionResult,
    approvedFrom?: string
  ) => {
    setDrafts(current => {
      const next = { ...current };
      if (nextResult === currentResult) delete next[key];
      else next[key] = nextResult;
      return next;
    });
    if (nextResult === currentResult || !approvedFrom || approvedFrom === CLEAR_RESULT) {
      delete overwriteApprovalsRef.current[key];
    } else {
      overwriteApprovalsRef.current[key] = { from: approvedFrom, to: nextResult };
    }
  };

  const requestResultChange = (
    key: string,
    round: number,
    board: number,
    whiteKey: string,
    blackKey: string,
    whiteName: string,
    blackName: string,
    currentResult: string,
    nextResult: ArbiterSubmissionResult
  ) => {
    setDiscardedDrafts(false);
    if (nextResult === currentResult) {
      applyDraftChange(key, currentResult, nextResult);
      return;
    }
    if (currentResult !== CLEAR_RESULT) {
      setOverwriteConfirmation({
        key,
        round,
        board,
        whiteKey,
        blackKey,
        whiteName,
        blackName,
        currentResult,
        nextResult,
        source: 'selection'
      });
      return;
    }
    applyDraftChange(key, currentResult, nextResult);
  };

  const confirmOverwrite = () => {
    const pending = overwriteConfirmation;
    if (!pending || !view) return;
    const latestBoard = matchingBoard(view, pending.round, pending.board, pending.whiteKey, pending.blackKey);
    if (!latestBoard || !isNormalGame(latestBoard) || view.pairings.finalizedRounds?.[String(pending.round)]) {
      setOverwriteConfirmation(null);
      delete overwriteApprovalsRef.current[pending.key];
      setMessage(`Board ${pending.board} changed while confirmation was open. Review the current pairing before trying again.`);
      return;
    }
    const latestResult = recordedResult(latestBoard.result);
    if (latestResult !== pending.currentResult) {
      setOverwriteConfirmation(null);
      delete overwriteApprovalsRef.current[pending.key];
      setMessage(`Board ${pending.board} result changed to ${resultLabel(latestResult)} while confirmation was open. Review the latest result before correcting it.`);
      return;
    }
    applyDraftChange(pending.key, latestResult, pending.nextResult, latestResult);
    setOverwriteConfirmation(null);
    setMessage(`Board ${pending.board}: result change confirmed. Select Send results to submit it.`);
  };

  const sendWithRevisionGuard = async (
    candidateView: ArbiterTournamentView,
    round: number,
    board: number,
    whiteKey: string,
    blackKey: string,
    result: ArbiterSubmissionResult,
    expectedCurrentResult: string
  ) => {
    if (!sessionToken) throw new Error('Arbiter session is not available.');

    const needsWrite = (freshView: ArbiterTournamentView) => {
      const boardMatch = matchingBoard(freshView, round, board, whiteKey, blackKey);
      if (!boardMatch) throw new Error(`Board ${board} changed after the page was opened. Sending results stopped safely.`);
      if (!isNormalGame(boardMatch)) throw new Error(`Board ${board} is now an administrative pairing. Sending results stopped safely.`);
      if (freshView.pairings?.finalizedRounds?.[String(round)]) throw new Error(`Round ${round} is finalized. Sending results stopped safely.`);
      const liveResult = recordedResult(boardMatch.result);
      if (liveResult === result) return false;
      if (liveResult !== expectedCurrentResult) {
        throw new Error(`Board ${board} result changed from ${resultLabel(expectedCurrentResult)} to ${resultLabel(liveResult)} while sending results. Review the latest result and confirm before overwriting it.`);
      }
      return true;
    };

    const resultKey = resultObservationKey(round, board, whiteKey, blackKey);
    const sendAtRevision = async (baseRevision: number) => {
      ownResultWritesRef.current[resultKey] = result;
      try {
        const response = await arbiterApi.submitResult(sessionToken, {
          round,
          board,
          whiteKey,
          blackKey,
          result,
          baseRevision
        });
        const confirmation = response?.submission;
        const confirmedRevision = response?.revision;
        const expectedRevision = response?.unchanged === true ? baseRevision : baseRevision + 1;
        if (response?.ok !== true || !Number.isSafeInteger(confirmedRevision) ||
          confirmedRevision !== expectedRevision || !confirmation?.id ||
          confirmation.tournamentId !== candidateView.id || confirmation.round !== round || confirmation.board !== board ||
          confirmation.whiteKey !== whiteKey || confirmation.blackKey !== blackKey || confirmation.result !== result) {
          throw new Error(`Cloud did not confirm the score for board ${board}. Check that board's status before retrying Send results.`);
        }
        return response;
      } catch (error) {
        if (ownResultWritesRef.current[resultKey] === result) delete ownResultWritesRef.current[resultKey];
        throw error;
      }
    };
    const advanceView = (source: ArbiterTournamentView, { revision }: { revision: number }) => {
      const next = JSON.parse(JSON.stringify(source)) as ArbiterTournamentView;
      next.revision = revision;
      const matched = matchingBoard(next, round, board, whiteKey, blackKey);
      if (matched) matched.result = result;
      return next;
    };

    if (!needsWrite(candidateView)) return candidateView;
    try {
      const response = await sendAtRevision(candidateView.revision);
      return advanceView(candidateView, response);
    } catch (error: any) {
      if (error?.code !== 'cloud_revision_conflict') throw error;

      const synchronized = await arbiterApi.tournament(sessionToken);
      const retryView = synchronized.tournament;
      acceptTournamentView(retryView);
      setSessionName(synchronized.session.name);
      if (!needsWrite(retryView)) return retryView;
      const response = await sendAtRevision(retryView.revision);
      return advanceView(retryView, response);
    }
  };

  const submitAll = async () => {
    if (!view || !sessionToken || busy || !navigator.onLine || busyRef.current) return;
    const roundBoards = view.pairings.liveBoards[String(activeRound)] || [];
    const requested = roundBoards.flatMap(board => {
      const key = resultObservationKey(activeRound, board.board, board.whiteKey, board.blackKey);
      const currentResult = recordedResult(board.result);
      const result = drafts[key];
      if (!isNormalGame(board) || !result || result === currentResult || !isAllowedSubmissionResult(result)) return [];
      return [{
        key,
        board: Number(board.board),
        whiteKey: board.whiteKey,
        blackKey: board.blackKey,
        currentResult,
        result
      }];
    });

    if (!requested.length) return;
    busyRef.current = true;
    setBusy(true);
    setMessage(`Sending results · checking current Cloud revision for ${requested.length} change(s)…`);
    const completedKeys: string[] = [];
    let workingView = view;
    try {
      const synchronized = await arbiterApi.tournament(sessionToken);
      workingView = synchronized.tournament;
      acceptTournamentView(workingView);
      setSessionName(synchronized.session.name);

      if (workingView.pairings?.finalizedRounds?.[String(activeRound)]) {
        throw new Error(`Round ${activeRound} is finalized. No result changes were sent.`);
      }

      const prepared = requested.map(item => {
        const freshBoard = matchingBoard(workingView, activeRound, item.board, item.whiteKey, item.blackKey);
        if (!freshBoard) throw new Error(`Board ${item.board} changed after the page was opened. Sending results stopped safely.`);
        if (!isNormalGame(freshBoard)) throw new Error(`Board ${item.board} is now an administrative pairing. Sending results stopped safely.`);
        const expectedCurrentResult = recordedResult(freshBoard.result);
        return { ...item, expectedCurrentResult };
      });

      const unconfirmedOverwrite = prepared.find(item => {
        if (item.result === item.expectedCurrentResult || item.expectedCurrentResult === CLEAR_RESULT) return false;
        const approval = overwriteApprovalsRef.current[item.key];
        return !approval || approval.from !== item.expectedCurrentResult || approval.to !== item.result;
      });

      if (unconfirmedOverwrite) {
        const white = playerLabel(workingView, unconfirmedOverwrite.whiteKey);
        const black = playerLabel(workingView, unconfirmedOverwrite.blackKey);
        setOverwriteConfirmation({
          key: unconfirmedOverwrite.key,
          round: activeRound,
          board: unconfirmedOverwrite.board,
          whiteKey: unconfirmedOverwrite.whiteKey,
          blackKey: unconfirmedOverwrite.blackKey,
          whiteName: white.name,
          blackName: black.name,
          currentResult: unconfirmedOverwrite.expectedCurrentResult,
          nextResult: unconfirmedOverwrite.result,
          source: 'sync-preflight'
        });
        setMessage(`Sending results stopped safely · Board ${unconfirmedOverwrite.board} already has ${resultLabel(unconfirmedOverwrite.expectedCurrentResult)} in current Cloud state. Confirm the overwrite before sending.`);
        return;
      }

      for (const item of prepared) {
        workingView = await sendWithRevisionGuard(
          workingView,
          activeRound,
          item.board,
          item.whiteKey,
          item.blackKey,
          item.result,
          item.expectedCurrentResult
        );
        completedKeys.push(item.key);
      }

      setMessage(`Sent · ${completedKeys.length} result change(s) synchronized with Cloud.`);
    } catch (error: any) {
      const detail = error?.message || 'Results could not be sent.';
      setMessage(completedKeys.length
        ? `Results partially sent · ${completedKeys.length} of ${requested.length} change(s) synchronized. Unsent changes remain selected. ${detail}`
        : detail);
    } finally {
      if (completedKeys.length) {
        acceptTournamentView(workingView);
        setDrafts(current => {
          const next = { ...current };
          for (const key of completedKeys) delete next[key];
          return next;
        });
        for (const key of completedKeys) delete overwriteApprovalsRef.current[key];
      }
      busyRef.current = false;
      setBusy(false);
    }
    await loadTournament(sessionToken, true).catch(() => undefined);
  };

  const externalResultNotice = externalResultNotices.find(notice => currentResultForNotice(notice, resultSnapshot));
  const externalResult = externalResultNotice && currentResultForNotice(externalResultNotice, resultSnapshot);
  const rawDraft = externalResult && !view?.pairings.finalizedRounds?.[String(externalResult.round)]
    ? drafts[externalResult.key]
    : undefined;
  const pendingDraft = rawDraft && isAllowedSubmissionResult(rawDraft) && rawDraft !== externalResult?.result
    ? rawDraft
    : undefined;
  const dismissExternalResultNotice = () => {
    if (!externalResultNotice) return;
    setExternalResultNotices(current => current.filter(notice => notice.key !== externalResultNotice.key));
  };
  const useCloudResult = () => {
    if (!externalResult || !pendingDraft) return;
    setDrafts(current => {
      const next = { ...current };
      delete next[externalResult.key];
      return next;
    });
    delete overwriteApprovalsRef.current[externalResult.key];
    setMessage(`Board ${externalResult.board}: current Cloud result ${resultLabel(externalResult.result)} accepted.`);
    dismissExternalResultNotice();
  };
  const keepPendingResult = () => {
    if (!externalResult || !pendingDraft) return;
    delete overwriteApprovalsRef.current[externalResult.key];
    setMessage(`Board ${externalResult.board}: your pending Web choice is kept. Sending results will require confirmation before changing the current Cloud result.`);
    dismissExternalResultNotice();
  };

  if (!accessCode) {
    return (
      <main className="arbiter-entry-shell">
        <section className="arbiter-entry-card">
          <ShieldCheck size={34} />
          <h1>Arbiter Companion</h1>
          <p>Pairings and players update automatically. Enter match results and send them to the main arbiter. Ask the main arbiter for the tournament invitation link or scan its QR code to join.</p>
          <small className="arbiter-security-note"><ShieldCheck size={14} /> No organizer account or tournament editing required.</small>
          <a className="arbiter-primary" href="https://chess-publisher.org/app/">Open main ChessPublisher</a>
        </section>
      </main>
    );
  }

  if (!sessionToken) {
    return (
      <main className="arbiter-entry-shell">
        <form className="arbiter-entry-card" onSubmit={join}>
          <div className="arbiter-brand-mark">CP</div>
          <span className="arbiter-eyebrow">ARBITER ACCESS</span>
          <h1>Enter your name</h1>
          <p>The organizer will see this name while results are being entered. Access is limited to pairings and results for this tournament.</p>
          <label className="arbiter-name-field">
            <span>Arbiter name</span>
            <input value={name} onChange={event => setName(event.target.value)} autoFocus autoComplete="name" maxLength={80} placeholder="e.g. Ivan Petrov" />
          </label>
          <button type="submit" className="arbiter-primary" disabled={busy || name.trim().length < 2}>
            {busy ? <Loader2 size={18} className="spin" /> : <Smartphone size={18} />} Join tournament
          </button>
          {message && <div className="arbiter-message warn">{message}</div>}
          <small className="arbiter-security-note"><ShieldCheck size={14} /> No publishing, tournament setup, Cloud administration or Chess-Results access.</small>
        </form>
      </main>
    );
  }

  if (!view) {
    return (
      <main className="arbiter-entry-shell">
        <section className="arbiter-entry-card">
          <Loader2 size={28} className="spin" />
          <h1>Loading tournament…</h1>
          {message && <p>{message}</p>}
          {!busy && message && (
            <button type="button" className="arbiter-primary" onClick={() => void loadTournament(sessionToken).catch(() => undefined)}>
              Retry connection
            </button>
          )}
        </section>
      </main>
    );
  }

  const rounds = Object.keys(view.pairings.liveBoards || {}).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  const boards = view.pairings.liveBoards[String(activeRound)] || [];
  const finalized = Boolean(view.pairings.finalizedRounds?.[String(activeRound)]);
  const pendingDraftCount = finalized ? 0 : boards.filter(board => {
    const key = resultObservationKey(activeRound, board.board, board.whiteKey, board.blackKey);
    const currentResult = recordedResult(board.result);
    const result = drafts[key];
    return isNormalGame(board) && Boolean(result) && result !== currentResult && isAllowedSubmissionResult(result);
  }).length;
  const totalNormalGames = boards.filter(isNormalGame).length;
  const enteredCount = boards.filter(board => {
    if (!isNormalGame(board)) return false;
    const key = resultObservationKey(activeRound, board.board, board.whiteKey, board.blackKey);
    const currentResult = recordedResult(board.result);
    const selected = finalized ? currentResult : drafts[key] || currentResult;
    return selected !== CLEAR_RESULT;
  }).length;
  const normalizedBoardQuery = boardQuery.trim().toLowerCase();
  const visibleBoards = !normalizedBoardQuery
    ? boards
    : boards.filter(board => {
        const white = playerLabel(view, board.whiteKey);
        const black = playerLabel(view, board.blackKey);
        return String(board.board).toLowerCase().includes(normalizedBoardQuery)
          || white.name.toLowerCase().includes(normalizedBoardQuery)
          || black.name.toLowerCase().includes(normalizedBoardQuery);
      });

  return (
    <div className="arbiter-shell">
      <header className="arbiter-topbar">
        <div>
          <span className="arbiter-eyebrow">ARBITER ACCESS</span>
          <h1>{view.name}</h1>
          <p>{sessionName} · Cloud revision {view.revision}</p>
        </div>
        <div className="arbiter-top-actions">
          <span className={`arbiter-connection ${online && refreshState === 'live' ? 'online' : 'offline'}`} role="status">{online ? <Wifi size={15} /> : <WifiOff size={15} />}{!online ? 'Offline' : refreshState === 'stale' ? 'Reconnecting' : refreshState === 'live' ? 'Live updates' : 'Connecting'}</span>
        </div>
      </header>

      <main className="arbiter-main">
        <div role="status">
          {message && <div className="arbiter-message"><CheckCircle2 size={16} aria-hidden="true" /> {message}</div>}
          {discardedDrafts && <div className="arbiter-message">Drafts for changed or unavailable pairings were cleared. Review the current boards before entering scores.</div>}
        </div>

        <section className="arbiter-round-toolbar">
          <div className="arbiter-round-heading">
            <div className="arbiter-round-title-row">
              <strong>Pairings & Results</strong>
              {totalNormalGames > 0 && (
                <span className="arbiter-round-progress">{enteredCount}/{totalNormalGames} entered</span>
              )}
            </div>
            {totalNormalGames > 0 && (
              <div className="arbiter-round-progress-track" aria-hidden="true">
                <div
                  className="arbiter-round-progress-fill"
                  style={{ width: `${Math.round((enteredCount / totalNormalGames) * 100)}%` }}
                />
              </div>
            )}
            <span>{finalized ? `Round ${activeRound} is finalized and read-only.` : 'Players and rounds update automatically. Choose scores, then send results. Existing scores require confirmation before overwrite.'}</span>
          </div>
          <div className="arbiter-round-actions">
            <button type="button" className="arbiter-send-all" data-unified-arbiter-sync="true" aria-busy={busy} disabled={busy || !online || pendingDraftCount === 0} onClick={() => void submitAll()} title="Send selected result changes to the main arbiter with revision protection.">
              {busy ? <Loader2 size={17} className="spin" /> : null} Send results{pendingDraftCount ? ` (${pendingDraftCount})` : ''}
            </button>
            <div className="arbiter-round-controls">
              <label><span>Round</span><select aria-label="Round" value={activeRound} onChange={event => {
                const selected = Number(event.target.value);
                setActiveRound(selected);
                setFollowNewestRound(selected === newestRound);
              }}>{rounds.map(round => <option key={round} value={round}>Round {round}</option>)}</select></label>
              <div className="arbiter-board-search">
                <input
                  type="search"
                  enterKeyHint="search"
                  value={boardQuery}
                  onChange={event => setBoardQuery(event.target.value)}
                  onKeyDown={event => {
                    if (event.key === 'Enter') event.currentTarget.blur();
                  }}
                  placeholder="Board # or player…"
                  aria-label="Filter boards by number or player name"
                />
                {boardQuery && (
                  <button type="button" className="arbiter-board-search-clear" onClick={() => setBoardQuery('')} aria-label="Clear search">×</button>
                )}
              </div>
            </div>
          </div>
        </section>

        <section className="arbiter-board-list">
          {boards.length === 0 && <div className="arbiter-empty">No pairings are available for this round yet.</div>}
          {boards.length > 0 && visibleBoards.length === 0 && (
            <div className="arbiter-empty">No boards match &ldquo;{boardQuery.trim()}&rdquo;.</div>
          )}
          {visibleBoards.map(board => {
            const white = playerLabel(view, board.whiteKey);
            const black = playerLabel(view, board.blackKey);
            const key = resultObservationKey(activeRound, board.board, board.whiteKey, board.blackKey);
            const currentResult = recordedResult(board.result);
            const canEdit = isNormalGame(board) && !finalized;
            const draft = canEdit ? drafts[key] : undefined;
            const selected = draft ?? currentResult;
            const clearSelected = selected === CLEAR_RESULT && currentResult !== CLEAR_RESULT;
            const isDraft = draft !== undefined && draft !== currentResult;
            const extrasOpen = expandedExtras[key] ?? (specialResults.some(result => result === selected) || clearSelected);
            const extrasId = `arbiter-result-extras-${activeRound}-${board.board}`;
            const chooseResult = (result: ArbiterSubmissionResult) => requestResultChange(
              key,
              activeRound,
              Number(board.board),
              board.whiteKey,
              board.blackKey,
              white.name,
              black.name,
              currentResult,
              result
            );
            return (
              <article
                className="arbiter-board-card"
                data-result-missing={currentResult === CLEAR_RESULT ? 'true' : 'false'}
                data-has-draft={isDraft ? 'true' : 'false'}
                data-result-entered={selected !== CLEAR_RESULT ? 'true' : 'false'}
                key={key}
              >
                <div className="arbiter-board-number">Board {board.board}</div>
                <div className="arbiter-player white">
                  <div className="arbiter-player-name-row"><span className="arbiter-color-badge white" aria-label="White">W</span><strong>{white.name}</strong></div>
                  <span>{white.meta}</span>
                </div>
                <div className="arbiter-result-value">
                  <span>{selected === CLEAR_RESULT ? '—' : selected}</span>
                  <span className="arbiter-touch-result-status">{isDraft ? 'Not sent' : selected === CLEAR_RESULT ? 'Missing' : 'Recorded'}</span>
                </div>
                <div className="arbiter-player black">
                  <div className="arbiter-player-name-row"><span className="arbiter-color-badge black" aria-label="Black">B</span><strong>{black.name}</strong></div>
                  <span>{black.meta}</span>
                </div>
                {canEdit ? (
                  <div className="arbiter-result-actions">
                    <div className="arbiter-result-groups">
                      <div className="arbiter-result-buttons">
                        {standardResults.map(result => (
                          <button
                            key={result}
                            type="button"
                            className={selected === result ? 'selected' : ''}
                            aria-pressed={selected === result}
                            aria-description={standardResultLabels[result]}
                            disabled={busy}
                            onClick={() => chooseResult(result)}
                          >
                            {result}
                            <span className="arbiter-touch-result-label" aria-hidden="true">{standardResultLabels[result]}</span>
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        className={`arbiter-extras-toggle${extrasOpen ? ' is-open' : ''}`}
                        aria-expanded={extrasOpen}
                        aria-controls={extrasId}
                        onClick={() => setExpandedExtras(prev => ({ ...prev, [key]: !extrasOpen }))}
                      >
                        {extrasOpen ? 'Hide forfeit / clear ▲' : 'Forfeit / Clear ▾'}
                      </button>
                      <div id={extrasId} className={`arbiter-result-extras${extrasOpen ? ' is-open' : ''}`}>
                        <div className="arbiter-special-results">
                          <span>Special results</span>
                          <div className="arbiter-result-buttons arbiter-special-result-buttons">
                            {specialResults.map(result => <button key={result} type="button" className={selected === result ? 'selected' : ''} aria-pressed={selected === result} disabled={busy} onClick={() => chooseResult(result)}>{result}</button>)}
                          </div>
                        </div>
                        <button
                          type="button"
                          className={`arbiter-clear-result${clearSelected ? ' selected' : ''}`}
                          disabled={busy || selected === CLEAR_RESULT}
                          onClick={() => chooseResult(CLEAR_RESULT)}
                        >
                          Clear result
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="arbiter-readonly">{finalized ? 'Finalized' : 'Administrative pairing · result controlled by tournament rules'}</div>
                )}
              </article>
            );
          })}
        </section>
      </main>

      {overwriteConfirmation && (
        <div
          className="arbiter-confirmation-backdrop"
          role="presentation"
          onMouseDown={event => {
            if (event.currentTarget === event.target) setOverwriteConfirmation(null);
          }}
          onKeyDown={event => {
            if (event.key === 'Escape') setOverwriteConfirmation(null);
          }}
        >
          <section className="arbiter-confirmation-dialog" role="dialog" aria-modal="true" aria-labelledby="arbiter-confirmation-title">
            <span className="arbiter-confirmation-eyebrow"><ShieldCheck size={15} /> RESULT CHANGE PROTECTION</span>
            <h2 id="arbiter-confirmation-title">Confirm result change</h2>
            <p className="arbiter-confirmation-pairing">Board {overwriteConfirmation.board} · W {overwriteConfirmation.whiteName} vs B {overwriteConfirmation.blackName}</p>
            <div className="arbiter-confirmation-change" aria-label="Result change">
              <div><span>Current</span><strong>{resultLabel(overwriteConfirmation.currentResult)}</strong></div>
              <b aria-hidden="true">→</b>
              <div><span>New</span><strong>{resultLabel(overwriteConfirmation.nextResult)}</strong></div>
            </div>
            <p className="arbiter-confirmation-warning">
              A result is already recorded for this game. Confirm only if this correction is intentional.
              {overwriteConfirmation.source === 'sync-preflight' ? ' The Cloud result changed since this page selection was made.' : ''}
            </p>
            <div className="arbiter-confirmation-actions">
              <button type="button" className="cancel" autoFocus onClick={() => setOverwriteConfirmation(null)}>Cancel</button>
              <button type="button" className="confirm" onClick={confirmOverwrite}>Change result</button>
            </div>
          </section>
        </div>
      )}

      {externalResultNotice && externalResult && !overwriteConfirmation && (
        <div className="arbiter-external-result-backdrop" role="presentation">
          <section className="arbiter-external-result-dialog" role="dialog" aria-modal="true" aria-labelledby="arbiter-external-result-title">
            <span className="arbiter-external-result-eyebrow"><ShieldCheck size={15} /> DESKTOP / CLOUD UPDATE</span>
            <h2 id="arbiter-external-result-title">Result updated in Cloud</h2>
            <p className="arbiter-confirmation-pairing">Round {externalResult.round} · Board {externalResult.board} · W {playerLabel(view, externalResult.whiteKey).name} vs B {playerLabel(view, externalResult.blackKey).name}</p>
            <div className="arbiter-confirmation-change" aria-label="External result change">
              <div><span>Previous</span><strong>{resultLabel(externalResultNotice.previousResult)}</strong></div>
              <b aria-hidden="true">→</b>
              <div><span>Cloud now</span><strong>{resultLabel(externalResult.result)}</strong></div>
            </div>
            <p className="arbiter-external-result-warning">
              This result changed outside this Arbiter page. The current Cloud result is already active. This notification does not write or overwrite tournament data.
            </p>
            {pendingDraft ? (
              <>
                <p className="arbiter-external-result-pending">Your unsent Web choice is <strong>{resultLabel(pendingDraft)}</strong>. Choose whether to discard it or keep it pending for a later protected submission.</p>
                <div className="arbiter-external-result-actions two">
                  <button type="button" className="use-cloud" autoFocus onClick={useCloudResult}>Use Cloud result</button>
                  <button type="button" className="keep-pending" onClick={keepPendingResult}>Keep my pending change</button>
                </div>
              </>
            ) : (
              <div className="arbiter-external-result-actions">
                <button type="button" className="acknowledge" autoFocus onClick={dismissExternalResultNotice}>Acknowledge</button>
              </div>
            )}
          </section>
        </div>
      )}

      <footer className="arbiter-footer"><ShieldCheck size={14} /> Pairings + Results only · Publishing is disabled for Arbiter Access</footer>
    </div>
  );
};
