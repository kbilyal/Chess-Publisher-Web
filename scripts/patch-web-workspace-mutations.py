"""Apply the Web-only route to a verified Hub Worker module."""
import re
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
worker = Path(sys.argv[1])
source = worker.read_text()
if "async function putWebTournamentMutation(" in source:
    raise SystemExit("The Hub Worker already has Web mutations.")


def replace_once(before, after):
    global source
    if source.count(before) != 1:
        raise SystemExit(f"Hub Worker source differs at {before!r}")
    source = source.replace(before, after, 1)


replace_once(
    "  let cloudMatch = path.match(",
    """  if (request.method === "GET" && path === "/api/v1/cloud/web-mutations-capability") {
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

  let cloudMatch = path.match(""",
)
# All organizer snapshot uploads from old signed-in Web clients carry the
# account fence. Native Desktop retains its existing token-based contract.
replace_once(
    "async function putCloudSnapshot(request, env, tournamentId) {",
    """async function putCloudSnapshot(request, env, tournamentId) {
  if (request.headers.has("X-Expected-Organizer")) {
    throw new ApiError(409, "workspace_update_required", "Reload ChessPublisher to continue saving. Browser recovery copies are retained.");
  }""",
)
core = (root / "src/cloud/workspaceMutations.js").read_text()
handler = (root / "workers/hub-api/web-mutations.js").read_text()
worker.write_text(source + "\n" + re.sub(r"(?m)^export (?=function )", "", core) + "\n" + handler)
