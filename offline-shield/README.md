# Offline Shield — Phase 1 (isolated engineering prototype)

The only application is the official generated ChessPublisher Web workspace. Shield must host the identical release package, not fork application logic. Windows, macOS and Linux are targets. No production files or routes are changed by this prototype.

## Run the local package host (developer smoke only)

Requires Node 22.13+ (built-in SQLite). Produce the normal generated /app/ directory using the existing deploy/public-site/desktop-web/build.sh and its normal browser engine build dependencies. Do not copy only HTML: the entire runtime directory must be present.

    node --test offline-shield/shield.test.mjs
    node offline-shield/release.mjs PATH_TO_GENERATED_APP RELEASE_COMMIT
    node offline-shield/server.mjs PATH_TO_GENERATED_APP TRUSTED_MANIFEST_SHA256

The manifest generator prints a SHA-256. For this developer smoke use that locally generated digest; production must obtain it from a signed release manifest with a trusted key. Open http://127.0.0.1:8789/app/ or /shield/health. Disconnect the internet and verify the host still serves the same static assets, including WASM. The existing sign-in flow may fail offline; this is NOT a functional tournament acceptance build. No Google sessions, tournament data or cloud credentials are captured by the host. The server is loopback-only, read-only and has no CORS API. The journal primitive is intentionally not exposed to HTTP and does not upload anything.

## Actual integration gates (not implemented)

1. Use the existing generated workspace build, publish an immutable signed package and verify all assets, rollback and compatible releases. Pin the protected session and server protocol for an active tournament. Package a self-contained background runtime for each OS; no manual Node dependency in final product.
2. Secure one-time device pairing with server-validated organizer identity and bounded offline authorization; never treat arbitrary browser storage or a fabricated Google session as authority. Authenticate loopback calls, reject foreign origins/hosts, no wildcard CORS. Test Safari/Chromium/Firefox local network permissions. Support independent restart and account-isolated storage.
3. Before any protected edit, acquire a server-enforced exclusive writer fence for that tournament. All official writers (including companion, older clients and direct cloud endpoints) must honor it. Assistant results enter a separate proposal inbox. No automatic expiry takeover. Explicit safe handoff; old epoch cannot write. Emergency takeover quarantines old journal and may lose unreplicated edits.
4. Integrate with the canonical browser checkpoint in generated workspace. Every confirmed edit atomically commits the tournament state and journal entry to Shield SQLite before cloud send. Preserve current autosave checkpoint guards and hashes; do not make a parallel mutation implementation. Existing pending autosave and inbound pulls must be coordinated; never apply an older cloud snapshot. Stable tournament and game IDs, authority epoch and ordered revision; no time-based merge.
5. Cloud recovery starts as soon as the authenticated API is healthy. Retry exact operations with persistent IDs, enforce compare-and-swap and epoch on all cloud writes, commit effect and receipt atomically; acknowledgement lost means replay same ID. Validate the server's receipt and canonical state at the same revision. Keep edits flowing locally during recovery. If divergence is proven, quarantine and preserve both copies; no overwrite. Existing D1/B2 architecture needs a recoverable commit protocol (immutable snapshot then atomic pointer/receipt). Journal hash is only a chain integrity check; canonical tournament-state verification is a separate required gate.
6. Existing browser Gacrux 1.11.65 and tie-break runtime can be packaged as-is; independent BBP currently requires native service according to engine-adapter.js. Verify authoritative checker availability per platform; never claim it works when unavailable.
7. Keep Chess-Results and Hub publication contracts unchanged. Separate persistent publication queue; confirm cloud checkpoint first, verify unknown outcome before retry, no public QA posts.
8. Automated cross-platform acceptance: actual Google account/device binding, complete offline tournament, browser and OS restart, power-loss simulation, lost reply, duplicate requests, stale epoch, simultaneous second browser, reconnect during pairing and verified cloud convergence. No desktop retirement or production release until all mandatory existing gates and these gates pass.

Phase 1 scope: executable package manifest/host and standalone journal primitives with synthetic tests. Neither a full offline tournament server nor a synchronization release. No claim of production readiness.
