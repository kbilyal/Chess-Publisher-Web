"""Apply the Web-only routes or build a write-fenced rollback Worker."""
import argparse
import re
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("worker", type=Path)
parser.add_argument("--rollback-fence-only", action="store_true")
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
worker = args.worker
source = worker.read_text()
if "async function putWebTournamentMutation(" in source or '"workspace_update_required"' in source:
    raise SystemExit("Use the original Hub Worker module before the Web workspace patch.")


def replace_once(before, after):
    global source
    if source.count(before) != 1:
        raise SystemExit(f"Hub Worker source differs at {before!r}")
    source = source.replace(before, after, 1)


# Old signed-in Web clients carry the account fence. Native Desktop retains
# its existing token-based contract, including during a rollback.
replace_once(
    "async function putCloudSnapshot(request, env, tournamentId) {",
    """async function putCloudSnapshot(request, env, tournamentId) {
  if (request.headers.has("X-Expected-Organizer")) {
    throw new ApiError(409, "workspace_update_required", "Reload ChessPublisher to continue saving. Browser recovery copies are retained.");
  }""",
)

# Guests confirm the submission and revision. The private snapshot stays on
# the organizer route, including if the Web mutation routes roll back.
replace_once(
    "    snapshot: canonicalSnapshot,\n    submission: submission ? arbiterSubmissionRecord(submission) : null",
    "    submission: submission ? arbiterSubmissionRecord(submission) : null",
)

if not args.rollback_fence_only:
    # Route these requests after the existing CORS and CSRF validation runs.
    route_anchors = re.findall(r"(?m)^[ \t]+enforceOriginPolicy\d*\(request, env\);$", source)
    if len(route_anchors) != 1:
        raise SystemExit("Expected one Hub request origin policy call.")
    route_anchor = route_anchors[0]
    replace_once(
        route_anchor,
        route_anchor + """

  if (request.method === "GET" && path === "/api/v1/cloud/web-mutations-capability") {
    await env.DB.prepare("SELECT mutation_id FROM cloud_web_mutation_receipts LIMIT 1").first();
    return json(request, { ok: true, contract: "web-mutations-v1" }, 200, {
      "Cache-Control": "private, no-store",
      "CDN-Cache-Control": "no-store"
    });
  }

  const webMutationMatch = path.match(/^\\/api\\/v1\\/cloud\\/tournaments\\/([^/]+)\\/mutations$/);
  if (request.method === "POST" && webMutationMatch) {
    return putWebTournamentMutation(request, env, decodeURIComponent(webMutationMatch[1]));
  }
""",
    )
    core = (root / "src/cloud/workspaceMutations.js").read_text()
    handler = (root / "workers/hub-api/web-mutations.js").read_text()
    source += "\n" + re.sub(r"(?m)^export (?=function )", "", core) + "\n" + handler

worker.write_text(source)
