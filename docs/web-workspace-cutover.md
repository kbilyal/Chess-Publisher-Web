# Cloud-first Web workspace cutover

The Web organizer uses one Google-account workspace at `/app/`. The deployed Companion entry remains a guest results portal. It sends acknowledged guest results through the existing Hub route that commits into the same tournament revision chain.

## Revision and recovery contract

- Open, foreground, reconnect and back-forward restoration check the authenticated cloud workspace. Browser checkpoints have a separate recovery namespace. Recent Tournaments and the tournament selectors resolve cloud IDs. Idle checks fetch revision metadata, then fetch the snapshot when the revision changes. Opening a linked file loads its cloud revision and retains the file as recovery material.
- Browser edits are journaled by mutation ID before transmission. The client sends field changes keyed by existing player IDs and round, board and participant IDs. An explicitly created tournament sends its initial document once.
- The Worker loads the current revision, checks guarded values and commits compatible changes. It uses the original cloud tournament ID and existing D1 revision chain. A D1 batch writes the new revision, receipt and current pointer together. An acknowledgement lost after that batch is recovered by retrying the same mutation ID. A failed compare-and-swap can leave an unreferenced immutable B2 object. It cannot change the active revision.
- Changes to different boards and registrations with different identities can commit concurrently. The server checks identities and assigns an unused number to a new registration if necessary. A change to pairing structure checks the roster and scores the organizer used. Incompatible edits stay available under **Download browser recovery drafts**. The download includes earlier browser recovery copies when available.
- Private API calls use network-only reads and the account fence. The installed shell caches public assets. Private confirmed snapshots live in account-scoped IndexedDB and pending operations in the account-scoped browser journal. Storage errors are visible. A new offline session still needs a previously authenticated browser workspace to access a cached tournament.
- Public Hub and Chess-Results publication wait for the private revision before sending and record receipts automatically. Existing protocol, data formats and TNRs are carried forward. The organizer must initiate publication.
- Native Windows snapshot routes and checked-in frozen sync contracts retain their existing purpose. The generated organizer page no longer initializes the Desktop reconciliation UI or workflow.

## Karlovo roster protection

The public reference for TNR 1560723 reported 42 players, 21 rated and 21 unrated, with a last update of 7 December 2026 at 15:44:48. The actual private roster, revisions and device recovery copies were outside the authorized synthetic-only run. The public reference does not include all fields needed to recover an entry. [Chess-Results starting list](https://s2.chess-results.com/tnr1560723.aspx?lan=1&SNode=S0)

1. While authenticated as the owner, identify the existing U18 private tournament by its cloud ID and TNR. Export the entire revision inventory and download every revision and the current snapshot before cutover. Verify the exported revision numbers and bytes against the inventory and keep a protected copy outside the browser. Download recovery copies from each device separately. Avoid any archive, restore, registration or publication during the audit.
2. Build a local reference JSON object with `tnr` and `players`, where each row has `name`, `fideId`, `fed` and `rating`. Compare it using `node scripts/audit-private-roster.mjs reference.json private-head.json`. Store the output privately. It lists missing rows, ambiguous identity matches, duplicates, field discrepancies and unmatched private IDs. Verify name matches manually. Investigate unmatched private rows as potential later registrations.
3. For each verified missing registration, prefer the existing internal player ID and richer record from the private history or a browser recovery copy. Verify birth date, rating, federation, attendance and other private fields against that source. Review an additions-only preview against the most recent cloud revision. Preserve unresolved records for owner review. Keep the tournament ID, publication TNR and original roster IDs. Run the comparison again after any separately authorized recovery.
4. The dry run in `tests/cloud/web-workspace-mutations.test.mjs` uses 42 invented players. It checks a missing registration, an ambiguous duplicate, a rating discrepancy and a newer private registration. A separate local comparison used the 42 public reference rows against a simulated private roster and identified the one deliberately missing row and one deliberately added later registration.

## Synthetic acceptance evidence

- Generated `/app/` on Chromium 156 used separate desktop and mobile-sized browser contexts. Automatic registration in both directions, a stale cached revision, simultaneous registrations and distinct board results, a same-board recovery draft, offline replay, a lost write acknowledgement and reopening with a journal all passed.
- A service-worker update and reload preserved the workspace. Intercepted Chess-Results Test-mode requests verified the private checkpoint, receipt and TNR reuse. No request reached Chess-Results. Synthetic Google sign-out, sign-in and account isolation passed.
- Architecture 34/34, pairing parity 11/11, transactions 14/14, finalization 30/30, tie-breaks 40/40, checker 13/13, TRF, FIDE, browser export, Companion and frozen compatibility checks passed. The Worker harness ran real SQLite batches with isolated object storage and covered concurrent writes, lost acknowledgement and transaction rollback.
- This evidence covers synthetic browser and storage behavior. Physical Android, Chrome and Safari account acceptance, an installed-device PWA and Cloudflare's deployed D1/B2 configuration remain release gates.

## Production gate

Use an isolated Hub deployment for authenticated fixture work. Verify the actual installed Worker source and active deployment ID before staging the patch. The checked-in transformer was syntax-checked against the Web Full Hub source at `f720679652a429a343a4663c5efd06b55c9b6ec4`. Production Cloudflare source access and staging credentials were unavailable for the synthetic-only run.

After the roster backup and authenticated acceptance gate:

1. Back up the current Worker module, active deployment metadata, D1 and B2 revision objects. Compare the ID and source with the staged baseline. Apply `workers/hub-api/migrations/0002_web_mutation_receipts.sql` to the verified D1 binding.
2. Run `python scripts/patch-web-workspace-mutations.py worker.js` on the verified Worker module. Verify the patch with syntax, fixture and deployed staging checks. Enable the production Worker first, then verify the capability endpoint and private-response cache controls. The compatibility fence prevents an old browser that supplies the Google account fence from uploading an entire snapshot. Its old browser recovery stores survive the update.
3. Dispatch **Deploy Public Website** on the accepted main commit with `deploy_accepted_workspace` enabled. The workflow verifies the Worker contract before changing public assets. Record Worker version, source commit, generated workspace build ID in `/app/sw.js` and served asset hashes.
4. Record real Android Chrome, desktop Chrome, macOS Safari, iOS Safari and installed PWA evidence, including authenticated tests using two separate isolated Google accounts. Keep any official Chess-Results publication test in Test mode with a disposable event. Keep the live Karlovo event outside publication testing.
