# Initial testing (phase 1, non-production)

Two gates are separate:

* Cross-platform SQLite journal and recovery tests (Node 22): `node --test offline-shield/shield.test.mjs offline-shield/recovery.test.mjs`. Recovery uses a durable synthetic remote journal, not production Cloud. It deliberately injects no internet, lost commit acknowledgement, process restart, duplicate recovery calls, edits during reconnect, stale authority, and divergent history. The operation chain hash is not a canonical tournament state hash.
* Generated workspace smoke builds the exact existing Web workspace using the existing pinned browser engine build, serves every asset through Shield, and blocks non-loopback browser HTTP requests. It uses a synthetic test identity injected only by Playwright, registers four fictional players, generates Round 1 using the actual browser Gacrux, enters two results, then reloads and checks them. It does not publish to Chess-Results or Hub, use real Google accounts, or prove native BBP compatibility. Browser state is still browser storage in this test, not yet integrated with Shield SQLite.

The test workflow publishes a generated workspace artifact only after the browser smoke passes. This is a developer package, not an installer or an offline-authorized tournament release. It must not be used for a real tournament. The official cloud fencing and authenticated device enrollment are still necessary before end-user testing.

No deployment, main merge, changes to protected sync components, or live writes are authorized by this prototype. The next milestone is a staging-only authenticated cloud replica and a shared browser checkpoint integration that commits the exact tournament state with the journal before acknowledgement. A server-side fence must reject every competing official writer, including old browser clients and companion endpoints. Do not bypass Google authorization or weaken production validation to achieve the smoke test.
