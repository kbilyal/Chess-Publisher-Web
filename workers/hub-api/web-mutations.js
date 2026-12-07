// Bundled into the existing Hub Worker. Uses the same D1 revision chain and B2
// objects as native Desktop and Arbiter Companion result delivery.
async function putWebTournamentMutation(request, env, tournamentId) {
  const organizer = await organizerFromBearer(request, env);
  if (request.headers.has("Authorization") || !request.headers.get("X-Expected-Organizer") ||
    request.headers.get("X-Expected-Organizer") !== organizer.organizer_id) {
    throw new ApiError(403, "workspace_session_required", "Sign in to the tournament's Google workspace.");
  }
  const body = await readJson(request, MAX_CLOUD_SNAPSHOT_BYTES + 64 * 1024);
  const { mutationId, baseRevision, operations, initialSnapshot } = body || {};
  if (typeof mutationId !== "string" || !/^[0-9a-f-]{36}$/i.test(mutationId) ||
    !Number.isSafeInteger(baseRevision) || baseRevision < 0 ||
    (!!initialSnapshot === Array.isArray(operations))) {
    throw new ApiError(400, "invalid_mutation", "Invalid tournament edit.");
  }

  const bodyHash = await sha256Hex(encodeUtf8(JSON.stringify(cloudSyncCanonicalValue(body))));
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await cloudTournamentForOrganizer(env, organizer.organizer_id, tournamentId, organizer.user_id);
    const receipt = await env.DB.prepare(
      "SELECT body_hash, revision FROM cloud_web_mutation_receipts WHERE cloud_tournament_id = ? AND mutation_id = ?"
    ).bind(row.id, mutationId).first();
    if (receipt) {
      if (receipt.body_hash !== bodyHash) throw new ApiError(409, "mutation_id_reused", "This edit identifier was already used.");
      return json(request, { ok: true, mutationId, revision: receipt.revision, tournamentId: row.id },
        200, { "Cache-Control": "private, no-store" });
    }
    const currentRevision = Number(row.current_revision || 0);
    if (row.archived_at) throw new ApiError(409, "tournament_archived", "This tournament is in Trash.");
    if (baseRevision > currentRevision || (!!initialSnapshot !== (currentRevision === 0))) {
      throw new ApiError(409, "invalid_mutation_base", "This edit targets an unavailable tournament revision.");
    }

    let snapshot;
    if (initialSnapshot) {
      if (baseRevision !== 0 || initialSnapshot.cloudWorkspace?.internalId !== row.local_key) {
        throw new ApiError(409, "invalid_mutation_base", "The new tournament identity did not match.");
      }
      snapshot = initialSnapshot;
    } else {
      const current = await b2DownloadJson(env, row.current_object_key);
      validateCloudSnapshot(current);
      const base = baseRevision === currentRevision ? current : await b2DownloadJson(env,
        (await cloudRevisionRow(env, row.id, baseRevision)).object_key);
      validateCloudSnapshot(base);
      const result = applyTournamentOperations(cloudSyncTournamentFromSnapshot(current),
        cloudSyncTournamentFromSnapshot(base), operations);
      if (!result.tournament) {
        return json(request, {
          ok: false, error: result.code, path: result.path, currentRevision,
          message: "This edit could not be applied to the latest tournament." + (result.path ? " Field: " + result.path : "")
        }, 409, { "Cache-Control": "private, no-store" });
      }
      const name = String(result.tournament.name || current.data.currentTournament).trim();
      snapshot = { ...current, currentTournament: name,
        data: { ...current.data, currentTournament: name, tournaments: { [name]: result.tournament } } };
    }

    const { name } = validateCloudSnapshot(snapshot);
    const bytes = encodeUtf8(JSON.stringify(cloudSyncCanonicalSnapshot(snapshot)));
    if (bytes.byteLength > MAX_CLOUD_SNAPSHOT_BYTES) {
      throw new ApiError(413, "cloud_snapshot_too_large", "Cloud snapshot exceeds the 8 MiB limit.");
    }
    const checksum = await sha256Hex(bytes);
    const revision = currentRevision + 1;
    const now = new Date().toISOString();
    const objectKey = `private/organizers/${organizer.organizer_id}/tournaments/${row.id}/revisions/` +
      `${String(revision).padStart(6, "0")}-${checksum}.json`;
    await b2UploadJson(env, objectKey, bytes);

    // D1 executes the batch as one transaction. Competing legacy/guest/modern
    // writers share the same compare-and-swap revision. Failed attempts can
    // leave an unreferenced immutable object but no visible partial revision.
    const expected = "id = ? AND organizer_id = ? AND current_revision = ? AND archived_at IS NULL";
    const guard = [row.id, organizer.organizer_id, currentRevision];
    const writes = await env.DB.batch([
      env.DB.prepare(`
        INSERT INTO cloud_revisions (
          cloud_tournament_id, revision, object_key, checksum, size_bytes, created_at,
          client_version, device_id, device_label, reason, source_revision
        )
        SELECT ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'web_edit', ?
        WHERE EXISTS (SELECT 1 FROM cloud_tournaments WHERE ${expected})
      `).bind(row.id, revision, objectKey, checksum, bytes.byteLength, now,
        clientVersionFromRequest(request), baseRevision || null, ...guard),
      env.DB.prepare(`
        INSERT INTO cloud_web_mutation_receipts (cloud_tournament_id, mutation_id, body_hash, revision)
        SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM cloud_tournaments WHERE ${expected})
      `).bind(row.id, mutationId, bodyHash, revision, ...guard),
      env.DB.prepare(`
        UPDATE cloud_tournaments SET name = ?, current_revision = ?, current_checksum = ?,
          current_object_key = ?, updated_at = ? WHERE ${expected}
      `).bind(name, revision, checksum, objectKey, now, ...guard)
    ]);
    if (writes.every(write => write.meta?.changes === 1)) {
      return json(request, { ok: true, mutationId, revision, tournamentId: row.id },
        201, { "Cache-Control": "private, no-store" });
    }
  }
  throw new ApiError(503, "tournament_busy", "The tournament is receiving changes. The edit can be retried.");
}
