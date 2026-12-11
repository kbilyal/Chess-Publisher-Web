#!/usr/bin/env python3
"""Candidate: add an authenticated unchanged-revision response to the live
Arbiter GET handler. Do not deploy until the live Worker baseline and browser
client contract have been verified. No revision/write logic is changed."""
from pathlib import Path
import sys
import re

MARKER = "arbiter_conditional_snapshot_read_v1"
ANCHOR = """  const tournament = await buildRestrictedArbiterTournament(env, row);
  return json(request, {
    ok: true,
    role: "arbiter",
"""
INSERT = """  // arbiter_conditional_snapshot_read_v1
  // Only after guest authentication, organizer-scoped lookup and archive check.
  // Never reuse a snapshot from a different tournament or revision.
  const conditional = new URL(request.url).searchParams;
  const knownId = conditional.get("knownTournamentId");
  const knownRevision = conditional.get("knownRevision");
  const cpKnownHeadRevision = Number(row.current_revision);
  if (knownId === row.id && row.current_object_key &&
      Number.isSafeInteger(cpKnownHeadRevision) && cpKnownHeadRevision > 0 &&
      knownRevision === String(cpKnownHeadRevision)) {
    return json(request, {
      ok: true,
      role: "arbiter",
      permissions: { pairings: true, results: true, publish: false },
      session: { id: session.id, name: session.name },
      unchanged: true,
      tournament: { id: row.id, revision: cpKnownHeadRevision }
    }, 200, { "Cache-Control": "no-store" });
  }
"""

def patch(source, original_source=None):
    if MARKER in source:
        return source
    for marker in ("arbiter_snapshot_b2_v1", "arbiter_canonical_snapshot_read_v1",
                   "private_cloud_sync_lineage_v1"):
        if marker not in (original_source if original_source is not None else source):
            raise ValueError(f"Missing protected baseline marker: {marker}")
    declaration = "async function getArbiterTournament("
    if source.count(declaration) != 1:
        raise ValueError("Expected exactly one Arbiter GET handler")
    start = source.index(declaration)
    # The deployed bundle may place multiple declarations on a single line.
    # Limit the search to this handler, and require the precise existing
    # authentication/owner/archive checks before the unique snapshot read.
    next_declaration = source.find("async function ", start + len(declaration))
    end = next_declaration if next_declaration != -1 else len(source)
    body = source[start:end]
    read = re.compile(r'const\s+tournament\s*=\s*await\s+buildRestrictedArbiterTournament\(env,\s*row\);\s*return\s+json\(request,\s*\{\s*ok:\s*true,\s*role:\s*[\x22\x27]arbiter[\x22\x27],')
    matches = list(read.finditer(body))
    if len(matches) != 1:
        raise ValueError("Unexpected Arbiter GET implementation")
    match = matches[0]
    prefix = body[:match.start()]
    ordered = ["await arbiterSessionFromBearer(request, env)",
               "await cloudTournamentForOrganizer(env, session.organizer_id, session.tournament_id)",
               "row.archived_at"]
    positions = [prefix.index(marker) for marker in ordered]
    if positions != sorted(positions) or not re.search(r'if\s*\(row\.archived_at\)\s*(?:\{\s*)?throw\b', prefix):
        raise ValueError("Authentication and archive guard order changed")
    return source[:start + match.start()] + "\n" + INSERT + source[start + match.start():]

if __name__ == "__main__":
    path = Path(sys.argv[1])
    original = Path(sys.argv[2]).read_text() if len(sys.argv) > 2 else None
    path.write_text(patch(path.read_text(), original))
