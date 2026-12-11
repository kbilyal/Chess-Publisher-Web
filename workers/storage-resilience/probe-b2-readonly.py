#!/usr/bin/env python3
"""Read-only, opt-in B2 diagnostic. No file names, token or response bodies logged."""
import base64
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from urllib.parse import urlparse

ALLOWED_CODES = {
    "bad_auth_token", "expired_auth_token", "unauthorized", "bad_request",
    "transaction_cap_exceeded", "download_cap_exceeded", "storage_cap_exceeded",
    "service_unavailable", "too_many_requests", "internal_error", "not_found",
    "access_denied", "account_not_found", "unsupported", "cap_exceeded",
}
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def request(operation, url, authorization, body=None):
    started = time.monotonic()
    headers = {"Authorization": authorization, "Accept": "application/json"}
    payload = None
    if body is not None:
        payload = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=payload, headers=headers)
    opener = urllib.request.build_opener(NoRedirect())
    try:
        with opener.open(req, timeout=15) as result:
            value = json.load(result)
            print(f"{operation}: HTTP {result.status}, {time.monotonic()-started:.3f}s")
            return value
    except urllib.error.HTTPError as error:
        code = "unknown"
        try:
            candidate = json.loads(error.read(65536)).get("code")
            if candidate in ALLOWED_CODES:
                code = candidate
        except (ValueError, TypeError, OSError):
            pass
        print(f"{operation}: HTTP {error.code}, provider code={code}, {time.monotonic()-started:.3f}s")
    except (OSError, ValueError, TypeError):
        print(f"{operation}: transport or response failure, {time.monotonic()-started:.3f}s")
    return None

def main():
    key_id = os.environ.get("CP_B2_PROBE_KEY_ID", "")
    key = os.environ.get("CP_B2_PROBE_KEY", "")
    bucket = os.environ.get("CP_B2_PROBE_BUCKET_ID", "")
    if not key_id or not key or not bucket:
        print("B2 direct probe BLOCKED: dedicated diagnostic credentials not configured.")
        return 2
    credential = base64.b64encode(f"{key_id}:{key}".encode()).decode()
    auth = request("B2 authorize", "https://api.backblazeb2.com/b2api/v4/b2_authorize_account", "Basic "+credential)
    if not isinstance(auth, dict):
        return 1
    storage = auth.get("apiInfo", {}).get("storageApi", {})
    allowed = storage.get("allowed", {})
    capabilities = set(allowed.get("capabilities") or [])
    print("B2 diagnostic key listFiles permission:", "listFiles" in capabilities)
    if "listFiles" not in capabilities:
        return 2
    api_url = str(storage.get("apiUrl", ""))
    parsed = urlparse(api_url)
    if parsed.scheme != "https" or not parsed.hostname or not re.fullmatch(r"api[0-9]*\.backblazeb2\.com", parsed.hostname) or parsed.username or parsed.password or parsed.path not in ("", "/") or parsed.query or parsed.fragment or parsed.port:
        print("Refusing unexpected provider API origin.")
        return 1
    token = auth.get("authorizationToken")
    if not token:
        print("Authorization token missing.")
        return 1
    body = {"bucketId": bucket, "maxFileCount": 1}
    prefix = allowed.get("namePrefix")
    if prefix:
        body["prefix"] = prefix
    listed = request("B2 bucket list", api_url.rstrip("/")+"/b2api/v4/b2_list_file_names", token, body)
    if not isinstance(listed, dict) or not isinstance(listed.get("files"), list):
        return 1
    print("B2_READ_ONLY_PROBE=PASS (authorization and listing only; snapshot reads/writes NOT verified)")
    return 0

if __name__ == "__main__":
    sys.exit(main())
