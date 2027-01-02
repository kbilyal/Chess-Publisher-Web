# Next Task — TRF Full Parity (Integration Gate G)

## Mobile Hub header (2027-01-02)

Keep the wordmark visible before and after the theme button mounts. Check narrow Safari screens when changing account controls.

## Public site themes (2027-01-02)

Keep the light and dark browser checks for new public pages. Verify contrast, control states and wrapping with representative tournament data.

## Hub shortcuts (2027-01-02)

Check the Hub header against the release manifest after version changes. Keep the tournament controls and results clear.

## Public release workflow (2027-01-02)

Keep the anonymous release check and Chromium workflow enabled for deployment. Review [the public release guide](docs/PUBLIC_MACOS_RELEASE.md) for subsequent versions.

## Tournament Hub homepage (2027-01-02)

For future changes, verify mobile navigation, /download, /app/ and shared tournament links in the public-site browser suite and after deployment.

## Team Tournament Hub verification

Verify the team Worker candidate through the Hub workflow, including exact live bundle and binding checks. Run an authenticated publish with a disposable event and compare the public team page, standings and match results. Use the existing Worker rollback if deployment verification fails.

## macOS 1.3.6 (Build 27) preview (2027-01-02)

Check the Hub, /download and both manuals against the public macos-v1.3.6-b27 assets after deployment. Preserve preview signing disclosures, existing tournament behavior and the independent Sparkle feed.

## Public tournament mobile information acceptance

Complete the real iPhone Safari appearance and viewport checks from 320 to 430 px against the pending public-site candidate. Verify the public release gate for the exact candidate before deploying. Confirm the new stylesheet cache key and check the Krumovgrad detail page after deployment.

## macOS 1.3.5 (Build 21) preview (2026-12-30)

Verify the live homepage and manuals against GitHub release `macos-v1.3.5-b21` (`50.1 MiB`, SHA-256 `79462b234ba820ea4fbc8fa643dae3b3b6fd3838e1bcc1046c9b666779bc1184`) after `Deploy Public Website` succeeds. Keep Sparkle distribution separate from the preview download. Protected SYNC, Worker, and `production-web` hashes remain unchanged.

## Compact public player performance inspector (2026-12-30)

Run existing clean PR website and Cloud gates, verify desktop inspector compactness with full round history and retain the existing mobile layout. Confirm deployment cache version and unchanged JS. No native release or tournament changes required.

## macOS 1.3.4 (Build 20) preview (2026-12-30)

Verify the live homepage and manuals against GitHub release `macos-v1.3.4-b20` (`50.1 MiB`, SHA-256 `c5fd94af5e568a3704ccf29b7d3fb15e70dd59cf0ae4f6a84c36519479311caa`) after `Deploy Public Website` succeeds. Keep Sparkle distribution separate from the preview download. Protected SYNC, Worker, and `production-web` hashes remain unchanged.

## Public Hub scanability and touch refinement (2026-12-30)

Require the existing clean PR Cloud and website gates, including the added semantic colour, 44px target, balanced navigation, no-overflow and reduced-motion checks across the existing responsive viewport set. Verify production CSS/cache version and script identity, and visually inspect the live directory/detail at phone and desktop sizes. If the redesign obscures information or causes overlap, fix or restore the previous CSS only. Native macOS and all authoritative publication logic are unchanged.

## macOS 1.3.3 (Build 19) preview (2026-12-30)

Verify the live homepage and manuals against GitHub release `macos-v1.3.3-b19` (`50.1 MiB`, SHA-256 `1a1f214011cd3b93e67e4c043472d5df58044679c61b70c369e80382a6e8a93a`) after `Deploy Public Website` succeeds. Keep Sparkle distribution separate from the preview download. Protected SYNC, Worker, and `production-web` hashes remain unchanged.

## Public Hub icon-palette accents (2026-12-30)

Run the existing PR browser/Workspace gates, then verify the cache-versioned CSS and the unchanged scripts on live desktop/mobile directory and detail views. Roll back by restoring the prior verified CSS/cache key if needed. No native release or tournament-data mutation is required.


## Publication accuracy follow-up (2026-12-30)

Validate the public-only follow-up on an isolated PR and merge only after the required CI checks pass. Confirm the new cache-versioned scripts after deployment and verify the full World Rapid (13/13) and historical Kardzhali (0/7 actual published) read-only pages. Browser regressions include no published rounds, incomplete results, complete standings, mobile and desktop. Keep the existing design, macOS distribution and shared publishing data untouched. Real Web/macOS disposable publishing and physical Safari validation remain separate acceptance work; do not modify real tournament records to test display.

## macOS 1.3.2 (Build 18) preview & Public Hub schedule/Officials/Pin Board deployment check (2026-12-29)

After pushing to `main` and confirming `Deploy Public Website` succeeds:
1. Verify the live homepage and manuals against GitHub release `macos-v1.3.2-b18` (`50.3 MiB`, SHA-256 `fd7c8e917781a4b13c1740c3f39a72505d6abde1b35dc879535b76491d2579dd`). Keep Sparkle distribution separate from the preview download.
2. Republish `fide-world-rapid-championship-2026-425b5ab0` from ChessPublisher for macOS `1.3.2 (Build 18)` (so the live snapshot contains wall-clock round schedules, `deputyArbiter`, `arbiter`, and optional Pin Board) and verify live rendering on desktop and mobile. Protected SYNC, Worker, and `production-web` hashes remain unchanged.

## macOS 1.3.1 (Build 17) preview (2026-12-29)

Verify the live homepage and manuals against GitHub release `macos-v1.3.1-b17` after deployment. Keep Sparkle distribution separate from the preview download.

## Public website refresh for macOS 1.3.0 (Build 16) preview (2026-12-29)

Confirm `Deploy Public Website` succeeds on `main` and that live `https://chess-publisher.org/` and `https://chess-publisher.org/macos-user-manual.html` serve the `macos-v1.3.0-b16` DMG link (`49.2 MiB`), SHA-256 checksum, and release notes cleanly. This public-site release metadata update does not close any Web integration gate.

## Shared publishing tab, public player performance and homepage (2026-12-29)

Complete public-site CI and live asset verification for the combined publishing tab, mobile player history and homepage. Check real iPhone Safari and real Google two-account publishing in staging before making any account isolation claim. Roll back by restoring the previous successful site's public assets and reverting the release; the live-source materializer means revert alone does not undo patched JS. Do not alter legacy authority or publish mutations on real tournaments during visual verification.

## Compact public tournament detail views (2026-12-29)

Complete public-site CI, verify versioned CSS/JS and public navigation on the live site, and compare unchanged organizer workspace assets. Check physical iPhone Safari when available. If layout regresses, restore the previous successful site's asset bundle (tournaments.js/html and hub-enhancements.js/css) and revert the patch commit; reverting the code alone does not undo a patch already materialized from production. Continue the separate real Google two-account isolation gate without modifying or migrating legacy ownership in this UI batch.

## Compact public Tournament Hub (2026-12-29)

Complete public-site CI and verify the live compact list, filter and detail navigation, unchanged workspace assets and account sign-in guidance. Roll back by reverting the release commit if the new public layout or existing routes regress. This visual/copy-only release excludes the Worker test and any auth/credential changes. Separately complete real Google accounts A/B staging isolation and Worker source mapping before a backend/account security release; preserve legacy credentials until ownership migration is verified. Native macOS identity corrections require Xcode tests and account-scoped handling of existing local files.

## Mac-first public website (2026-12-28)

Verify the homepage, contact page, app icon and existing Web Portal and Tournament Hub routes on the deployed Cloudflare version. Keep Mac release metadata aligned with the published preview and retain the marketing browser check in the public deployment workflow.

## Public website Tournament Hub header & macOS 1.3.0 (Build 15) refresh (2026-12-28)

Confirm the deployed `chess-publisher.org` homepage shows the Tournament Hub header button and macOS 1.3.0 (Build 15) preview DMG (`macos-v1.3.0-b15`) and that `/tournaments` renders the new ChessPublisher Hub header cleanly on desktop and mobile. This public-site update does not close any Web integration gate.

## Official chess club attribution (2026-12-28)

Verify the club attribution appears exactly once on the deployed homepage and that existing public portal and download links are preserved. Publish a domain email only after successful routing verification. No Web integration gate is closed by this content-only update.

## macOS public release center (2026-12-28)

Keep the Apple Silicon announcement, accurate availability status, Web portal, Windows downloads and public arbiter feedback links intact. Update the Mac release center and homepage only after a real ARM64 DMG is verified; do not imply FIDE approval. This content-only update does not close any Web integration gate.

Keep Files menu checks in the desktop and phone browser regression. Continue registration performance and cross-device verification below.

## Spreadsheet registration and reusable presets (2026-12-26)

Verify real organizer cross-device saves after deployment, profile large roster undo and keep tests/arbiter plus CP_ARBITER_SIM and CP_ARBITER_SCALE in release checks. Continue the existing TRF and tournament parity work.

## Historical result corrections on Web (2026-12-26)

Keep the [correction regression modes](docs/HISTORICAL-CORRECTIONS.md) in release checks. Follow up on browser restart, mixed withdrawal and re-entry scenarios, and the timing-sensitive manual-order save-count fixture. Verify rating acceptance separately with authorized submissions.

## Mac organizer sign-in (2026-12-22)

Verify the deployed /app/mac-sign-in route and the Mac system browser with an organizer account. Check cancellation, the Keychain entry, tournament list and local sign-out. No live credentials are needed in CI.

## Gacrux 1.12.66 release checks (2026-12-21)

Preserve the Dutch and non-Dutch BBP fixtures, final TRF column checks, isolated CP-TB-2026-01 checker and individual Dutch boundary. Verify the generated and live browser bundle, both Worker endpoints and Companion metadata against the [release baseline](PRODUCTION_PARITY.md). The protected exception applies to this reviewed PR only.

## Safari/WebKit printing & export dialog ergonomics post-deploy check (2026-12-20)

- Keep `npm run test:safari` (8/8) and the `#cpPdfDialog` layout (`1440×900`, `1024×700`, visible error banner, static preview `<th>`), `Save HTML`, `beforeprint`, and Safari inline-print checks in `deploy/public-site/desktop-web/pdf-export-smoke.mjs` passing.
- Spot-check on real macOS Safari and iOS/iPadOS Safari (including Home Screen PWA mode): confirm **Print / Save PDF** sits cleanly in the pinned footer with no horizontal scrollbar, no sticky header overlap, working **Cmd+P** and **Save HTML**, IDB recovery after backgrounding, Chess-Results popups, clipboard copy fallbacks, iOS Files `.trf`/`.tunx` selection, and no involuntary form zoom.

## Standings, special prizes & Safari PDF post-deploy check (2026-12-20)

- Keep `npm run test:standings-export` (6/6), the half-point/ASCII-decimal/chunking/tied-8/Safari-fallback checks in `deploy/public-site/desktop-web/pdf-export-smoke.mjs`, and the `=` shared-rank assertions in `tests/tiebreak-audit/golden.mjs` and `simulate.mjs`.
- Spot-check Save-as-PDF on physical macOS Safari and iOS/iPadOS Safari against the live `/app/` workspace after deployment, confirming no crashes, clean dialog restore, exact `0.5..6.5` half-point scores, ASCII `.` tie-breaks, explicit `=` shared ranks, and full tied cutoff listings in Special Prizes.

## Private Cloud deletion (2026-12-21)

Keep the isolated deletion and recovery fixture in the generated workspace smoke and the identity checks in tests/ui/web-storage-outage-backoff.test.mjs. Use disposable data only. Check the pending guest list, grant rotation, changed scores, active record guard and visible confirmation button on short PC screens. Preserve default cancellation, explicit confirmation without typing, optional backup, revision checks and separate public and private actions.

## Higher youth prizes (2026-12-20)

Preserve the opt-in U14/U16/U18 ranking fixture and its independent limits in the Web export smoke. Keep the youngest qualifying label on individual lists when a player appears in multiple prize groups. Check both cutoff modes when changing youth eligibility.

## Standings parity follow-up (2026-12-20)

Keep the numeric place, partial resolution, multi-group preview, stale result and rollback fixtures in `npm run test:tiebreak:audit:browser`. Run with the generated organizer workspace at desktop and mobile widths. Preserve shared places and recorded orders during Gate G export-through-round work. Verify the selected group after saving and reopening a staging tournament before release.

## Web follow-up (2026-12-19)

Preserve the two-tournament conflict checks in tests/ui/web-storage-outage-backoff.test.mjs and the cutoff fixtures in deploy/public-site/desktop-web/pdf-export-smoke.mjs. Retain the server deadline, bye codes, result boxes and results-only portal checks when updating the generated workspace. Verify conflict routing with two signed-in sessions on staging.

## Tie-break audit candidate acceptance (2026-12-10)

Review the [FIDE audit report](docs/TIEBREAK-AUDIT-2026-12-10.md) and its reproducible checker fixture. The 500-player browser scenario passed locally in Chromium on 2026-12-20. Native Windows and Safari acceptance remain unverified. The draft candidate does not change release or deployment status.

Keep the Web Chess-Results regression that republishes on the original TNR after rating changes and round reset, including a TNR saved only in Tournament Setup and an older detached link.

Keep the Web player update checks for personal-field subsets, frozen preview values, date-effective K-Factor, verified zero handling, and rollback after a failed save.

Keep the Web FIDE review check for selected Effective Rapid updates, the Standard fallback, official-only updates, and persistence of the Starting List rating after reload.

Keep the two-session automatic Web sync check for the default-on switch, setup field edits saved before blur, offline save and reconnect, live delivery with a focused FIDE search or unfinished registration, and metadata-only checks when the revision is unchanged. Check that hiding or closing a paused tab preserves the last saved checkpoint.

Keep the public Web cache-header and asset-hash checks. On a browser reload with AutoSave & Sync paused, verify that a newer Cloud roster is downloaded and conflicting local edits remain available for review.

Keep the cached Web tournament checks for resuming a tab that went into the background during startup and reconnecting a tab after going offline. Both paths must retrieve the newer Cloud revision with uploads paused.

Keep the delayed Web reload check for a newer Cloud roster. Automatic reception must reuse the confirmed snapshot, preserve assigned Starting List numbers, and avoid sending stale browser defaults back to Cloud.

Keep the desktop and mobile session registration checks in both directions. A visible paused receiver must apply confirmed changes with an idle setup field focused, keep its selection, and protect actual drafts. Verify that the first registration revision already includes its Starting List numbers.

Keep the public Web publication regression for an explicit Publish while autosave is paused, an unconfirmed private Cloud save, the same roster on both services, and publication receipt recovery. Verify that an active and a new session open the confirmed Cloud revision.

Keep the two-device registration check with a delayed IndexedDB checkpoint for the previously confirmed Cloud save. Both registrations must reach Cloud and appear in the second browser after reload. Incoming registrations with a missing number must preserve assigned numbers, and late entrants must leave existing boards and results intact.

Keep the two-device `/app/` regression for automatic refresh, older Cloud snapshot defaults, manual Pull Changes, and preservation of conflicting edits.

Keep the generated `/app/` check that saves a new registration while the previous autosave reply is lost. Confirm that Web resumes from the exact stored revision and preserves both versions when another device made a different edit.

Keep the generated `/app/` checks for the newer browser recovery copy, an obsolete forced checkpoint, Cloud write confirmation and retry, and edits saved while a conflict review is open.

Keep the generated `/app/` regression that registers a player while a Cloud pull checks its fingerprints. It verifies that the registration survives, the next sync incorporates the independent Cloud edit, and a failed browser checkpoint preserves the previous sync base until a successful retry.

**Companion write confirmation candidate (2026-12-06).** The production baseline delivered board 1 to the main Web arbiter in the private `Companion Write Confirmation QA 2026-12-06` event. Verify the new build identity and submit board 2 of that synthetic event after deployment. Keep the Chromium coverage for an unconfirmed middle board, an unavailable follow-up read, and a retry that skips a score already saved in Cloud.

**Web-only Companion stability release (2026-12-05):** The owner paused Windows Desktop releases. The candidate passed the Chromium and Cloud regressions, the production guest role boundary, and the active SYNC Freeze Guard. An authenticated guest delivered two scores to the main Web arbiter in the isolated release QA tournament. Verify the deployed Companion build identity and repeat the Web guest result smoke on the isolated tournament after deployment.

When native Windows Desktop work resumes, verify Download Results and acknowledgement using an isolated tournament. The QA event used for the Web check recorded two submissions awaiting Desktop acknowledgement.

The Cloud conflict banner fix is live at `60e6c6a`. The six workspace asset hashes match the released source. The [production parity matrix](PRODUCTION_PARITY.md) records the release evidence and the open Companion acceptance check.

Keep the Companion browser smoke for Web sign-in, continuation of an owned tournament and responsive navigation. It exercises Google session reuse and uses an isolated opener to check compatibility with older Organizer Token handoffs. Keep the separate fresh guest context coverage for homepage invitation routing, name-only entry, result submission, session reuse, and live arrival of new rounds with prior-round selection and draft preservation.

Keep the guest touch result-entry checks for phone and tablet layouts, legible board numbers, board search, the Missing filter, batch SYNC, and confirmation when changing or clearing a recorded score.

Keep the organizer Companion mobile browser coverage for setup section shortcuts, FIDE and manual registration, roster action sizes, and a scrollable player editor on short screens.

Keep browser tests for the shared AutoSave & Sync switch across the two hosts, account-specific preferences, local Save with automatic uploads paused, and resumed Cloud scheduling.

Keep the Files and Pairings icon check in the generated `/app/` browser smoke when updating the pinned workspace. It checks both menus at desktop and phone widths.

Keep the `/app/` browser checks for mobile menu clearance and exports when updating the pinned workspace. Pairings and Standings TXT previews must match the download and print output. Standings PDF must print the ranking shown in the shared preview.

Keep the Pairings browser smoke when updating the pinned workspace, including new-round synchronization during an in-flight Cloud autosave. It verifies the shared log styling, live readiness and result updates, and the resort action on the Pairings toolbar.

Keep the public `/app/` PDF export smoke when updating the pinned workspace. It exercises the registration and pairings toolbar actions, preview controls, the Arbiter sheet sign-off, and single-page and multipage A4 printing on the generated workspace.

Keep the public /app/ FIDE cache smoke in the site build when updating the pinned workspace. It covers complete activation, rollback, search and browser reload.

Keep exact FIDE ID coverage for a fresh Web browser and for Companion, including exact local matches, directory fallback, mismatched IDs, and delayed prefix results.

Keep startup and Files → New Tournament on the same public /app/ chooser, with native pairing-system radios and visible keyboard focus on the format row, when updating the pinned workspace source.

The public /app/ build includes Fast Classical eligibility checks in the rating export preflight. Keep the same desktop rules and TRF26 time-control encoding when updating the pinned workspace source.

The public /app/ shares the desktop rating export regression. FIDE Rating Server acceptance remains a separate federation submission check.

The public homepage navigation now has a deployment check for the WEB Companion and Tournaments labels without BETA badges.

The full public Web workspace and Web Companion now share the official Chess-Results Worker. The official Test acceptance completed for TNR 1548947, including create, publish, update, Admin and Upload Data. The release runbook records production CreatorID assignments and verified legacy enrollment requirements.

For the automatic CreatorID candidate, verify two authorized accounts without configured CreatorIDs against disposable Chess-Results test tournaments before production acceptance. Confirm that retry preserves each TNR and that account-scoped ownership checks still reject the other organizer.

Creator XML examples have been reviewed and their required non-pairing and PAB mappings are covered by the Chess-Results publication contract test.

The public Web startup screen is Organizer-Token-only; the `Continue without Cloud` bypass was removed without changing installed/Desktop local workflows.

Gate K (Player Registration & Starting List Parity) is closed and verified with 12/12 dedicated regression tests passing (`npm run test:player-parity`) and full UI integration in `PlayersTab.tsx` and `RequestedByesModal.tsx`.

Most recent accepted batch: beta.7 Web Start Page + Simplified Online & Cloud tab + Always-Synced Tournament List, followed by browser FIDE import and explicit Browser-only access for users without a provisioned Organizer Token. The subsequent production persistence/cloud-sync repair removes autosave revision feedback loops, prevents metadata-only save recursion, and requires a remote reconciliation before Sync Now or automatic backup can report success. Production Pages deployment and artifact checks pass; authenticated Organizer Token behavior and self-service account provisioning remain open backend acceptance work. This does not change the next roadmap task below.

The next roadmap item is **Integration Gate G: TRF Full Parity**.

## Objective
Close the functional parity and compliance gaps for Tournament Report File (TRF) generation, validation, export, and import against FIDE TRF16 and TRF26 standards and Chess-Publisher v1.05.00 Stable desktop baseline.

## Target Areas
1. **TRF Format Dual-Standard Support (TRF16 & TRF26)**:
   - Full TRF16 (1998/2004 80-column standard) specification export.
   - Full TRF26 (2020+ modern 130-column standard) specification export.
   - Starting List TRF export mode (Round 0 / Initial Roster).

2. **Export-through-round (Intermediate Export)**:
   - Ability to export TRF through an arbitrary completed round `R` (e.g. Round 1, Round 2, ... N), correctly calculating scores, results, and opponents up to round `R` only.

3. **FIDE TRF Data Semantics & Encoding**:
   - Forfeits: `1F-0F` encoded as `+` for winner, `-` for loser.
   - Pairing Allocated Bye (PAB): encoded as `U` or pairing-allocated bye code.
   - Requested Half-Point Bye: encoded as `H`.
   - Requested Zero-Point Bye: encoded as `Z`.
   - Partial Birth Dates: FIDE standard `YYYY/00/00` or `YYYY/MM/00` when exact date is unknown.
   - Club, Federation, FIDE ID, National ID, and FIDE title strict column positioning.

4. **Strict TRF Import Validation & Conflict Resolution**:
   - TRF line validator checking column alignment, field lengths, and record types (012 header, 001 player lines, 132/134/142 config).
   - Detection of conflicts (rating discrepancy, player count mismatch, pairing inconsistencies) during import with transaction preview/rollback.

5. **Regression Verification**:
   - Dedicated test suite `npm run test:trf` verifying all export modes, round limits, character alignments, bye encodings, and import idempotency.

## Invariants
- TRF outputs must be verified by `bbpPairings --check` and standard FIDE TRF parsers.
- No truncated or misaligned columns in exported files.
- Export-through-round `R` must never leak pairings or results from rounds `> R`.

## UI candidate acceptance (2026-09-06)
Before merging the brand overhaul candidate, visually check the real canonical shell at 390px, 768px and 1440px, including 200% zoom; all tabs, action groups, nested dialogs, font controls, menu flyouts, minimize/restore/close/reopen, token sign-in and My Cloud. Confirm long tables scroll locally and all controls remain reachable. Use a test tournament for Save/Pull/Sync/publish workflows. Do not infer visual acceptance from the byte-preservation test.

This UI batch does not close or replace the TRF roadmap above.
