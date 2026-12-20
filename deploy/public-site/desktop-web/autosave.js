(() => {
  if (!window.cpDesktopWebAllowed) return;

  const pending = new Map();
  const blocked = new Map();
  const receiveInterval = 1000;
  const exclusiveWaitLimit = 10000;
  const editableField = 'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([readonly]), textarea:not([readonly]), [contenteditable="true"]';
  const textField = 'input:not([type]), input[type="text"], input[type="email"], input[type="tel"], input[type="url"], textarea';
  const registrationDraftFields = new Set([
    'fideSearch', 'manualName', 'manualFirstName', 'manualRating', 'manualFide', 'manualBirth', 'startingRankSearch'
  ]);
  let timer;
  let running;
  let retryDelay = 2500;
  let retryNotBefore = 0;
  // A server deadline applies to both directions and survives reconnects.
  // Local exponential backoff can still be bypassed by an explicit flush.
  let serverRetryUntil = 0;
  function rememberRetryAfter(error) {
    const seconds = Number(error?.retryAfter);
    const deadline = Date.now() + Math.ceil(seconds * 1000);
    if (seconds > 0 && Number.isSafeInteger(deadline)) serverRetryUntil = Math.max(serverRetryUntil, deadline);
  }
  function serverDeadline() {
    return Math.max(serverRetryUntil, window.__cpLastHubRetryAfter?.untilMs || 0);
  }
  let authBlocked = false;
  let exclusivePending = 0;
  let inboundRunning = false;
  let nextReceiveAttempt = 0;
  let receiveRetryDelay = receiveInterval;
  let refreshOnLoadPending = false;
  let receiveUnconfirmed = false;
  let editedField;
  let showedConflict = false;
  let statusState = 'ok';
  const automaticEnabled = () => window.cpWebAutoSaveSyncEnabled?.() !== false;
  window.cpWebHasFocusedTournamentEdit = () => {
    const field = document.activeElement;
    // These controls stay in place when a confirmed roster is rendered.
    if (!field?.matches(editableField) || registrationDraftFields.has(field.id)) return false;
    // Text fields can receive changes while focused until the user edits them.
    return editedField === field || !field.matches(textField);
  };

  // Autosave batches contain multiple tournaments. Bind the visible action
  // to the exact conflict that produced it, even while the writer is busy.
  let displayedConflict;
  function conflictMatches(name, conflict) {
    const cloud = data?.tournaments?.[name]?.cloud;
    return cloud && cloud.internalId === conflict.internalId &&
      cloud.cloudTournamentId === conflict.cloudTournamentId;
  }
  window.cpWebReviewDisplayedConflict = async () => {
    const target = displayedConflict;
    if (!target) return;
    const { name, conflict } = target;
    const canApply = () => !authBlocked && data.currentTournament === name &&
      blocked.get(name) === conflict && conflictMatches(name, conflict);
    await window.cpWebRunCloudExclusive(async () => {
      if (!canApply()) {
        if (blocked.get(name) === conflict && conflictMatches(name, conflict)) {
          throw new Error('Open “' + name + '” to review its Cloud changes.');
        }
        throw new Error('This Cloud warning has changed. Check the latest status.');
      }
      const result = await window.cpCloudSyncCurrent({ quietConflict: true, canApply });
      if (result?.conflict && canApply()) window.cpCloudResolveConflict();
    });
  };

  function setCloudStatus(value, state = statusState) {
    displayedConflict = null;
    for (const [name, conflict] of blocked) {
      if (!conflictMatches(name, conflict)) blocked.delete(name);
    }
    if (blocked.size && state !== 'expired') {
      const active = data.currentTournament;
      const name = blocked.has(active) ? active : blocked.keys().next().value;
      displayedConflict = { name, conflict: blocked.get(name) };
      value = name === active ? 'Cloud changes need review · Click to resolve'
        : 'Open “' + name + '” to review Cloud changes';
      state = 'conflict';
      showedConflict = true;
    }
    // A confirmed local save is not proof that this browser received the head.
    if (receiveUnconfirmed && state === 'ok') {
      value = 'Cloud refresh pending · Retrying automatically';
      state = 'pending';
    }
    statusState = state;
    const status = document.getElementById('cpWebCloudSaveStatus');
    if (status) {
      status.textContent = value;
      status.hidden = showedConflict && state === 'ok';
      if (status.dataset) status.dataset.cpCloudState = state;
      if (status.classList) {
        status.classList.remove('cp-cloud-status-ok', 'cp-cloud-status-syncing', 'cp-cloud-status-warn', 'cp-cloud-status-expired');
        if (state === 'syncing') status.classList.add('cp-cloud-status-syncing');
        else if (state === 'conflict' || state === 'offline' || state === 'pending') status.classList.add('cp-cloud-status-warn');
        else if (state === 'expired') status.classList.add('cp-cloud-status-expired');
        else status.classList.add('cp-cloud-status-ok');
      }
    }
  }

  function schedule(delay = 500) {
    if (!pending.size || authBlocked || !automaticEnabled()) return;
    clearTimeout(timer);
    // New edits must not cancel an active provider failure backoff.
    const wait = Math.max(delay, Math.max(retryNotBefore, serverDeadline()) - Date.now(), 0);
    // Browser timers overflow after 2^31-1 ms. Recheck the deadline on wake.
    timer = setTimeout(flush, Math.min(wait, 2147483647));
  }

  function enqueue(snapshot) {
    if (authBlocked) return;
    for (const [name, tournament] of Object.entries(snapshot?.data?.tournaments || {})) {
      pending.set(name, { tournament });
    }
    if (pending.size) schedule();
  }

  window.cpWebOnAuthCleared?.(() => {
    authBlocked = true;
    pending.clear();
    blocked.clear();
    clearTimeout(timer);
    setCloudStatus('Session expired · Sign in again', 'expired');
  });

  async function saveBatch() {
    if (authBlocked) {
      pending.clear();
      return false;
    }
    if (!automaticEnabled()) return false;
    if (!navigator.onLine || window.__cpOnlineCloudBusy || exclusivePending > 0) {
      if (!navigator.onLine) setCloudStatus('Offline · Cloud save pending', 'offline');
      schedule(retryDelay);
      return true;
    }

    const core = window.ChessPublisherCloudSyncInternals;
    if (!core || typeof core.tournamentContentHash !== 'function' || typeof window.cpWebBackupTournament !== 'function') {
      schedule(retryDelay);
      return true;
    }

    window.__cpOnlineCloudBusy = true;
    let retry = false;
    try {
      for (const [name, job] of [...pending]) {
        if (authBlocked || !automaticEnabled()) break;
        if (pending.get(name) !== job) continue;
        const local = data?.tournaments?.[name];
        if (!local || local.cloud?.internalId !== job.tournament.cloud?.internalId) {
          pending.delete(name);
          if (!local || blocked.get(name)?.internalId !== local.cloud?.internalId) blocked.delete(name);
          continue;
        }

        const hash = await core.tournamentContentHash(name, job.tournament);
        if (!automaticEnabled()) break;
        if (pending.get(name) !== job) continue;
        if (local.cloud?.cloudTournamentId && core.storedBaseFingerprint(local.cloud) === hash &&
          !core.hasUnconfirmedWebAutosave?.(local.cloud)) {
          pending.delete(name);
          blocked.delete(name);
          continue;
        }
        const conflict = blocked.get(name);
        if (conflict && conflictMatches(name, conflict) && conflict.hash === hash) {
          pending.delete(name);
          continue;
        }

        setCloudStatus('Saving to private Cloud…', 'syncing');
        const result = await window.cpWebBackupTournament(name, job.tournament);
        const status = Number(result?.error?.status || 0);
        if (result?.noToken || status === 401 || status === 403) {
          authBlocked = true;
          pending.clear();
          blocked.clear();
          setCloudStatus('Session expired · Sign in again', 'expired');
          break;
        }
        if (result?.ok && !result.updateAvailable && !result.skipped) {
          blocked.delete(name);
          const latest = pending.get(name);
          if (latest === job) {
            pending.delete(name);
          } else if (latest && latest.tournament?.cloud?.internalId === job.tournament.cloud?.internalId) {
            const latestHash = await core.tournamentContentHash(name, latest.tournament);
            if (pending.get(name) === latest && latestHash === hash) pending.delete(name);
          }
        } else if (result?.updateAvailable || result?.error?.code === 'cloud_true_conflict') {
          if (pending.get(name) === job) pending.delete(name);
          blocked.set(name, { hash, internalId: local.cloud?.internalId, cloudTournamentId: local.cloud?.cloudTournamentId });
        } else {
          retry = true;
          rememberRetryAfter(result?.error);
          // A storage/transport outage is shared by the batch. Do not serially
          // wait for the same failing provider for every queued tournament.
          const code = String(result?.error?.code || '');
          if (Date.now() < serverDeadline() || status === 429 || status >= 500 || code === 'timeout' || code === 'network_error' ||
              code === 'storage_circuit_open' || code === 'b2_cap_exceeded' || code === 'b2_rate_limited' ||
              code === 'snapshot_storage_unavailable' || code === 'b2_unknown_write_outcome') {
            // Preserve a newer queued edit, if one arrived while this job ran.
            // Otherwise rotate this job to avoid starving other tournaments.
            if (pending.get(name) === job) { pending.delete(name); pending.set(name, job); }
            break;
          }
        }
      }
    } catch (error) {
      rememberRetryAfter(error);
      console.warn('Cloud autosave:', error);
      retry = true;
    } finally {
      window.__cpOnlineCloudBusy = false;
    }

    if (authBlocked) return false;
    if (!automaticEnabled()) {
      setCloudStatus('Cloud autosave paused', 'paused');
      return false;
    }
    if (retry) {
      setCloudStatus('Saved locally · Cloud save pending', 'pending');
      retryNotBefore = Date.now() + retryDelay;
      schedule(retryDelay);
      retryDelay = Math.min(60000, retryDelay * 2);
      return true;
    }
    retryDelay = 2500;
    retryNotBefore = 0;
    if (pending.size) setCloudStatus('Cloud save pending', 'pending');
    else setCloudStatus('Saved to private Cloud', 'ok');
    if (pending.size) schedule(250);
    return false;
  }

  function flush({ force = false } = {}) {
    if (running || authBlocked || exclusivePending > 0 || !pending.size || !automaticEnabled()) return running;
    if (Date.now() < serverDeadline() || (!force && Date.now() < retryNotBefore)) { schedule(); return; }
    clearTimeout(timer);
    running = saveBatch().finally(() => { running = undefined; });
    return running;
  }

  async function reconcileBlockedAndStatus() {
    if (authBlocked) return;
    const core = window.ChessPublisherCloudSyncInternals;
    if (core && blocked.size) {
      for (const [name, conflict] of blocked) {
        const local = data?.tournaments?.[name];
        if (!local || local.cloud?.internalId !== conflict.internalId) {
          blocked.delete(name);
          if (!local) pending.delete(name);
          continue;
        }
        try {
          const hash = await core.tournamentContentHash(name, local);
          if (blocked.get(name) === conflict && data?.tournaments?.[name] === local &&
            local.cloud?.cloudTournamentId && core.storedBaseFingerprint(local.cloud) === hash) {
            blocked.delete(name);
            const queued = pending.get(name);
            if (queued && queued.tournament?.cloud?.internalId === local.cloud?.internalId) {
              const queuedHash = await core.tournamentContentHash(name, queued.tournament);
              if (pending.get(name) === queued && queuedHash === hash) pending.delete(name);
            }
          }
        } catch (error) {
          console.warn('Cloud autosave status check:', error);
        }
      }
    }
    if (authBlocked || running) return;
    if (!automaticEnabled()) {
      setCloudStatus('Cloud autosave paused', 'paused');
      return;
    }
    if (pending.size) setCloudStatus('Cloud save pending', 'pending');
    else setCloudStatus('Saved to private Cloud', 'ok');
  }

  // Check again under the exclusive lock immediately before a private deletion.
  window.cpWebCloudDeleteBlock = (id, localKey) => {
    const matches = meta => meta?.cloudTournamentId === id || (localKey && meta?.internalId === localKey);
    if (matches(data?.tournaments?.[data.currentTournament]?.cloud)) return 'Open a different tournament before deleting the active one.';
    for (const job of pending.values()) {
      if (matches(job.tournament.cloud)) return 'Wait for pending saves to finish, then refresh the list.';
    }
    for (const conflict of blocked.values()) {
      if (matches(conflict)) return 'Resolve the Cloud conflict before deleting this tournament.';
    }
    return '';
  };
  window.cpWebQueueAutosave = enqueue;
  window.cpWebWaitAutosaveIdle = async () => {
    while (running) await running;
  };
  async function waitForExclusiveAutosaveIdle() {
    if (!running) return;
    let deadline;
    try {
      await Promise.race([
        window.cpWebWaitAutosaveIdle(),
        new Promise((_, reject) => {
          deadline = setTimeout(() => reject(new Error('Cloud save is still pending. Your locally saved changes are retained. Try this Cloud operation again after it completes.')), exclusiveWaitLimit);
        })
      ]);
    } finally { clearTimeout(deadline); }
  }
  window.cpWebRunCloudExclusive = async fn => {
    exclusivePending += 1;
    let acquired = false;
    try {
      clearTimeout(timer);
      await waitForExclusiveAutosaveIdle();
      if (window.__cpOnlineCloudBusy) {
        throw new Error('Another Cloud sync operation is already running.');
      }
      window.__cpOnlineCloudBusy = true;
      acquired = true;
      return await fn();
    } finally {
      exclusivePending = Math.max(0, exclusivePending - 1);
      if (acquired) {
        window.__cpOnlineCloudBusy = false;
        await reconcileBlockedAndStatus();
      }
      // A refused/timed-out foreground command must never strand a pending
      // autosave. The original request keeps its lock until it really settles.
      if (pending.size && !authBlocked) schedule(250);
    }
  };
  window.cpWebSyncPublicationCheckpoint = async tournament => {
    const name = data?.currentTournament;
    const core = window.ChessPublisherCloudSyncInternals;
    if (!name || getCurrentTournament() !== tournament || !core || !window.cpWebBackupTournament) {
      throw new Error('The active tournament or Cloud workspace is unavailable.');
    }

    // Capture the exact model used to build the publication, without reading
    // form fields again after the XML has already been generated.
    const snapshot = core.cloudScopedSnapshot(name, tournament).data.tournaments[name];
    if (!await writePersistentState(false, true)) {
      throw new Error('The tournament could not be saved in this browser.');
    }
    const queued = pending.get(name);
    const hash = await core.tournamentContentHash(name, snapshot);
    const result = await window.cpWebBackupTournament(name, snapshot);
    if (result?.updateAvailable || result?.error?.code === 'cloud_true_conflict') {
      throw new Error('Cloud has changes to review. Run SYNC before publishing again.');
    }
    if (result?.ok !== true || result.skipped || !Number.isSafeInteger(result.revision) ||
      result.revision < 1 || result.contentHash !== hash) {
      throw new Error(result?.error?.message || 'Private Cloud could not confirm this tournament version.');
    }
    if (data?.currentTournament !== name || getCurrentTournament() !== tournament ||
      await core.tournamentContentHash(name, tournament) !== hash || getCurrentTournament() !== tournament) {
      throw new Error('The tournament changed during Cloud confirmation. Review the latest version and try again.');
    }
    if (pending.get(name) === queued) pending.delete(name);
    blocked.delete(name);
    return result.revision;
  };
  window.cpWebResolveCloudConflict = resolve => window.cpWebRunCloudExclusive(async () => {
    const name = data?.currentTournament;
    const conflict = blocked.get(name);
    const queued = pending.get(name);
    const result = await resolve();
    if (result?.ok && conflict) {
      blocked.delete(name);
      if (pending.get(name) === queued) pending.delete(name);
    }
    return result;
  });
  window.cpWebPullOpenTournament = pull => window.cpWebRunCloudExclusive(async () => {
    const name = data?.currentTournament;
    const result = await pull();
    if (result?.pulled || result?.unchanged) blocked.delete(name);
    return result;
  });
  window.cpWebFinishTournamentPull = (name, internalId, revision) => {
    const queued = pending.get(name);
    if (queued?.tournament?.cloud?.internalId === internalId &&
      Number(queued.tournament.cloud.baseRevision) < revision) pending.delete(name);
    if (blocked.get(name)?.internalId === internalId) blocked.delete(name);
  };
  window.cpWebFlushAutosave = async ({ respectBackoff = false } = {}) => {
    for (let pass = 0; pass < 5; pass++) {
      while (running) await running;
      if (authBlocked || !pending.size || !automaticEnabled() || !navigator.onLine || window.__cpOnlineCloudBusy || Date.now() < serverDeadline() || (respectBackoff && Date.now() < retryNotBefore)) break;
      const hadRetry = await flush({ force: !respectBackoff });
      if (hadRetry || !pending.size) break;
    }
  };
  window.cpWebFlushPairingNow = async () => {
    if (authBlocked || !automaticEnabled() || !navigator.onLine) return false;
    if (typeof window.cpRunAutosaveCheckpoint === 'function') {
      await window.cpRunAutosaveCheckpoint().catch(() => {});
    } else if (typeof window.cpFlushPersistence === 'function') {
      await window.cpFlushPersistence().catch(() => {});
    }
    await window.cpWebFlushAutosave({ respectBackoff: true });
    return true;
  };

  // Read only while idle/visible, and reconcile newer revisions through the
  // same exclusive, revision-guarded Cloud pipeline used by the chief arbiter.
  async function receiveRemoteChanges({ onLoad = refreshOnLoadPending } = {}) {
    const allowed = () => !authBlocked && navigator.onLine;
    if (inboundRunning || !allowed() || Date.now() < Math.max(nextReceiveAttempt, retryNotBefore, serverDeadline())
      || !data?.tournaments?.[data.currentTournament]?.cloud?.cloudTournamentId
      || document.visibilityState === 'hidden' || running || exclusivePending > 0
      || window.__cpOnlineCloudBusy || !window.cpWebProbeRemoteRevision || !window.cpWebReceiveRemoteRevision) return;
    if (window.cpWebHasFocusedTournamentEdit()) return;
    inboundRunning = true;
    const recovering = receiveRetryDelay !== receiveInterval;
    let unconfirmedTicket = null;
    if (onLoad) refreshOnLoadPending = false;
    const check = async () => {
      const ticket = await window.cpWebProbeRemoteRevision();
      if (!ticket) return;
      receiveUnconfirmed = true;
      unconfirmedTicket = ticket;
      // A local correction can resolve a collision even when the remote
      // revision stays unchanged. Suppress only the exact conflicting content.
      const live = data?.tournaments?.[ticket.name];
      const core = window.ChessPublisherCloudSyncInternals;
      if (!live || !core) return;
      const hash = await core.tournamentContentHash(ticket.name, live);
      const conflict = blocked.get(ticket.name);
      const alreadyReported = conflict && conflictMatches(ticket.name, conflict) &&
        conflict.hash === hash && conflict.inboundRevision === ticket.revision;
      if (alreadyReported) return;
      if (!allowed() || document.visibilityState === 'hidden') {
        if (onLoad) refreshOnLoadPending = true;
        return;
      }
      const apply = async () => {
        const received = await window.cpWebReceiveRemoteRevision(ticket, { pullOnly: !automaticEnabled() });
        if (received?.ok !== true && !received?.conflict) {
          const detail = received?.error;
          throw Object.assign(new Error(detail?.message || received?.status?.message || 'Cloud did not confirm reception of the newer tournament revision.'), {
            status: Number(detail?.status || 0), retryAfter: detail?.retryAfter, code: detail?.code || 'cloud_receive_unconfirmed'
          });
        }
        if (onLoad && received?.skipped && !received.localChanges &&
          data?.currentTournament === ticket.name && Number(data.tournaments[ticket.name]?.cloud?.baseRevision) < ticket.revision) {
          refreshOnLoadPending = true;
        }
        if (received?.conflict && !authBlocked) {
          blocked.set(ticket.name, { hash, internalId: live.cloud?.internalId, cloudTournamentId: live.cloud?.cloudTournamentId, inboundRevision: received.revision || ticket.revision });
        }
        // Replace a pre-merge queued snapshot with the durable merged copy.
        // A newer checkpoint taken after this merge must remain queued.
        if (received?.resultOnly) {
          const job = pending.get(ticket.name);
          const saved = received.savedTournament;
          const live = data?.tournaments?.[ticket.name];
          if (live?.cloud?.internalId === saved?.cloud?.internalId && Number(live.cloud.baseRevision) === received.revision) {
            blocked.delete(ticket.name);
            if (!job || Number(job.tournament?.cloud?.baseRevision) < received.revision) {
              if (received.localChanges) pending.set(ticket.name, { tournament: saved });
              else pending.delete(ticket.name);
            }
          }
        }
      };
      if (onLoad) await apply();
      else if (!running && exclusivePending === 0 && !window.__cpOnlineCloudBusy) await window.cpWebRunCloudExclusive(apply);
    };
    try {
      if (onLoad) await window.cpWebRunCloudExclusive(check);
      else await check();
      const wasUnconfirmed = receiveUnconfirmed;
      // Do not infer success from a skipped reconcile or a revision conflict.
      if (!unconfirmedTicket) receiveUnconfirmed = false;
      else {
        const live = data?.tournaments?.[unconfirmedTicket.name];
        receiveUnconfirmed = live?.cloud?.cloudTournamentId === unconfirmedTicket.id &&
          Number(live.cloud.baseRevision || 0) < unconfirmedTicket.revision;
      }
      nextReceiveAttempt = 0;
      receiveRetryDelay = receiveInterval;
      if (receiveUnconfirmed || recovering || wasUnconfirmed) await reconcileBlockedAndStatus();
    } catch (error) {
      if (authBlocked) return;
      receiveUnconfirmed = true;
      if (Number(error?.status) === 401 || Number(error?.status) === 403) {
        authBlocked = true;
        setCloudStatus('Session expired · Sign in again', 'expired');
      } else {
        if (onLoad) refreshOnLoadPending = true;
        rememberRetryAfter(error);
        nextReceiveAttempt = Date.now() + receiveRetryDelay;
        receiveRetryDelay = Math.min(30000, receiveRetryDelay * 2);
        console.warn('Automatic Cloud receive:', error);
        if (!running && statusState !== 'conflict') {
          setCloudStatus('Cloud refresh pending · Retrying automatically', 'pending');
        }
      }
    } finally { inboundRunning = false; }
  }
  function refreshOpenTournament() {
    refreshOnLoadPending = !!data?.tournaments?.[data.currentTournament]?.cloud?.cloudTournamentId;
    return receiveRemoteChanges();
  }
  window.cpWebRefreshOpenTournament = refreshOpenTournament;
  window.addEventListener('online', () => {
    retryDelay = 2500;
    // Network recovery is allowed to retry, but ordinary UI actions cannot
    // repeatedly bypass the failed-storage cooldown.
    retryNotBefore = 0;
    nextReceiveAttempt = 0;
    schedule(0);
    void receiveRemoteChanges();
  });
  window.addEventListener('focus', () => void receiveRemoteChanges());
  window.addEventListener('pageshow', event => {
    schedule(0);
    if (event.persisted) void refreshOpenTournament();
    else void receiveRemoteChanges();
  });
  const inboundTimer = window.setInterval(() => void receiveRemoteChanges(), receiveInterval);
  window.cpWebOnAuthCleared?.(() => window.clearInterval(inboundTimer));
  window.addEventListener('pagehide', () => {
    if (pending.size && !authBlocked && automaticEnabled() && navigator.onLine) flush();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      nextReceiveAttempt = 0;
      schedule(0);
      void receiveRemoteChanges();
    }
    else if (document.visibilityState === 'hidden' && pending.size && !authBlocked && automaticEnabled() && navigator.onLine) flush();
  });
  function markEditedField(event) {
    if (event.target === document.activeElement && event.target.matches(textField)) editedField = event.target;
  }
  document.addEventListener('input', markEditedField, true);
  document.addEventListener('compositionstart', markEditedField, true);
  document.addEventListener('focusout', event => {
    if (editedField === event.target) editedField = undefined;
    if (event.target?.matches?.(editableField)) setTimeout(() => void receiveRemoteChanges(), 0);
  });
  document.addEventListener('DOMContentLoaded', () => {
    const toggle = document.getElementById('autosaveToggle');
    const scope = window.cpWebAutoSaveSyncScope;
    function applyPreference(enabled) {
      if (toggle && !toggle.disabled) toggle.checked = enabled;
      if (!enabled) {
        clearTimeout(timer);
        if (!authBlocked) setCloudStatus('Cloud autosave paused', 'paused');
      } else if (!authBlocked) {
        setCloudStatus('Cloud autosave on', 'ok');
        schedule(0);
        void receiveRemoteChanges();
      }
      if (typeof toggleAutosave !== 'function' || toggle?.disabled || autosaveEnabled === enabled) return;
      const dirty = stateDirty;
      toggleAutosave(enabled);
      if (enabled && !dirty && getCurrentTournament()) {
        void cpRunAutosaveCheckpoint().catch(error => console.warn('AutoSave restart:', error));
      }
    }
    toggle?.addEventListener('change', () => {
      toggle.checked = window.cpAutoSaveSync.setEnabled(scope, toggle.checked);
    });
    const unsubscribe = window.cpAutoSaveSync?.subscribe(scope, applyPreference);
    if (unsubscribe) window.cpWebOnAuthCleared?.(unsubscribe);
    applyPreference(automaticEnabled());
  }, { once: true });
})();
