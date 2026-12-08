"""Read deployment and schema metadata for the live Hub without exporting private data."""

import hashlib
import json
import os
import re
import subprocess
import sys
from email.parser import BytesParser
from email.policy import default
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def inspect(runtime_dependencies=None):
    account = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "")
    bearer = os.environ.get("CLOUDFLARE_API_TOKEN", "")
    d1_bearer = os.environ.get("CLOUDFLARE_D1_READ_TOKEN", "") or bearer
    if not re.fullmatch(r"[0-9a-f]{32}", account, re.I) or not bearer:
        raise RuntimeError("Cloudflare credentials are not configured.")
    origin = f"https://api.cloudflare.com/client/v4/accounts/{account}"
    client = build_opener(NoRedirect())
    script = "/workers/scripts/chess-publisher-hub-api-beta"

    def read(path, description, body=None, token=bearer):
        request = Request(origin + path, data=body, headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        })
        try:
            with client.open(request, timeout=30) as reply:
                return reply.read()
        except HTTPError as error:
            raise RuntimeError(f"Cloudflare {description} returned HTTP {error.code}.") from None

    def result(path, description, body=None, token=bearer):
        payload = json.loads(read(path, description, body, token))
        if payload.get("success") is not True:
            raise RuntimeError(f"Cloudflare did not confirm {description}.")
        return payload["result"]

    def active_version():
        rows = result(script + "/deployments", "deployment inventory")["deployments"]
        versions = rows[0]["versions"] if rows else []
        if len(versions) != 1 or versions[0]["percentage"] != 100:
            raise RuntimeError("Expected one active Hub Worker version serving 100% of traffic.")
        version = versions[0]["version_id"]
        if not re.fullmatch(r"[a-f0-9-]{36}", version, re.I):
            raise RuntimeError("Cloudflare did not return a valid version ID.")
        return version

    version = active_version()
    print(f"Active Hub version {version}", flush=True)
    raw = read(script, "Hub module download")
    first = raw.split(b"\n", 1)[0].strip()
    if not re.fullmatch(rb"--[A-Za-z0-9_-]+", first):
        raise RuntimeError("Expected a multipart Hub Worker source response.")
    header = b"Content-Type: multipart/form-data; boundary=" + first[2:] + b"\r\n\r\n"
    parts = list(BytesParser(policy=default).parsebytes(header + raw).iter_parts())
    javascript = {"application/javascript+module", "application/javascript", "text/javascript"}
    modules = []
    for part in parts:
        name = part.get_filename() or part.get_param("name", header="Content-Disposition") or ""
        media_type = part.get_content_type()
        if media_type in javascript or name.endswith((".js", ".mjs")):
            modules.append(part.get_payload(decode=True))
    main = [module for module in modules if module and re.search(rb"async function putCloudSnapshot\s*\(", module)]
    if len(main) != 1:
        types = ", ".join(part.get_content_type() for part in parts)
        raise RuntimeError(f"Expected one Hub entrypoint with the snapshot handler. Detected {len(modules)} JavaScript parts from {types}.")
    worker = main[0]
    print(f"Downloaded Hub bundle contains {len(parts)} parts.", flush=True)
    print(f"Downloaded Hub module SHA-256 {hashlib.sha256(worker).hexdigest()}", flush=True)

    # Parse the transformations against the actual downloaded module. Source and
    # generated modules stay in a private temporary directory and are never logged.
    patcher = Path(__file__).with_name("patch-web-workspace-mutations.py")
    compatible = True
    with TemporaryDirectory(prefix="cp-hub-preflight-") as temp:
        for label, flags in [("candidate", []), ("rollback", ["--rollback-fence-only"])]:
            module = Path(temp, label + ".mjs")
            module.write_bytes(worker)
            patch = subprocess.run([sys.executable, patcher, module, *flags], capture_output=True, text=True)
            if patch.returncode:
                compatible = False
                message = patch.stderr.strip()
                if message.startswith(("Hub Worker source differs at", "Expected one Hub request origin policy call", "Use the original Hub Worker module")):
                    print(message, flush=True)
                print(f"The {label} patch could not be applied to the downloaded Hub module.", flush=True)
            else:
                check = subprocess.run(["node", "--check", module], capture_output=True, text=True)
                if check.returncode:
                    compatible = False
                    print(f"The {label} patch failed JavaScript syntax validation.", flush=True)
                else:
                    print(f"The {label} patch compiles against the downloaded Hub module.", flush=True)
        if compatible and runtime_dependencies:
            if len(modules) != 1:
                raise RuntimeError("The runtime fixture requires a standalone Hub module.")
            fixture = Path(temp, "fixture")
            fixture.mkdir()
            Path(fixture, "worker.js").write_bytes(worker)
            test = patcher.parents[1] / "tests/cloud/web-workspace-worker-runtime.mjs"
            isolated_env = {key: value for key, value in os.environ.items() if not key.startswith("CLOUDFLARE_")}
            run = subprocess.run(["node", test, fixture, runtime_dependencies, "--bundled"],
                                 capture_output=True, text=True, env=isolated_env, timeout=120)
            if run.returncode or "WORKER_RUNTIME_MIGRATION_ISOLATION_AND_WRITE_FENCED_ROLLBACK=PASS" not in run.stdout:
                compatible = False
                print("The downloaded Hub module did not pass the isolated runtime test.", flush=True)
            else:
                print("The downloaded Hub module passed isolated migration, backup, rollback and guest result checks.", flush=True)

    settings = result(script + "/settings", "Hub settings")
    bindings = {binding["name"]: binding for binding in settings["bindings"]}
    db = bindings.get("DB", {})
    db_id = db.get("id", "")
    if db.get("type") != "d1" or not re.fullmatch(r"[a-f0-9-]{36}", db_id, re.I):
        raise RuntimeError("The Hub has no verified DB binding.")
    b2 = {"B2_KEY_ID", "B2_APPLICATION_KEY", "B2_BUCKET", "B2_BUCKET_ID"}
    if not b2.issubset(bindings):
        raise RuntimeError("The Hub settings did not advertise all expected B2 bindings.")
    print("Hub settings advertise the D1 and B2 bindings.", flush=True)

    # The D1 query API uses POST even for SELECT. Only schema names are returned.
    query = {"sql": "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN "
                    "('cloud_tournaments', 'cloud_revisions', 'cloud_web_mutation_receipts')"}
    pages = result(f"/d1/database/{db_id}/query", "read-only D1 schema query", json.dumps(query).encode(), d1_bearer)
    tables = {row["name"] for page in pages for row in page["results"]}
    if not {"cloud_tournaments", "cloud_revisions"}.issubset(tables):
        raise RuntimeError("The Hub D1 database is missing an existing tournament table.")
    if active_version() != version:
        raise RuntimeError("The Hub's active version changed during preflight. Run the inspection again.")
    migration = "present" if "cloud_web_mutation_receipts" in tables else "pending"
    print(f"Existing D1 tournament schema verified. Web mutation receipt migration {migration}.", flush=True)
    if not compatible:
        raise RuntimeError("Resolve the Hub bundle differences before attempting cutover.")


if __name__ == "__main__":
    try:
        inspect(*sys.argv[1:])
    except (RuntimeError, ValueError, KeyError, subprocess.TimeoutExpired) as error:
        sys.exit(str(error))
