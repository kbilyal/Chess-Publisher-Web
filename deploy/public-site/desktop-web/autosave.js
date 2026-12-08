(() => {
  if (!window.cpDesktopWebAllowed) return;

  const core = window.cpWorkspaceMutations;
  const path = '/api/v1/cloud/tournaments';
  const storage = window.cpWebStorage;
  const journalPrefix = 'workspace-mutation:';
  const draftPrefix = 'workspace-draft:';
  const clone = value => JSON.parse(JSON.stringify(value));
  let active;
  let ready = false;
  let closed = false;
  let busy = Promise.resolve();
  let timer;
  let retries = 0;
  let applying = false;
  let storageError;
  let bootPendingId;
  let acknowledged = false;
  let composingInput;
  const drafts = new Map();
  const registrationDrafts = new Set([
    'fideSearch', 'manualName', 'manualRating', 'manualTitle', 'manualFed', 'manualFide', 'manualBirth',
    'manualGender', 'startingRankSearch'
  ]);

  async function request(route, body, method = body === undefined ? 'GET' : 'POST') {
    const response = await fetch(window.cpWebApiBase + route, {
      method, credentials: 'include', cache: 'no-store',
      headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.ok === false || !result) {
      throw Object.assign(new Error(result?.message || 'The private workspace is unavailable.'), {
        status: response.status, code: result?.error
      });
    }
    if (closed) throw new Error('The workspace session ended.');
    return result;
  }

  const snapshotRoute = id => path + '/' + encodeURIComponent(id) + '/snapshot';

  function read(key) {
    const raw = storage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  }

  let cacheDatabase;
  function confirmationCache() {
    cacheDatabase ||= new Promise((resolve, reject) => {
      const open = window.cpWebDatabase.open('cloud-workspace-cache', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('confirmed');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    }).catch(error => {
      cacheDatabase = undefined;
      throw error;
    });
    return cacheDatabase;
  }

  async function cacheRevision(response) {
    const db = await confirmationCache();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('confirmed', 'readwrite');
      const store = tx.objectStore('confirmed');
      const readHead = store.get(response.tournament.id);
      readHead.onsuccess = () => {
        if ((readHead.result?.tournament.revision || 0) <= response.tournament.revision) {
          store.put(response, response.tournament.id);
        }
      };
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
  }

  async function cachedRevision(id) {
    try {
      const db = await confirmationCache();
      const response = await new Promise((resolve, reject) => {
        const get = db.transaction('confirmed').objectStore('confirmed').get(id);
        get.onsuccess = () => resolve(get.result);
        get.onerror = () => reject(get.error);
      });
      if (response) return response;
    } catch (error) {
      console.warn('Confirmed tournament recovery cache could not be read.', error);
    }
    return read('workspace-confirmed:' + id);
  }

  function jobs(prefix = journalPrefix) {
    return storage.keys(prefix).map(key => ({ key, ...read(key) }))
      .filter(job => job.body).sort((a, b) => a.order.localeCompare(b.order));
  }

  function status(state, detail = '') {
    const badge = document.getElementById('cpWebCloudSaveStatus');
    if (!badge) return;
    if (!detail && active?.internalId) detail = drafts.get(active.internalId) || '';
    const labels = {
      saving: 'Saving…', saved: 'All changes saved',
      offline: 'Offline — changes pending', retry: 'Save failed — retrying',
      draft: 'Save failed — recovery draft available'
    };
    badge.hidden = false;
    badge.textContent = labels[detail && state === 'saved' ? 'draft' : state];
    badge.dataset.cpCloudState = state;
    badge.classList.toggle('cp-cloud-status-warn', !!detail || ['retry', 'offline'].includes(state));
    badge.title = detail;
    const recovery = document.getElementById('cpWebRecoveryStatus');
    if (recovery) {
      recovery.hidden = !detail;
      recovery.textContent = detail;
    }
  }

  function serial(action) {
    const next = busy.then(() => {
      if (!closed) return action();
    });
    busy = next.catch(() => {});
    return next;
  }

  function schedule(delay = 300) {
    clearTimeout(timer);
    if (!closed) timer = setTimeout(() => refresh().catch(() => {}), delay);
  }

  function portable(name, tournament) {
    return window.ChessPublisherCloudSyncInternals.cloudScopedSnapshot(name, tournament);
  }

  function saveJob(job) {
    storage.setItem(journalPrefix + job.body.mutationId, JSON.stringify(job));
  }

  const origin = crypto.randomUUID();
  let sequence = 0;
  function makeJob(body, cloudId, internalId) {
    return {
      body: { mutationId: crypto.randomUUID(), ...body }, cloudId, internalId,
      order: Date.now().toString().padStart(15, '0') + ':' + origin + ':' + String(++sequence).padStart(9, '0')
    };
  }

  function capture(tournament = getCurrentTournament(), name = data?.currentTournament) {
    if (!ready || closed || applying || !name || !tournament || cpWebCloudRenderDepth) return;
    const internalId = tournament.cloud?.internalId;
    if (!active || active.internalId !== internalId) return;
    try {
      const current = portable(name, tournament).data.tournaments[name];
      const operations = core.tournamentOperations(active.projected, current, active.guard);
      if (!operations.length) return;
      const job = makeJob({ baseRevision: active.revision, operations }, active.id, active.internalId);
      saveJob(job);
      const applied = core.applyTournamentOperations(active.guard, active.guard, operations);
      if (applied.tournament) active.guard = applied.tournament;
      active.projected = current;
      storageError = undefined;
      acknowledged = false;
      status(navigator.onLine ? 'saving' : 'offline');
      schedule();
    } catch (error) {
      storageError = error;
      status('retry', 'This edit could not be recorded in browser recovery storage. Keep this tab open.');
    }
  }

  function source(response) {
    const row = response.tournament;
    const snapshot = response.snapshot;
    const name = snapshot?.data?.currentTournament;
    const tournament = snapshot?.data?.tournaments?.[name];
    if (!row?.id || !row.localKey || !Number.isSafeInteger(row.revision) || row.revision < 1 || !tournament) {
      throw new Error('The server did not confirm a complete tournament revision.');
    }
    const identity = snapshot.cloudWorkspace?.internalId || tournament.cloud?.internalId;
    if (identity && identity !== row.localKey) throw new Error('The server returned a different tournament identity.');
    return { row, snapshot, name, tournament };
  }

  function finishProjection() {
    const tournament = getCurrentTournament();
    if (active && tournament) active.projected = clone(portable(data.currentTournament, tournament).data.tournaments[data.currentTournament]);
  }

  function adopt(response, { render = true, confirmed = true } = {}) {
    const { row, name, tournament } = source(response);
    const previous = getCurrentTournament();
    const previousName = data.currentTournament;
    const same = previous?.cloud?.cloudTournamentId === row.id;
    const round = same ? previous?.pairings?.round : undefined;
    applying = true;
    try {
      const model = window.ChessPublisherCloudSyncInternals.sanitizeDownloadedTournament(tournament);
      if (Number(round) > 0 && model.pairings?.liveBoards?.[round]) model.pairings.round = round;
      else if (model.pairings) {
        const highest = Math.max(0, ...Object.keys(model.pairings.liveBoards || {}).map(Number).filter(Number.isFinite));
        if (highest > 0) model.pairings.round = String(highest);
      }
      model.cloud = {
        ...model.cloud, localKey: same ? previous.cloud.localKey : 'cp-cloud:' + crypto.randomUUID(),
        cloudTournamentId: row.id, internalId: row.localKey, ownerId: row.organizerId,
        revision: row.revision, baseRevision: row.revision, lastSyncedHash: row.checksum
      };
      if (same && previousName !== name) delete data.tournaments[previousName];
      data.tournaments[name] = model;
      data.currentTournament = name;
      normalizeData();
      cpStateRevision++;
      if (!same || previousName !== name) cpResetTournamentDocumentBinding(name, 'web-workspace');
      stateDirty = false;
      active = { id: row.id, internalId: row.localKey, revision: row.revision, guard: clone(tournament), projected: model };
      if (render) {
        const editor = document.activeElement;
        const value = editor?.value;
        const selection = typeof editor?.selectionStart === 'number'
          ? [editor.selectionStart, editor.selectionEnd, editor.selectionDirection] : null;
        cpFinishStartupOpenFromNewDialog();
        document.getElementById('createScreen')?.setAttribute('aria-hidden', 'true');
        const dialog = document.getElementById('createScreen');
        if (dialog) dialog.style.display = 'none';
        cpWebRenderCloudTournament(refreshEverything);
        if (selection && editor === document.activeElement && editor.value === value) {
          editor.setSelectionRange(...selection);
        }
        finishProjection();
        void writePersistentState(false, true, { skipCloudAutosave: true }).catch(console.warn);
      }
    } finally { applying = false; }
    if (confirmed) {
      try {
        storage.setItem('workspace-selected', row.id);
        void cacheRevision(response).catch(error => console.warn('Confirmed revision was not cached.', error));
      } catch (error) {
        console.warn('Confirmed tournament recovery cache could not be updated.', error);
      }
    }
    acknowledged = confirmed;
    if (confirmed) status('saved');
  }

  async function fetchHead(id) {
    const response = await request(snapshotRoute(id));
    if (source(response).row.id !== id) throw new Error('The server returned a different Cloud tournament.');
    return response;
  }

  async function open(id, options) {
    const response = await fetchHead(id);
    adopt(response, options);
    return true;
  }

  async function findOrCreate(job) {
    const listing = await request(path);
    let row = listing.tournaments.find(tournament => tournament.localKey === job.internalId);
    if (!row) {
      const { initialSnapshot } = job.body;
      const result = await request(path, { name: initialSnapshot.currentTournament, localKey: job.internalId });
      row = result.tournament;
    }
    if (!row?.id || row.localKey !== job.internalId) throw new Error('The server did not confirm the new tournament identity.');
    return row.id;
  }

  async function submit(job) {
    let id = job.cloudId;
    if (!id) {
      // A new tournament's following edits use the same persistent identity.
      id = await findOrCreate(job);
      job.cloudId = id;
      saveJob(job);
    }
    const result = await request(path + '/' + encodeURIComponent(id) + '/mutations', job.body);
    if (result.mutationId !== job.body.mutationId || result.tournamentId !== id ||
      !Number.isSafeInteger(result.revision) || result.revision <= job.body.baseRevision) {
      throw new Error('The server did not confirm the edit.');
    }
    const latest = await fetchHead(id);
    if (latest.tournament.revision < result.revision || latest.tournament.localKey !== job.internalId) {
      throw new Error('The server revision could not be verified.');
    }
    // Commit acknowledgement precedes updating or removing browser recovery.
    await cacheRevision(latest);
    storage.removeItem(journalPrefix + job.body.mutationId);
    if (active?.internalId === job.internalId) {
      active.id = id;
      if (!active.revision) active.revision = result.revision;
      const model = getCurrentTournament();
      if (model) Object.assign(model.cloud, { cloudTournamentId: id, revision: active.revision, baseRevision: active.revision });
      storage.setItem('workspace-selected', id);
    }
    return latest;
  }

  function recover(job, error) {
    const message = error.message + ' Your edit was saved as a browser recovery draft.';
    storage.setItem(draftPrefix + job.body.mutationId, JSON.stringify({ ...job, message, code: error.code }));
    drafts.set(job.internalId, message);
    storage.removeItem(journalPrefix + job.body.mutationId);
    return message;
  }

  async function drain() {
    let activeHead;
    const knownIds = new Map();
    for (const job of jobs()) {
      if (closed) return;
      if (!job.cloudId && !job.body.initialSnapshot) {
        const listing = knownIds.has(job.internalId) ? null : await request(path);
        job.cloudId = knownIds.get(job.internalId) || listing.tournaments.find(row => row.localKey === job.internalId)?.id;
        if (!job.cloudId) continue;
        // The creation receipt establishes revision one for edits made while creating.
        if (job.body.baseRevision === 0) job.body.baseRevision = 1;
        saveJob(job);
      }
      try {
        // On reconnect, first authenticate and fetch the latest state of every
        // edited tournament. The Worker then applies the guarded operation.
        if (!knownIds.has(job.internalId) && job.cloudId && !job.body.initialSnapshot) await fetchHead(job.cloudId);
        const latest = await submit(job);
        knownIds.set(job.internalId, latest.tournament.id);
        if (active?.internalId === job.internalId) activeHead = latest;
      } catch (error) {
        if (![400, 404, 409, 413].includes(error.status) || error.code === 'workspace_update_required') throw error;
        if (error.status === 404 && await request(path).then(result =>
          result.tournaments.some(row => row.id === job.cloudId))) throw error;
        recover(job, error);
        if (active?.internalId === job.internalId && job.cloudId && error.status !== 404) {
          activeHead = await fetchHead(job.cloudId);
        }
      }
    }
    return activeHead;
  }

  function canRender() {
    const editor = document.activeElement;
    const editable = 'input:not([type="checkbox"]):not([type="radio"]):not([readonly]), textarea:not([readonly]), [contenteditable="true"]';
    // Registration drafts survive a roster redraw. Autosaving fields are
    // captured before the revision check, except when an IME is composing.
    const uncommittedEditor = editor?.matches(editable) && !registrationDrafts.has(editor.id) &&
      (editor === composingInput || !editor.hasAttribute('data-cp-web-input-autosave'));
    return !uncommittedEditor &&
      !document.querySelector('.cp-app-dialog[open], #playerEditModal[aria-hidden="false"]') &&
      !window.__cpOnlineCloudBusy && !cpTournamentScopedOperationBusy && !chessResultsActionBusy;
  }

  async function cycle({ exact = false, forceRefresh = false } = {}) {
    if (!navigator.onLine) throw new Error('You are offline.');
    const revisionAtStart = active?.revision;
    const draftBefore = drafts.get(active?.internalId);
    capture();
    const savedHead = await drain();
    const info = active;
    let latest = info?.id && savedHead?.tournament.id === info.id ? savedHead : undefined;
    if (info?.id && !exact && !forceRefresh && !latest && (acknowledged || info.deferredHead) && !storageError) {
      const metadata = await request(path + '/' + encodeURIComponent(info.id));
      const row = metadata.tournament;
      if (row?.id === info.id && row.localKey === info.internalId) {
        if (acknowledged && row.revision === info.revision) {
          status(jobs().length ? 'saving' : 'saved');
          return info.revision;
        }
        if (row.revision === info.deferredHead?.tournament.revision) latest = info.deferredHead;
      }
    }
    if (info?.id && (exact || !latest)) latest = await fetchHead(info.id);
    if (active !== info) return;
    if (!info && bootPendingId) {
      await open(bootPendingId);
      bootPendingId = undefined;
    }
    if (storageError) throw storageError;
    const pending = jobs();
    const activePending = pending.some(job => job.internalId === info?.internalId);
    if (exact && activePending) throw new Error('Tournament edits are still being saved. Wait for confirmation before publishing.');
    if (latest && !activePending) {
      const renderable = !exact && canRender();
      if (exact) {
        const server = source(latest).tournament;
        const changes = core.tournamentOperations(info.guard, server);
        if (changes.length || drafts.get(info.internalId) !== draftBefore) {
          throw new Error(drafts.get(info.internalId) || 'The tournament changed on another device. Review the latest tournament before publishing.');
        }
      } else if (!acknowledged || latest.tournament.revision !== revisionAtStart) {
        if (!renderable) info.deferredHead = latest;
        else {
          info.deferredHead = undefined;
          const server = source(latest).tournament;
          if (core.tournamentOperations(info.guard, server).length) adopt(latest);
          else {
            info.guard = clone(server);
            info.revision = latest.tournament.revision;
            const cloud = getCurrentTournament()?.cloud;
            if (cloud) Object.assign(cloud, { revision: info.revision, baseRevision: info.revision });
            acknowledged = true;
          }
        }
      }
      if (exact || renderable || latest.tournament.revision === revisionAtStart) {
        acknowledged = true;
        status(pending.length ? 'saving' : 'saved');
      }
    }
    return latest?.tournament.revision;
  }

  let refreshing;
  let refreshRequested = false;
  function refresh(immediate = false) {
    if (refreshing) {
      refreshRequested ||= immediate;
      return refreshing;
    }
    refreshing = serial(async () => {
      if (window.__cpOnlineCloudBusy) return;
      if (!ready || closed || document.visibilityState === 'hidden') return;
      if (!navigator.onLine) {
        status('offline');
        return;
      }
      try {
        if (jobs().length) status('saving');
        await cycle();
        retries = 0;
      } catch (error) {
        status('retry', drafts.get(active?.internalId) || error.message);
        schedule(Math.min(30000, 1000 * 2 ** Math.min(retries++, 5)));
      }
    }).finally(() => {
      refreshing = undefined;
      if (refreshRequested) {
        refreshRequested = false;
        void refresh();
      }
    });
    return refreshing;
  }

  window.cpWebBootstrap = async legacy => {
    const requested = new URLSearchParams(location.search).get('cloudTournamentId');
    const legacyId = legacy?.tournaments?.[legacy.currentTournament]?.cloud?.cloudTournamentId;
    const selected = requested || storage.getItem('workspace-selected') || legacyId;
    data = { ...data, currentTournament: '', tournaments: {} };
    for (const job of jobs(draftPrefix)) drafts.set(job.internalId, job.message);
    // Keep a separate copy before the browser can write any new recovery data.
    if (legacy?.currentTournament && !storage.getItem('workspace-legacy-capture')) {
      try { storage.setItem('workspace-legacy-capture', JSON.stringify(legacy)); } catch {}
    }
    try {
      const catalog = await request(path);
      const rows = catalog.tournaments.filter(row => row.revision > 0);
      const id = selected && rows.some(row => row.id === selected) ? selected : (!requested ? rows[0]?.id : null);
      if (id) await open(id, { render: false });
      if (requested && !id) status('retry', 'This tournament is unavailable in the signed-in workspace.');
    } catch (error) {
      if (selected && (error.status === undefined || error.status >= 500) && window.cpDesktopWebAllowed) {
        const recovery = await cachedRevision(selected);
        if (recovery) adopt(recovery, { render: false, confirmed: false });
        else bootPendingId = selected;
      }
      status(navigator.onLine ? 'retry' : 'offline', error.message);
    }
    return !!active;
  };

  window.cpWebStartPersistence = () => {
    finishProjection();
    ready = true;
    schedule(0);
  };
  window.cpWebKeepImportedRecovery = snapshot => {
    storage.setItem('workspace-import-recovery:' + crypto.randomUUID(), JSON.stringify(snapshot));
  };
  window.cpWebOpenLinkedFile = async snapshot => {
    const name = snapshot.data.currentTournament;
    const tournament = snapshot.data.tournaments[name];
    const linkedId = tournament?.cloud?.cloudTournamentId || snapshot.cloudWorkspace?.cloudTournamentId;
    const logicalId = tournament?.cloud?.internalId || snapshot.cloudWorkspace?.internalId;
    if (!linkedId && !logicalId) return false;
    const catalog = await request(path);
    const target = catalog.tournaments.find(row => row.id === linkedId || row.localKey === logicalId);
    if (!target && !linkedId) return false;
    window.cpWebKeepImportedRecovery(snapshot);
    if (!target) throw new Error('The linked tournament is unavailable in this workspace. The file is in browser recovery.');
    return window.cpCloudOpenTournament(target.id);
  };
  window.cpWebCloseTournament = () => {
    active = undefined;
    acknowledged = false;
    const badge = document.getElementById('cpWebCloudSaveStatus');
    if (badge) badge.hidden = true;
  };
  window.cpWebCreateTournament = (name, tournament) => {
    if (!ready || closed) return;
    const snapshot = portable(name, tournament);
    const internalId = snapshot.cloudWorkspace.internalId;
    const projection = snapshot.data.tournaments[name];
    saveJob(makeJob({ baseRevision: 0, initialSnapshot: snapshot }, '', internalId));
    active = { id: '', internalId, revision: 0, guard: clone(projection), projected: projection };
    acknowledged = false;
    status(navigator.onLine ? 'saving' : 'offline');
    schedule(0);
  };
  window.cpWebCaptureTournament = () => capture();
  window.cpWebQueueAutosave = () => capture();
  window.cpCloudRefreshList = async () => (await request(path)).tournaments;
  window.cpCloudListRevisions = id => request(path + '/' + encodeURIComponent(id) + '/revisions');
  window.cpCloudRestoreRevision = (id, revision) => serial(async () => {
    capture();
    await cycle({ exact: true });
    await request(path + '/' + encodeURIComponent(id) + '/restore/' + Number(revision), {});
    return open(id);
  });
  window.cpCloudOpenTournament = window.cpCloudOpenRowSafely = id => serial(async () => {
    capture();
    return open(id);
  });
  window.cpWebWaitAutosaveIdle = () => busy;
  window.cpWebRunCloudExclusive = async action => {
    await busy;
    // Publication checkpoints need to run within the operation itself.
    if (window.__cpOnlineCloudBusy) throw new Error('Another tournament operation is running.');
    window.__cpOnlineCloudBusy = true;
    try { return await action(); }
    finally {
      window.__cpOnlineCloudBusy = false;
      schedule(0);
    }
  };
  window.cpWebFlushAutosave = () => serial(async () => {
    capture();
    return cycle({ forceRefresh: true });
  });
  window.cpWebFlushPairingNow = () => window.cpWebFlushAutosave();
  window.cpWebConfirmPublication = tournament => serial(async () => {
    if (!active || tournament !== getCurrentTournament()) throw new Error('Open the tournament to publish it.');
    capture(tournament);
    status('saving');
    try {
      const revision = await cycle({ exact: true });
      if (!revision || tournament !== getCurrentTournament()) throw new Error('The server could not confirm the publication revision.');
      return revision;
    } catch (error) {
      status('retry', error.message);
      throw error;
    }
  });
  window.cpWebDownloadRecoveryDrafts = async () => {
    const data = {
      drafts: jobs(draftPrefix), pending: jobs(), legacy: await window.cpWebReadLegacyRecovery(),
      priorCheckpoint: read('workspace-legacy-capture'),
      importedFiles: storage.keys('workspace-import-recovery:').map(read)
    };
    if (closed || (!data.drafts.length && !data.pending.length && !data.legacy && !data.priorCheckpoint && !data.importedFiles.length)) return false;
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'ChessPublisher-recovery.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  };

  window.cpWebOnAuthCleared(() => {
    closed = true;
    active = undefined;
    clearTimeout(timer);
    clearInterval(poll);
  });
  window.addEventListener('focus', () => void refresh(true));
  window.addEventListener('pageshow', () => void refresh(true));
  window.addEventListener('online', () => void refresh(true));
  window.addEventListener('offline', () => status('offline'));
  window.addEventListener('pagehide', () => { if (ready && !closed) capture(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refresh(true);
    else if (ready && !closed) capture();
  });
  document.addEventListener('focusout', () => schedule(0));
  document.addEventListener('compositionstart', event => { composingInput = event.target; });
  document.addEventListener('compositionend', () => {
    composingInput = undefined;
    schedule(0);
  });
  const poll = setInterval(() => {
    if (!retries && document.visibilityState === 'visible') void refresh();
  }, 1000);
})();
