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
  const revision = Number(row.current_revision);
  if (knownId === row.id && row.current_object_key &&
      Number.isSafeInteger(revision) && revision > 0 &&
      knownRevision === String(revision)) {
    return json(request, {
      ok: true,
      role: "arbiter",
      permissions: { pairings: true, results: true, publish: false },
      session: { id: session.id, name: session.name },
      unchanged: true,
      tournament: { id: row.id, revision }
    }, 200, { "Cache-Control": "no-store" });
  }
"""

def patch(source):
    if MARKER in source:
        return source
    for marker in ("arbiter_snapshot_b2_v1", "arbiter_canonical_snapshot_read_v1",
                   "private_cloud_sync_lineage_v1"):
        if marker not in source:
            raise ValueError(f"Missing protected baseline marker: {marker}")
    matches = list(re.finditer(r"(?m)^([ \t]*)async function getArbiterTournament\(", source))
    if len(matches) != 1:
        raise ValueError("Expected exactly one Arbiter GET handler")
    match = matches[0]
    indent = match.group(1)
    start = match.start()
    closing = re.search(r"(?m)^" + re.escape(indent) + r"\}[;]?\s*$", source[match.end():])
    if not closing:
        raise ValueError("Unable to delimit Arbiter GET handler")
    end = match.end() + closing.end()
    body = source[start:end]
    anchor = "".join(indent + line if line.strip() else line for line in ANCHOR.splitlines(keepends=True))
    insert = "".join(indent + line if line.strip() else line for line in INSERT.splitlines(keepends=True))
    if body.count(anchor) != 1:
        raise ValueError("Unexpected Arbiter GET implementation")
    prefix = body[:body.index(anchor)]
    ordered = ["await arbiterSessionFromBearer(request, env)",
               "await cloudTournamentForOrganizer(env, session.organizer_id, session.tournament_id)",
               "row.archived_at"]
    positions = [prefix.index(marker) for marker in ordered]
    if positions != sorted(positions):
        raise ValueError("Authentication and archive guard order changed")
    body = body.replace(anchor, insert + anchor, 1)
    return source[:start] + body + source[end:]

if __name__ == "__main__":
    path = Path(sys.argv[1])
    path.write_text(patch(path.read_text()))
