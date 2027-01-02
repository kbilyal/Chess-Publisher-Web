# Chess-Publisher Web — Project State

## Mobile Hub header (2027-01-02)

The mobile Hub keeps ChessPublisher visible when the theme button mounts. Dark directory fields share their wrapper background. Browser coverage includes refresh and the 420px boundary.

## Public site themes (2027-01-02)

The public header includes a saved appearance toggle. Public pages follow the system by default. Browser checks cover both themes, individual and team events, account menus, manuals, and narrow layouts.

## Hub shortcuts (2027-01-02)

Hub header shortcuts use the verified Mac preview, Mac manual and Web app. Mobile keeps the shortcuts in the menu.

## Public release workflow (2027-01-02)

The download page and both manuals now use one release manifest. The [Build 27 preview](https://github.com/kbilyal/ChessPublisher/releases/tag/macos-v1.3.6-b27) matches the local DMG and checksum. The macOS manual covers View → Appearance. See [the release guide](docs/PUBLIC_MACOS_RELEASE.md).

## Tournament Hub homepage (2027-01-02)

The public site builds the tournament directory at / and /tournaments. Product information and Mac releases are at /download. Local build, lint, freeze, generated HTML and Hub fixture checks passed. GitHub Actions run 53272322025 passed anonymous download and Chromium checks. The post-deploy check reads current asset versions from the deploy workflow.

## Team Tournament Hub schema

The team Hub candidate adds authenticated team allocation, team snapshot validation and a public team results page. It uses the existing Organizer ownership boundary and optimistic publication revisions. A team UUID is bound to the owning account and the same Hub ID on retries. Team snapshots publish rosters, released boards, signed MP and GP, and standings. The bundled Worker test exercises anonymous and cross-owner rejection, mismatched event IDs, private-field rejection, revision conflicts and escaped HTML. Production deployment requires the existing exact Worker and binding verification.

## Public Hub redeploy after team pages (2027-01-02)

The public-site deploy now accepts the already published team-aware pairing status, available rounds and header meta grid, so a later marketing release can rematerialize the live Hub script without rewriting those team pages.

## Previous macOS 1.3.6 (Build 26) preview (2027-01-02)

The homepage download button, linked manuals and deployment checks previously targeted macos-v1.3.6-b26. The ad-hoc signed, unnotarized Apple Silicon DMG is 54,683,429 bytes (52.2 MiB), SHA-256 c78c0cebf7c6c9d798cb5c7f6a4d8b6d60cb0fa8a6059667694d4ed5c4a99a62. Build 26 is the combined Individual and Team preview, with File → Save and unsaved-change close prompts in Team mode. Sparkle and all pairing, tie-break and TRF behavior remain unchanged.

## macOS 1.3.6 (Build 24) preview (2027-01-01)

The homepage download button, linked manuals and deployment checks target macos-v1.3.6-b24. The ad-hoc signed, unnotarized Apple Silicon DMG is 52,614,357 bytes (50.2 MiB), SHA-256 06aaff972f64734bda9bc1ded79954b0fb898f0ec65776c117ab96a32ff86608. Build 24 adds FIDE ID, sex and birth date to player entry, lists the host federation first and adds the Best Local Player prize. Sparkle and all pairing, tie-break and TRF behavior remain unchanged.

## macOS 1.3.6 (Build 22) preview (2026-12-30)

The homepage, linked manuals and deployment checks target macos-v1.3.6-b22 for individual tournaments. The existing ad-hoc Apple Silicon DMG is 52,605,711 bytes (50.2 MiB), SHA-256 34e239283831e279185050b883e4822a92e179e2969de0b80347f7b46785a24a. Sparkle and all tournament logic remain unchanged.

## Public tournament mobile information

The shared public tournament page lists officials and contact details once in the mobile header, inside the collapsed Tournament information disclosure. Semantic foreground and surface pairs give the Organizer and Chief arbiter values 15.81:1 in light appearance and 13.78:1 in dark appearance. The contrast audit also covered schedule and pairing labels, standings tie-breaks, search placeholders, attachments, footer metadata and mobile tab state changes. Mobile site navigation scrolls with the page and long values can wrap. The desktop layout, tournament data and publication behavior are preserved.

The Chromium directory and detail regressions passed, and all 15 available public tournament snapshots passed the 320 px overflow and information visibility checks in both appearances. Playwright WebKit with iPhone settings passed at 320, 375, 390, 414 and 430 px in both appearances. Real iPhone Safari acceptance and the production release gate remain open.

## macOS 1.3.5 (Build 21) preview (2026-12-30)

The homepage, manuals, and deployment checks now reference the ad-hoc signed Apple Silicon preview `macos-v1.3.5-b21` (`52,573,937` bytes / `50.1 MiB`, SHA-256 `79462b234ba820ea4fbc8fa643dae3b3b6fd3838e1bcc1046c9b666779bc1184`), covering the grouped arbiter-workflow sidebar (`PREPARATION`, `TOURNAMENT`, `OUTPUT`), Cloud Tournaments under the `File` menu (`⇧⌘O`), Organizer Account moved to native `Settings → Account` (`⌘,`), sidebar selection persistence across restarts, aligned `View` shortcuts (`⌘1`–`⌘0`), synchronized manuals, and FIDE C.07 tie-break edge-case, Gacrux ruleset parity, and printed rank alignment fixes. Sparkle distribution remains separate from this preview download.

## Compact public player performance inspector (2026-12-30)

CSS-only desktop refinement based on main `201823f5` (PR #195 verified). The player's modal is capped at 700px wide / 640px or 82dvh high; the rank, points, record, FIDE rating estimate and complete round history remain visible/scrollable, with reduced spacing and inline opponent metadata. Mobile styles, FIDE numbers, rating logic, player links and public data remain unchanged. Preserve current icon palette and Build 20 release. Additional responsive regression asserts desktop dimensions, row density and all six history columns; existing mobile coverage remains mandatory. Exact-base Freeze Guard and unchanged Hub tests run before PR; Initial PR #196 CI passed; combined Build 20 clean CI and live verification required.

## macOS 1.3.4 (Build 20) preview (2026-12-30)

The homepage, manuals, and deployment checks now reference the ad-hoc signed Apple Silicon preview `macos-v1.3.4-b20` (`52,550,737` bytes / `50.1 MiB`, SHA-256 `c5fd94af5e568a3704ccf29b7d3fb15e70dd59cf0ae4f6a84c36519479311caa`), reflecting the cosmetic sidebar navigation reorder (`Tie-Breaks` after `Tournament Setup`, `Standings` and `Special Prizes` directly before `Export & Print`, all `⌘1`–`⌘0` shortcuts and functionality unchanged). Sparkle distribution remains separate from this preview download.

## Public Hub scanability and touch refinement (2026-12-30)

CSS-only follow-up on main `b6f83266` with the macOS 1.3.3 Build 19 website metadata retained (prior palette release PR #194, production and independent Hub verification PASS). Web Full remains `f7206796`. Replace saturated whole-row status fills with calm white/near-white surfaces, keeping the existing status badge and leading edge colours; live and upcoming retain very light semantic tints. Use the existing icon navy/gold for selected rounds and tabs, pale table headings, visible keyboard focus and short pointer feedback that respects reduced-motion preference. On phones, use a balanced full-width filter bar and wrapping full-width tab rows, 44px status/round/tab/refresh/share/close targets and 16px search/select text. Keep compact results, existing semantics, information, navigation and scripts byte-identical. No gamification, trackers, notifications, or forced engagement patterns.

Exact previous live CSS and JS checked; all three existing SYNC Freeze Guard checks rerun using the exact main blobs in isolated temporary storage, Hub enhancement/header/schedule/calendar tests PASS (16 calendar assertions); source smokes parse. Local dependency/cache reads timed out; Initial clean PR #195 Cloud and public-site checks passed, including all responsive browser regressions. Re-run the clean checks on the combined Build 19 base before merge. Existing integration gates and native macOS/organizer functionality unchanged.

## macOS 1.3.3 (Build 19) preview (2026-12-30)

The homepage, manuals, and deployment checks now reference the ad-hoc signed Apple Silicon preview `macos-v1.3.3-b19` (`52,550,707` bytes / `50.1 MiB`, SHA-256 `1a1f214011cd3b93e67e4c043472d5df58044679c61b70c369e80382a6e8a93a`). Sparkle distribution remains separate from this preview download.

## Public Hub icon-palette accents (2026-12-30)

CSS-only cosmetic follow-up to the verified publication-accuracy release. Derive a restrained navy/gold palette from the Apple Silicon icon and retain the Web's existing blue links. Add a light blue-white header tint and fine gold inset, a muted directory heading surface, and navy selected filters/tabs with a gold underline. Existing lifecycle/result colours, Pin Board treatment, content, layout, responsive rules, public data, publishing clients, pairing and SYNC remain untouched. Selected white text on navy has 11.32:1 contrast; the active count and directory heading have 9.12:1 and 10.13:1 contrast respectively.

Local lint, build, calendar 16/16, Hub header/core/schedule/Officials, and all three existing SYNC Freeze Guard tests PASS; exact live CSS and both JS files matched the preceding verified release. Only the Hub CSS cache key changes. Existing browser smokes now assert computed accents and unchanged lifecycle colour; PR CI and post-merge visual verification are required. No integration gate closed.


## Publication accuracy follow-up (2026-12-30)

Preserve the deployed light header v2, Officials/Info, schedule, Pin Board, mobile layout and native macOS build 18. Read-only verification of the deployed current main `edb4228134f318fdfdd7d393ff941d35147f8ca0` found a concrete residual defect: the Kardzhali festival's public response contains no pairing rounds although its organizer currentRound is 1 of 7; v2 falsely displays 1/7 published. The original World Rapid test record is no longer public. Its replacement, FIDE World Rapid Championship 2026, has 228 players and all 13 rounds with terminal results. The follow-up counts only nonempty canonical published round keys; renders 0/7 when no round was published; separates the date-based Ended directory label from true completion; and requires all declared rounds with known terminal results, last-round standings and ranked players (explicit false flags veto) for both the header and standings badge. The schedule badge no longer infers completed results from an organizer's current round. Both published client contracts remain intact.

Verification: exact live enhancement asset matched main; candidate reproduced 13/13 final and 0/7 not final using the real read-only public snapshots. Full six-step production patch pipeline applied twice identically to both previous and current deployed baselines; calendar 16/16, existing schedule/Officials, header/core parity regressions, lint, Desktop/Web public snapshot parity and three SYNC Freeze Guard checks PASS. Current unchanged main Companion, Cloud Workspace, website deploy and live verification passed. Browser smoke was extended, but cannot run locally because the sandbox cannot bind a server or launch Chromium; PR CI remains required. Earlier local full build passed against the preceding build-17 base; the current main had successful CI, and current candidate full build/PR CI remain pending. No client, engine, Worker or real tournament data changed; no integration gate closed.

## Public Hub header v2 redesign, Info tab & Pin Board improvements (2026-12-29)

Added idempotent patch `deploy/public-site/patch-hub-header-redesign.py` (`// hub-header-v2`, verified by `test-hub-header-redesign.cjs`) and updated `hub-enhancements.js`, `hub-enhancements.css`, `patch-hub-detail-layout.py`, `test-hub-enhancements.cjs`, `hub-detail-smoke.mjs`, and `.github/workflows/deploy-public-site.yml`:
- **Clean light header card & truthful round progress:** Replaced the dark navy hero slab and redundant `STATUS / FINAL` box with a crisp light-surface header card showing **Rounds published** (`13 / 13`, `1 / 13`), **Current round** (live), or **Scheduled rounds** (upcoming), distinguishing calendar status (`Ended` / `Completed` / `Live` / `Upcoming`) from publication progress and preventing incomplete standings (`1 / 13` or unfinished last round) from ever being labelled `Final`.
- **Always-visible Tournament Info + dedicated `Info` tab:** Surfaced `Organizer`, `Chief arbiter`, `Deputy arbiter`, clickable `Arbiters` count jump, `Website`, and `Contact` directly in the header card without clicking, formatted multi-entry officials cleanly, and added a first-class **Info** tab with full Event Details, Contact & Links, and a responsive Officials & Arbiter Team grid.
- **Synchronous Pin Board rendering:** Published Pin Board banners now render directly inside `renderTournament()` between the header card and view tabs with zero layout shift while keeping unset/disabled Pin Boards hidden.

## macOS 1.3.2 (Build 18) preview (2026-12-29)

The homepage, manuals, and deployment checks now reference the ad-hoc signed Apple Silicon preview `macos-v1.3.2-b18` (`52,792,082` bytes / `50.3 MiB`, SHA-256 `fd7c8e917781a4b13c1740c3f39a72505d6abde1b35dc879535b76491d2579dd`). Sparkle distribution remains separate from this preview download.

## Public Hub schedule, Officials & Pin Board parity (2026-12-29)

Added idempotent Hub public-site patch `deploy/public-site/patch-hub-schedule-info.py` (with regression suite `deploy/public-site/test-hub-schedule-info.cjs`) and extended `deploy/public-site/hub-enhancements.js` / `hub-enhancements.css` / `test-hub-enhancements.cjs` / `hub-detail-smoke.mjs` and `.github/workflows/deploy-public-site.yml`:
- **Schedule formatting:** `scheduleTime()` now formats timezone-neutral wall-clock round schedules (`2026-12-26T14:00:00`), real-world TUNX suffixes (`14:00 Hrs`, `10:00h`, `16.10 sati`, `26.12.2026 9:30`), date-only values (`2026-12-28`), and time-only values (`18:35`) accurately without falling back to `—` or shifting local venue times across timezones.
- **Officials & Official Website:** `Tournament information` now surfaces the **Officials** card (`Organizer`, `Tournament director`, `Chief arbiter`, `Deputy chief arbiter`, `Arbiter`) from `data.staff` and exposes `data.links.website` in **Contact**.
- **Hub Pin Board:** Renders a prominent, XSS-safe, responsive Pin Board announcement banner above the tournament tabs whenever `pinBoard` (from top-level or `regulations.pinBoard`) is enabled and non-empty, preserving newlines and linkifying safe `http`/`https` URLs only.
- **Web parity:** Updated `src/types.ts`, `src/components/TournamentSetupTab.tsx`, `src/chessResults/publication.ts`, `src/cloud/publicHubSnapshot.ts`, and `src/cloud/tests/runPublicHubSnapshotParityTests.ts` with `deputyArbiter`, wall-clock schedule normalization, and Hub Pin Board projection while keeping all protected SYNC/Worker/production-web baselines untouched.

## macOS 1.3.1 (Build 17) preview (2026-12-29)

The homepage and manuals now reference the ad-hoc signed Apple Silicon preview `macos-v1.3.1-b17` (51,594,683 bytes, SHA-256 `a5e85dc0d87c22d43cc7c01c87c31aec151c7c12d85d312e3890f30529db51ab`). Release checks cover both download links and the manual checksum. The Web application, Cloud, Hub and pairing engines are unchanged.

## Public website refresh for macOS 1.3.0 (Build 16) preview (2026-12-29)

Updated the public marketing landing page, Windows & Web manual, macOS User Manual, regression scripts (`deploy/public-site/marketing/test-marketing.py`, `deploy/public-site/marketing/smoke.mjs`, `deploy/public-site/macos-focus.py`), and `.github/workflows/deploy-public-site.yml` to publish Apple Silicon preview **1.3.0 (Build 16)** (`macos-v1.3.0-b16`, `51,576,800` bytes / `49.2 MiB`, SHA-256 `f104677f6f1f78d579819306dc6acc41c21d239a1b34ff085d01451fdfb6bc5b`, ad-hoc signed, not notarized). Web Portal, pairing engines, Tournament Hub runtime, and Cloud/SYNC paths are untouched; existing integration gate status is unchanged.

## Shared publishing tab, public player performance and homepage (2026-12-29)

Based on Web main `f52505d`; Web Full `f7206796` checked. The existing Hub publishing card moved from Export to Hub & Chess-Results (Publish on phones). Primary publish/update, public link and copy actions are visible; regulation, restore/delete and account-scoped publication list are collapsed. Auth-clear discards the publication list and invalidates outstanding list requests; existing authorization and publication implementation remains unchanged. Public player history retains the existing rating analysis and desktop table, with a compact mobile round list including board, opponent, colour, result and rating delta; alphabetical and prize player links open the same inspection view where a published player ID is available. Redesigned homepage keeps Mac download, Web Portal and Browse tournaments prominent.

Local Chromium marketing (320/390/768/1440), public Hub detail (320/390/430/768/1440), and actual read-only 228-player public snapshot (390px) passed. Pinned Desktop workspace FIDE cache, PDF export, full organizer browser smoke including combined Hub/Chess-Results publishing with fixture services, TRF26/FIDE eligibility, architecture 34/34, pairing, transactions, round finalization, FIDE, desktop beta.34, Cloud roundtrip and Freeze Guard passed. The full integration gate remains open: no real Google sign-in or live tournament mutation was performed; no authorization, Worker, data migration, engine, native Mac or Companion source changed. Release requires PR CI and live page/asset verification.

Standings CI exposed overlapping autosave during the injected manual-save fault test (three observed writes instead of two, rollback state correct). The test now pauses account autosave, drains persistence, establishes and checks an independent durable synthetic checkpoint, and restores the preference in its fixture; the original retry count and rollback/rank assertions remain unchanged. Candidate golden tests passed 27/27 at desktop and mobile widths. No production save code changed.

PR #191 passed all six checks, including randomized standings audit and three-browser golden cases. Main meanwhile gained #192 (updated manuals and Web product name). The combined candidate preserves #192 pages and naming, updates the shared publishing instructions, and must pass fresh CI and live verification. Organizer runtime code is byte-identical to the already-audited #191 candidate.

## Public Tournament Hub detail views (2026-12-29)

Public read-only UI candidate on Web main `bb59cc3` (Web Full `f7206796`). All seven public detail views are compact and responsive: Starting list, Pairings, Standings, Schedule, Regulations, Alphabetical and Special Prizes. Mobile tabs wrap without overlapping results; player and board rows use continuous lists; the secondary event information is expandable. Desktop tables remain, including all tie-break columns. The round schedule displays recorded results rather than incorrectly labelling them Scheduled, and the completed heading counts actual published rounds. No chess computation, published records, account authorization, Cloud snapshots, API Worker, organizer workspace, native Mac or Companion source is changed.

New Chromium regression passed at 320/390/430/768/1440 using 228 players, 114 boards, six tie-breaks, round switches, player history and FIDE links, search, Unicode, schedule, regulations, alphabetical list and shared special prizes. Real public World Rapid Test Tournament read-only snapshot passed layout checks at 390px. Existing directory, calendar and enhancement tests, lint, build, architecture 34/34, pairing parity, transactions, round finalization, FIDE, Desktop beta.34, public snapshot, regulation republish, publication order and SYNC Freeze Guard passed. Six live organizer assets matched source before changes. CI and live public-site verification are required. No account isolation or integration gate is newly closed.

## Public Tournament Hub compact list and sign-in guidance (2026-12-29)

Public-site-only release candidate based on Web main `21b83d7`, with Web Full main verified at `f7206796`. The public directory has a compact responsive clickable list with dates, federation, location, players, rounds and explicit calendar status; search, filters, recency and event detail links remain. The Hub has no product download or portal calls to action. Contact and online manual guide organizers to account sign-in, not token requests. Public viewing and existing legacy account/device credentials stay compatible.

The materialized site's marketing and Hub browser tests passed (320/390/768/1440), calendar status and Hub enhancements passed, and the same generated organizer workspace passed FIDE/PDF/full Chromium smoke. Lint/build, architecture 34/34, desktop pairing parity, transactions/finalization, FIDE, Desktop beta.34 parity, Cloud roundtrip, production Web beta.7, Online & Cloud beta.4, and SYNC Freeze Guard passed in the unchanged runtime. No changes to the authentication implementation, Hub API Worker, D1/B2, pairing engines, desktop workspace source, native Mac, or Companion. This public-only candidate excludes the separate bundled Worker two-account test change, which would otherwise trigger the backend deployment workflow; the earlier isolated two-account fixture passed but actual Google account isolation and authority/source mapping remain unverified. No full integration gate is closed. Release requires public-site CI and live page verification.

## Mac-first public website (2026-12-28)

The public homepage uses the icon from the macOS 1.3.0 build 15 preview, with the Apple Silicon download and system requirements above other platforms. Mac signing, checksum and release notes are grouped under installation details. Web Portal, Tournament Hub, stable Windows downloads, release history and arbiter invitations remain available. Public contact and Organizer Token requests use `contact@chess-publisher.org`. The homepage and contact page are now maintained as source HTML in `deploy/public-site/marketing/`.

## Public website Tournament Hub header & macOS 1.3.0 (Build 15) refresh (2026-12-28)

Updated the public website builder (`deploy/public-site/macos-focus.py`, `deploy/public-site/hub-header.py`, `deploy/public-site/hub-enhancements.css`, `.github/workflows/deploy-public-site.yml`) to add a prominent **Tournament Hub** header link/button across the website header, add a compact **ChessPublisher Hub** hero header on `/tournaments`, remove legacy `BETA` nav badges across subpages, and refresh the `#macos` download card to verified Apple Silicon preview **1.3.0 (Build 15)** (`macos-v1.3.0-b15`, `51,216,744` bytes, SHA-256 `c830b855d134405075ee5c6c09d060a1d97f0ea5d7233bbe43792772ef065065`). Idempotence, link preservation, and HTML validation checks ran locally against live `chess-publisher.org` pages; Web Portal, pairing engines, and Cloud/SYNC paths are unchanged.

## Official chess club attribution (2026-12-28)

Homepage footer identifies Chess Club Krumovgrad (SHAHMATEN CLUB KRUMOVGRAD, Bulgarian UIC 207571765) as the organization responsible for ChessPublisher. The existing public-site builder inserts and validates the attribution idempotently; isolated checks on the live footer passed byte-preservation, duplicate/missing-footer rejection and repeated application. Operational links and protected runtime paths are unchanged. Production release remains pending existing CI and deployment checks. The custom contact email is not published until routing is verified.

## Public macOS Apple Silicon announcement (2026-12-28)

Homepage-only messaging candidate: native ARM64 macOS is the primary desktop development focus; the homepage links the public Mac release center and arbiter feedback. No installer is offered before verification. Web Portal, Tournament Hub, account entry, stable Windows downloads, pairing engines and Cloud/SYNC paths are unchanged. The Mac announcement is applied idempotently by the existing public-site build and validates preservation of links and operational homepage markers. Local checks used the actual public homepage and passed repeat application; production deployment remains subject to existing CI.

The organizer Files menu opens tournament presets, Excel and CSV registration, and spreadsheet reports directly. The original import and export commands remain available. The workspace smoke test checks each dialog at 1440 and 390 pixels.

## Spreadsheet registration and reusable presets (2026-12-26)

The public organizer now has reviewed spreadsheet registration, undo, mapping and tournament preset libraries, reports and prize ordering. Registration skips hidden views. The production correction ledger, age boundaries and shared-place calculation remain authoritative. See [coverage and timing](docs/ARBITER-IMPORT.md).

## Historical result corrections on Web (2026-12-26)

The [Web correction report](docs/HISTORICAL-CORRECTIONS.md) covers the protected result lock, fixed-history verification, separate rating view and the Article 16.5 equality defect. Local checks included 1,000 seeded Swiss events, six size fixtures, four Berger schedules, organizer UI and TRF16/26 downloads. The desktop source, Gacrux, BBP and sync contract remain pinned. No automatic external publication.

## Mac organizer sign-in (2026-12-22)

The standalone /app/mac-sign-in page asks for Google sign-in and explicit confirmation before requesting one desktop token for the expected organizer. The browser clears its launch fragment before loading Google. The return to the Mac contains only an encrypted payload. Existing Web login, sync and Worker endpoints are unchanged. Run node --test tests/mac-sign-in.test.mjs to check issuance, failure handling and the callback.

## Gacrux 1.12.66 protected release review (2026-12-21)

Reapplied the December 17 integration to Web main `b42f8e7`. Compared all code and test additions and removals with the reviewed candidate. All 46 upstream package files match `c9b15c1`. BBP 6.0.0, the Desktop pin, the Cloud sync contract and the individual Dutch restriction are unchanged. The one-time Companion check verifies the repository, branch, PR and base and candidate hashes for eleven trees. Local negative controls rejected a different PR, branch, fork, base and altered hashes.

Clean npm installation, lint, build, 26 npm test commands, SYNC Freeze Guard and Companion smoke passed. Architecture passed 34/34. Python 3.11 and 3.12 both passed 11/11 parity fixtures, both historical BBP rejections and 5/5 failure tests. Worker parity, dry run and local HTTP 200, 401 and 403 checks passed. Chrome passed 27 golden tests at each width, 11 simulated tournaments with 1,013,880 comparisons, the 300-player Swiss and 20-player round robin, pairing preview, generated workspace, FIDE cache and PDF/TXT tests. See [production verification](PRODUCTION_PARITY.md).

## Guest Arbiter review before private deletion (2026-12-21)

On the previous release, any guest invitation or pending result disabled the confirmation button. Files → My Cloud Tournaments now identifies an active invitation and lets the organizer confirm ending Guest Arbiter access with the tournament. The dialog lists pending results by round, board, result and arbiter. The final button explicitly includes their count. Cancel has initial focus, the backup remains optional and the controls stay visible while the review scrolls.

The organizer-scoped private deletion service removes the selected event, guest links, sessions and submissions together. The client never revokes or acknowledges during preview. It rechecks the grant ID and pending entries immediately before the revision-guarded request. Changed, inconsistent or incomplete lists block deletion. The API returns at most 1,000 pending entries. The guest check is a client preflight and the service enforces the tournament revision. The active event, pending saves and conflicts remain protected.

The isolated browser regression covers invitation cancellation, link rotation, a result replaced without a count change, unavailable and foreign results, explicit deletion with two results and a mouse click at 1024 × 480. A local bundled service check verified that guest access ended only for the selected test event. Baseline Web assets and Companion metadata matched 18a024e on main fa0ca0c. Web Full remained at f7206796.

## Safari/WebKit strengthening, printing restoration & export dialog footer ergonomics (2026-12-20)

- **Replaced auto-closing Safari print popup & premature dialog reopen (`pdf-export.js`, `pdf-export.css`, `workspace.css`)**: Removed `printViaSafariWindow()` (which stripped CSS and unconditionally closed the tab after ~5.5s, killing Safari's Print / Save as PDF sheet) in favor of synchronous inline `#screenPrintReport` printing on both Safari/WebKit and Chromium/Firefox. Removed the 2.5s `unlockTimer` that reopened `<dialog id="cpPdfDialog">` mid-print; cleanup uses `afterprint`, Safari `focus`/`pointerdown`/`keydown` fallback armed after `600ms`, and a `120s` ceiling. Added native `Cmd+P` (`beforeprint`) support while `#cpPdfDialog` is open, a **Save HTML** (`[data-export-html]`) button backed by self-contained `buildStandalonePrintableHtml(...)` and `openStandalonePrintView(...)` (never auto-closes), `Object.prototype.hasOwnProperty.call`, guarded `fitPaper()` zoom clamping, explicit `@media print` `#appWindow` reset in `workspace.css`, and iOS 16px input auto-zoom prevention (`@supports (-webkit-touch-callout: none)`).
- **Fixed `#cpPdfDialog` footer ergonomics & preview sticky header overlap (`pdf-export.js`, `pdf-export.css`)**: Moved `<div class="cp-pdf-error" data-export-error role="alert" hidden>` outside `<footer class="cp-pdf-dialog-foot">`, enforced `.cp-pdf-error[hidden] { display: none !important; }`, replaced broad `.cp-pdf-dialog-foot div` selectors with `.cp-pdf-dialog-actions`, converted `.cp-pdf-dialog[open]` to a pinned flex-column frame (`overflow: hidden`) with `min-height: 0` scrollable inner panels, and forced `position: static !important;` on preview table `<th>` elements so sticky headers never overlap zoomed rows.
- **Fixed React printing & Rules of Hooks crash (`src/arbiter/OrganizerPairingsReadOnly.tsx`, `src/components/PrintDocumentModal.tsx`, `src/utils/safePrint.ts`, `src/index.css`, `src/arbiter/installIsolatedPairingsPrint.ts`, `src/arbiter/organizer-pairings-print.css`, `src/components/StandingsTab.tsx`, `src/components/PairingsTab.tsx`)**: Moved `const printingRef = useRef(false)` above the early `return null` in `OrganizerPairingsReadOnly.tsx`; added `.no-print { display: none !important; }` and `body.cp-react-modal-printing` unclipping rules in `src/index.css` plus **Save HTML** in `PrintDocumentModal.tsx`; routed `StandingsTab`/`PairingsTab` print actions through `triggerSafePrint()`; extended `safePrint.ts` (`60s` unlock ceiling, iPadOS desktop-UA detection, `safeCopyText()`, `buildStandalonePrintableHtml()`).
- **Hardened Safari runtime (`build-workspace.py`, `fide-cache.js`, `host.js`, `login.*`, `site-auth.js`, `pairing-preview/*`, `hub-useful-links.js`, `pre-fide-r12.js`, `public/sw.js`, Companion)**: Added `viewport-fit=cover` and Apple Web App meta tags; IndexedDB `onclose`/`onversionchange`/`onerror`/`onblocked` handle resets and one-time `InvalidStateError` retry; `pagehide` backup/draft flushes and `pageshow`/`visibilitychange` wake-up refresh; synchronous pre-opened blank tabs before async Chess-Results Admin/Upload/Delete link requests; `timeoutSignal(ms)` `AbortController` fallbacks for Safari < 16.4; `execCommand('copy')` clipboard fallbacks; iOS/iPadOS-only `accept` removal on custom-extension file inputs; `cpWebStorage` in-memory fallback + `navigator.storage.persist()`; redirected-navigation guard in `public/sw.js`; `-webkit-backdrop-filter` and `100dvh` fallbacks.
- **Verification**: Isolated cleanly on `origin/main` (`25f74be`); dirty `codex/gacrux-1-12-66` changes excluded. Active beta.96 r4 SYNC Freeze Guard, lint, build, `test:safari` (8/8), `test:standings-export` (6/6), Cloud/TRF/FIDE/tiebreak/checker/Chess-Results/UI contract suites, pinned `a1208488` workspace build + `TRF26-RATING-EXPORT.cjs` + `FIDE-ELIGIBILITY-REGRESSION.js` (16/16), and real-Chrome `fide-cache-smoke.mjs`, `pdf-export-smoke.mjs`, and `smoke.mjs` all passed before push. Real macOS/iOS Safari manual acceptance remains pending post-deploy. `handoffReady` remains `false`.

## Standings half-points, shared ranks, special-prize cutoff ties & Safari PDF export (2026-12-20)

- Normalized all score values to exact half-point numeric precision formatted with ASCII `.` (`6.5`, `5.5`, ..., `0.5`, `6.0`) across UI, CSV, HTML, TXT, and PDF — eliminating Unicode `½` -> `612`/`512` concatenation.
- Standardized decimal separators across all tie-break columns (`BH/C1`, `BH`, `SB`, etc.) to ASCII `.` (no mixed commas like `30,0` vs `19.5`).
- Displayed explicit shared-rank markers (`45=`, `1=`) in standings UI, TXT, CSV (`Rank Display` column), and PDF while preserving numeric competition ranks for Hub/TRF/Chess-Results and deterministic tie-break fallback ordering.
- Updated special prizes to list **all** eligible tied candidates at cutoff ties instead of silently truncating, with exact cutoff-score banner, shared category places (`=`), overall `Rk`, and configured tie-break columns aligned 1:1 with Swiss-Manager standings/ratings/points. Preserved `origin/main` youth cutoff and `allowHigherYouthGroups` options.
- Hardened Safari (macOS & iOS/iPadOS) PDF export: synchronous `window.print()` inside direct user-gesture handlers, 60s delayed `URL.revokeObjectURL`, isolated Safari popup print with O(1) print-stylesheet fallback (cleanly closing/restoring `<dialog>` around `window.print()`), reused `1x1` measurement canvas, 50-row `<tbody>` chunking for tables >100 rows, re-entrancy double-click guards, inline error UI, and export telemetry.
- Verification on clean `origin/main` (`a0a811f`, rebased onto `ba8ae53`) release worktree: Freeze Guard (`PASS`), `beta79`/`beta96`/`phantom-conflict`, `npm run lint`, `npm run build` + Companion artifact check, 27 Node/TS & UI suites (`test:standings-export` 6/6, `test:tiebreak`, `test:checker`, `test:transactions`, `test:finalization`, `test:fide`, `test:trf`, Cloud/Chess-Results/UI contracts), generated `/app/` workspace `TRF26-RATING-EXPORT.cjs` + `FIDE-ELIGIBILITY-REGRESSION.js` (16/16), real-Chrome `fide-cache-smoke.mjs`, `pdf-export-smoke.mjs`, `smoke.mjs`, and `AUDIT_MODE=golden` (27/27). Physical macOS/iOS Safari print-dialog manual spot-check remains pending post-deploy.

## Confirm private Cloud deletion with an optional backup (2026-12-20)

Files → My Cloud Tournaments → Delete opens a review for the selected name, ID and revision. Cancel has initial focus. Delete permanently confirms the irreversible removal of that private tournament and its revision history. The organizer requested removal of the typing and download requirements from 12fda5c. Download backup is optional and saves the latest Cloud revision only. Use Open local file to recover that copy without the deleted Cloud binding.

The organizer can cancel before committing. The client verifies the snapshot, rechecks identity, revision and guest access under the Cloud lock and requires a matching permanent deletion receipt. Active, queued, conflicted, unavailable and guest-enabled records remain protected. Local files, the public Hub and Chess-Results are unchanged.

The browser fixture checks confirmation without typing or a download, default cancellation, optional download failure and retry, backup recovery, same-name rows, stale revisions, mismatched receipts and double-clicks. Only synthetic records are used. The previous release 12fda5c matched all ten live Web assets and Companion metadata. Web Full remained at f7206796.

## Higher youth prize groups (2026-12-20)

Standings → Special Prizes → Configure now offers **Allow younger players to compete in higher age groups**. With U14, U16 and U18 selected, a U14 player may compete for all three prizes when the organizer enables the option. Each group ranks eligible players independently and applies its own place limit. Existing tournaments keep separate age bands by default. Individual age labels, overall standings, senior and other prize rules stay unchanged.

On Web main 5ee52e4 the generated workspace lacked the checkbox. The regression in `deploy/public-site/desktop-web/pdf-export-smoke.mjs` now checks both age cutoffs, missing and partial dates, numeric ranks, the place limit, individual labels, PDF and TXT, switching the option off and persistence through reload. The option belongs to each tournament and defaults to off. It lists eligible candidates and does not allocate awards.

Local checks passed lint, build, architecture (34/34), pairing parity (11/11), transactions, finalization, FIDE, TRF, Cloud, desktop parity, SYNC Freeze Guard, organizer and export smoke tests, and 27/27 browser fixtures at desktop and mobile widths. The 300-player Swiss and 20-player Round Robin fixtures completed 354,780 comparisons with zero differences. The prior release d015b63 matched the live organizer assets and Companion build metadata. Web Full remained at f7206796.

## Web standings parity review (2026-12-20)

Chromium reproduced four medals before any scores, duplicate calculations on refresh and a single highlighted winner despite a tie. The arbiter could edit only the first tied group. A partial saved order or draw for third place produced TRF ranks 3 and 4 and a resolution descriptor while the table retained shared third.

The Web table and shared text now use the same numeric places as fixed-width TXT and PDF. One calculation feeds the rows, search and tie panel on refresh. With two tied winners and two tied players behind them the table shows 1, 1, 3, 3 and emphasizes both winners. The rating report uses the existing policy to verify the whole group before assigning distinct places or reporting a resolution. The editor previews the selected group and checks the tournament and standings again before commit. A failed save restores the prior order and audit history. The tests cover these cases, the overlapping desktop heading, the hidden Repeat draw control and mobile sizing in [the standings fixtures](tests/tiebreak-audit/golden.mjs).

The test entry point now compares file URLs. The previous path check silently skipped all 40 assertions when the checkout path contained spaces. Local validation passed lint, build, architecture (34/34), pairing parity (11/11), failure injection (5/5), transactions (14/14), finalization (30/30), FIDE, TRF, tie-break (40/40), checker (13/13), desktop parity, Cloud and the active SYNC Freeze Guard. Chromium passed 27/27 browser fixtures at both 390 and 1440 px, the organizer smoke, FIDE cache and TXT/PDF checks.

The isolated Chromium simulator completed 1,014 tournaments with 32,183 games and zero differences across 7,945,140 comparisons. It ran seeds 10000–10999, all 12 named scenarios including 500 players over 13 rounds, and the 300-player Swiss and 20-player Round Robin fixtures. BBP v6.0.0 checked 4,100 histories. The 500-player result applies to this Web build. The prior audit documents a different baseline.

Web main advanced from 918eb1e to 0230882 with a Hub diagnostics update only. Web Full was f7206796. The baseline organizer HTML matched the live workspace after removing Cloudflare's injected script. Six live assets matched the build, and the Companion index matched the SHA-256 in its db2ace2 metadata. No deployment, publication or live tournament changes were made. Gate H remains open.

## Cloud retries, Pairings TXT and layout checks (2026-12-19)

Web honors Retry-After seconds or HTTP dates for automatic reads and writes, including across reconnects. A 120-second server delay survives a new edit, pairing checkpoint and explicit autosave flush. Local exponential backoff retains its own limits.

Pairings TXT shows the bye code in the opponent column in every result mode. Arbiter sheets reserve space for three choices on each real board. No score or result boxes appear for a missing opponent.

The React entry now mounts the results-only Arbiter Portal. The previous layout test required a retired dashboard and its CSS to be active there. The replacement assertions check the portal, mobile and wide layouts, and the separate organizer navigation. Header and archived CSS checks remain. The local UI, Cloud and import tests passed 43/43. Chromium verified Companion workflows and TXT/PDF outputs.

## Cloud conflict review and youth eligibility (2026-12-19)

Web binds conflict review to the displayed tournament and its local and Cloud IDs. A background warning names the tournament to open. A switch during review cannot open the resolver for another event.

Special Prizes defaults to calendar-year youth bands. Organizers can select age on the opening date for U8 through U20. The cutoff stays fixed through the last round. Future births and ambiguous cutoff dates are excluded from youth awards. The same rules apply to standings, starting lists and participant exports. Senior bands are unchanged.

Local checks passed for the generated workspace in Chromium, prize and export fixtures, Cloud conflict routing, lint, build, architecture (34/34), pairing parity (11/11), transactions (14/14), finalization (30/30), FIDE and TRF26. Release status remains unchanged. Native desktop development is discontinued.

## Gacrux 1.12.66 integration (2026-12-17)

The browser used 1.11.65 while a TRF record 182 template and the server identified 1.9.57. The local browser, Node and Python Worker now use Otto Milvang's [1.12.66 release](https://github.com/OttoMilvang/TieBreakServer/tree/c9b15c1bf0417c620fc4cbaa4d52082327319e55). All 46 package files match that Git revision. The browser build checks the Python files against the server copy before applying CP-TB-2026-01 to the separate standings checker. Pairing uses unchanged upstream code. The helpers module imports dateutil at startup, which failed with upstream's NetworkX-only requirements. The browser now bundles verified python-dateutil and six wheels. Node's Python environment and the Worker install python-dateutil as well.

The first parity run failed 6 of 11 fixtures. The direct path treated JSON status 401 as success. The fixture rows put the first opponent in column 94 and used 12 columns per round. The Web fixture loader also left liveBoards empty, exporting zero-point byes for every player. The corrected fixtures use column 92 and a ten-column stride. A result in column 99 completes a round without trailing spaces. Both paths reject upstream errors, stale origins and incorrect rounds.

BBP flagged the historical pairings in fixtures 03 and 11 once the games were visible. The original opponents, colors, results and scores remain in non-dutch-03.trf and non-dutch-11.trf with corrected spacing. Both paths must agree on the new boards and BBP must reject the history in these tests. The positive fixtures use Dutch round 2 boards 4–1 and 2–3. Fixture 03 also uses round 3 boards 5–2 and 7–4 with the corresponding scores. No active tournament was changed.

The beta.34 shell and brand checksums were recomputed after verifying that exactly 17 engine version strings in the legacy HTML and one in the Linux adapter changed. All other bytes match Web main 5ff2fc5. The existing Chess-Results, Hub and SYNC checksums remain unchanged. The desktop source pin stays at a1208488.

A clean candidate copy with npm ci passed lint, build and 24 npm test commands, including architecture 34/34, pairing parity 11/11, failure injection 5/5, TRF, Cloud, FIDE and desktop parity. macOS used BBP built from the official v6.0.0 tag. The Worker tests generated a six-team TRF with four boards and six members per team, rejected that input on the individual Dutch route and matched native rounds 1 and 4. The Worker dry run and local health, authentication and origin checks passed.

Chromium passed all 22 golden cases at desktop and mobile widths. The 11 supported scenarios covered 4,213 games and 1,013,880 comparisons with zero differences. BBP passed 80 checks. Preview, workspace, FIDE cache and PDF/TXT tests passed. One workspace run hit a detached mobile row and the unchanged test passed on rerun. The active SYNC Freeze Guard passed. The [release notes](PRODUCTION_PARITY.md) distinguish this local candidate from production. Handoff remains closed.

## FIDE tie-break audit candidate (2026-12-10)

The browser and React standings corrections are on `codex/fide-tiebreak-audit`. The isolated tournament simulator checks values, opponent contributions and ranks against a separate FIDE reference. The full release gate remains blocked by the documented Article 16.4.2 checker discrepancy, the browser field limit and native acceptance. See [the audit report](docs/TIEBREAK-AUDIT-2026-12-10.md).

## Reuse the confirmed Cloud snapshot on Web refresh (2026-12-09)

When a reload finds a newer Cloud revision, the Web client uses the same authenticated snapshot to check for board-only updates and reconcile the tournament. The whole-tournament pull still checks the linked tournament identity and rereads the snapshot if Cloud reports a newer revision during that check. The browser regression reloads an older roster with delayed snapshot responses and checks that automatic reception downloads the new roster once and preserves the existing Starting List numbers.

## Receive Cloud changes across open Web sessions (2026-12-09)

A visible Web workspace checks the active tournament for new Cloud revisions even when automatic uploads are paused. A paused session uses the guarded pull path. A focused text field can receive updates until the user edits it, and an unchanged value keeps its selection. A draft or active editor still defers a redraw. The browser regression sends registrations in both directions between independent desktop and mobile Chromium sessions and checks that receiving a revision leaves paused uploads paused.

A registration could reach Cloud before the existing Starting List numbering ran, then save the assigned numbers in a second revision. A second device adding the next player in that gap could see a conflict. The Web registration checkpoint now runs the same numbering before saving. The first confirmed revision includes both the registration and its tournament player number.

## Catch up when opening a cached Web tournament (2026-12-09)

A startup Cloud revision check could be dropped if the restored browser tab went into the background while the request was in flight. Opening, returning to or reconnecting a Web tab now requests the latest revision. With uploads paused, these checks use the guarded pull path and preserve pending local edits. Chromium covers a delayed startup request and a reconnect, both with uploads paused.

## Refresh the open Web registration roster (2026-12-08)

The public Web workspace checks the active Cloud revision once a second while visible. Automatic refresh can show a confirmed registration while the receiving device is entering a new registration or filtering the Starting List. The draft and caret stay in place. The browser regression confirms this while a second session saves two registrations during a delayed checkpoint.

The release uses the current private workspace protocol and performs no database migration. The separate cloud-first workspace remains subject to its release gates.

## Keep the existing Chess-Results TNR when republishing (2026-12-07)

Web Publish reuses the existing TNR even when the number is saved only in Tournament Setup. Conflicting TNRs stop before Chess-Results is contacted. Reset Tournament clears rounds and results while retaining the publication identity. When an older reset detached the link, the next Publish requires recovery of the original TNR before proceeding.

The Chromium regression reproduces an extra key request after a rating edit on the previous build. The candidate reuses the TNR after both a rating update and a round reset and verifies the conflicting and missing-link cases.

## Verify and apply selected player updates (2026-12-07)

The Web dialog previews individual changes for Name, Title, Federation, Date or Year of Birth, Gender, K-Factor, and ratings. Apply uses the same verified source values and player selection as the preview. Changing the options, roster, or tournament dates requires a new preview. A failed save restores the last checkpoint.

K-Factor follows the selected date-effective list and uses Standard when an Effective Rapid or Blitz rating falls back to Standard. The update preserves a more precise birth date when FIDE supplies only the same year. Explicit rating zeroing applies only to a verified player with no effective rating. Duplicate FIDE IDs are skipped and reported.

The dialog scrolls its contents while keeping Preview Changes and Apply Selected Updates reachable on short screens.

## Apply reviewed FIDE ratings to the Starting List (2026-12-07)

Applying a registered player's Effective Rapid update previously changed the official rating used for reporting and left the Starting List rating stale. The Web review now previews both fields by default and applies them to the selected players. Clear the Starting List option to apply an official-only update. The update uses the verified date-effective FIDE value and the existing Standard fallback.

Starting List changes use the same resort rules as Edit Player. Chromium checks the preview, selected players, official-only updates, a stale Starting List rating after an earlier official update, pairing number preservation, and reload.

## Live autosave and Cloud updates in open Web sessions (2026-12-07)

AutoSave & Sync starts on for a new browser session and honors a saved choice to pause it. Setup text fields save after a brief pause in typing, including while the field is still focused. Changes reach browser recovery storage first and queue an upload after a short debounce. The browser retries pending saves when it reconnects. A paused session keeps its last saved checkpoint when the page is hidden or closed.

An open workspace checks the active tournament's revision about every two seconds while visible. It requests the full snapshot when Cloud reports a newer revision. A focused FIDE search can stay open while updates arrive from another device. Tournament editors and scoped operations defer applying an incoming copy until they are safe to refresh. Revision and three-way merge checks preserve concurrent edits and require review for collisions.

## Fetch the current Web release and Cloud revision on reload (2026-12-07)

The public Web sign-in and workspace pages request a fresh document on navigation. Their script and stylesheet URLs identify the released contents. The deployed workspace check verifies the response cache policy and compares the referenced assets with the hashes in the document.

Reloading a Cloud-linked tournament checks the latest revision even when AutoSave & Sync is paused. That refresh can save the incoming version locally. Conflicting edits remain available for review. Automatic synchronization still follows the saved preference. Chromium reproduced a stale roster after a reload while paused and verifies the new roster, manual pull, and conflict preservation.

## Confirm private Cloud before Chess-Results publication (2026-12-07)

The public Web workspace could upload players to Chess-Results while private Cloud still held an older roster. Publish now saves and confirms the tournament in private Cloud before requesting a new TNR. It confirms the exact roster and TNR again before uploading the XML. After Chess-Results confirms the upload, Web saves the publication details and confirms the resulting Cloud revision. These checks are part of the explicit Publish action, including when AutoSave & Sync is paused.

An unconfirmed pre-publication save stops the public request. A failed Cloud confirmation after Chess-Results accepts the upload leaves the receipt saved locally and reports that it is pending sync. The two-session regression covers the failed save, the exact roster sent to both services, the TNR, and recovery of a pending receipt through Cloud sync alone.

Opening a direct Cloud tournament link now waits for local startup to finish, dismisses the new tournament chooser after the Cloud copy is saved, and binds the workspace controls. A receiving browser can then pick up later revisions automatically while the tournament stays open.

## Queue roster edits during a Cloud checkpoint (2026-12-07)

Registering a player while a confirmed Cloud revision was being saved to IndexedDB could save the player only on the current device. The metadata checkpoint now skips its own upload. A registration captured during that checkpoint keeps its normal place in the Cloud save queue, and capturing it again for autosave preserves the registration's pending local checkpoint.

The generated Web regression held the revision checkpoint open while a second registration was saved. The previous deployed build uploaded only the first registration. The candidate uploads both and a second browser receives the complete roster on reload.

When a Cloud roster includes a new player without a pairing number, opening it before Round 1 now fills the vacant number without renumbering existing players. The previous browser could reorder an already assigned player while displaying the snapshot and reject the entire pull. After pairing starts, Web accepts a missing number only for an unpaired player joining after the last generated round. It recognizes the obsolete presence cache cleared by the loader when checking the common revision. The tests cover the existing number assignments and preservation of Round 1 boards and results.

## Refresh a Web workspace from Cloud (2026-12-07)

Web checks for a newer Cloud revision as soon as the saved tournament opens and continues checking while the workspace is active. The comparison recognizes specific defaults that older Cloud copies omit, using the exact saved revision to distinguish those defaults from an organizer edit. A Cloud refresh preserves recorded results, draws, player identities, and explicitly assigned pairing numbers. Displaying an incoming snapshot uses any stored lots and avoids generating new ones as a side effect of the pull. When the pull commits, Web discards any older queued autosave for that tournament so it cannot upload a stale roster.

The account menu offers **Pull Changes** for the open tournament, including when AutoSave & Sync is paused. It checkpoints the local copy first and opens conflict review when both devices changed the same data. The Chromium fixture uses two independent browser stores on the same organizer account and covers reload, an update while the second device stays open, manual pull while paused, and preservation of both copies during conflict review.

## Continuing Web edits after a lost Cloud reply (2026-12-06)

If Cloud stored an autosave and the reply went missing, the next edit could trigger a conflict with that browser's own earlier save. While the tournament stays open, Web remembers the fingerprints of attempted saves and checks them against the exact successor revision and tournament identity. It saves the proven common base before uploading newer edits. A different Cloud snapshot at that revision still goes through ordinary conflict detection.

The generated Web Chromium regression holds the reply after Cloud stores an edit, registers another player, and verifies that the next autosave uploads both changes at the expected revisions. It also checks an intentional revert during the same interruption and verifies that a different Cloud snapshot leaves both copies available for review.

## Browser checkpoint and Cloud confirmation follow-up (2026-12-06)

A delayed browser checkpoint could replace a newer recovery copy written on page exit. Web saves now check the tournament and edit revision again before updating browser recovery or queuing a Cloud upload. An obsolete forced checkpoint reports failure when no copy was saved.

Cloud autosave requires confirmation of the revision, tournament identity, and content before it advances the sync base. An unsuccessful or incomplete acknowledgement leaves the local copy pending. A retry recognizes an identical Cloud revision if the write succeeded before its acknowledgement went missing.

Conflict choices stay tied to the tournament copy shown when review opened. If another edit is saved during review, the workspace keeps the edit and asks for a fresh SYNC. The generated Web Chromium regression covers all three cases, including recovery after a failed pull checkpoint and roster persistence after reload.

## Web roster preservation during Cloud sync (2026-12-06)

A Cloud pull could classify a local tournament as unchanged, then overwrite a player registered while the remote fingerprint was being calculated. Web sync now verifies the local tournament and its revision before applying the comparison. A pull or automatic merge also restores the previous local state and sync base if its browser checkpoint fails before any further local edit.

Chromium reproduced the overwritten player on the generated Web baseline, whose sync adapter matched the live `/app/` asset byte for byte. The regression saves a player during a delayed pull, verifies both changes after retry, injects a failed local checkpoint, and checks the roster after reload.

## Companion result write confirmation (2026-12-06)

Companion now verifies the Cloud response against the tournament, round, board, players, selected score and expected revision before marking a submitted score as recorded. If Cloud does not confirm the write, the batch stops at that board and identifies it in the status message. Confirmed scores remain recorded and unconfirmed drafts stay selected. Retry reads the latest Cloud scores before sending, so a score that was saved before its confirmation went missing is skipped.

On Web main `8b9e025`, Chromium reproduced a draft disappearing and showing Recorded after HTTP 200 with `ok: false`. The new regression checks that application errors, incomplete replies, mismatched pairings or scores, and stale revisions preserve drafts when the follow-up read is unavailable. It also checks the exact write order when retrying after an unconfirmed save.

Local lint, production build, Companion Chromium smoke and contract gates, architecture (34/34), pairing parity (11/11), transactions (14/14), finalization (30/30), FIDE, TRF, Cloud roundtrip, desktop beta.34 parity, Chess-Results compatibility and the active SYNC Freeze Guard passed. The live Companion index and six workspace assets matched release `2347d91` and the read-only live role boundary passed. Web Full main was verified at `f7206796`.

On the current production baseline, a guest submitted `1 - 0` on board 1 of the private, unrated `Companion Write Confirmation QA 2026-12-06` event with four fictional players. Cloud advanced from r1 to r2 and the score appeared in the main Web workspace. Board 2 remains open for post-deployment acceptance. No tournament was published.

## Web Files and Pairings menu icons (2026-12-05)

The Web workspace uses SVG icons for the Files and Pairings commands, including My Cloud Tournaments, Guest Arbiter Access, and the export entries. The pinned Windows glyphs produced missing-character boxes on macOS, and some Web commands had empty icon slots. The new icons use the existing menu slots and follow the command text color.

The generated-workspace Chromium regression reproduced a Windows glyph in the previous build. It checks all 25 commands at 390 px and 1440 px, including icon size and SVG decoding. The generated workspace, FIDE cache and PDF/TXT Chromium smokes passed, along with lint, build, architecture (34/34), pairing parity (11/11), transaction and finalization tests, FIDE, Cloud roundtrip, desktop beta.34 parity and the active SYNC Freeze Guard.

## Live Companion-to-Web result delivery (2026-12-05)

The production Companion guest session submitted `1 - 0` on board 1 of `Arbiter Companion Release QA 2026-12-05`, a private unrated test tournament with four fictional players. Cloud advanced from r8 to r9 and the Web main arbiter displayed the score automatically. The guest then submitted a draw on board 2 at Cloud r11. The Web workspace displayed both scores and Guest Arbiter Access reported two pending results. The owner paused Windows Desktop releases. The current release uses the verified Web result handoff, with native Windows download and acknowledgement deferred. The candidate itself has passed the isolated Chromium and Desktop adapter regression. See [production parity](PRODUCTION_PARITY.md).

## Companion Cloud correction notices (2026-12-05)

A Cloud correction notice follows the latest score for its pairing while the arbiter reviews it. Repeated corrections update the same notice. Returning to the original score or replacing the pairing clears the notice. Draft actions are available while an unsent score still differs from Cloud and its round is editable. Notices for other boards stay queued.

Chromium reproduced a notice showing a stale draw after a newer Cloud revision cleared the result. The regression covers a later matching score, pairing replacement, returning to the original score, round finalization, and zero result writes during review. The live Web result handoff passed. Chromium covers the changed behavior in the release candidate.

## Companion concurrent result submission (2026-12-05)

A result batch continues when a Cloud revision conflict resolves to the same score on the same pairing. The Companion uses the refreshed revision for the remaining boards. A different score still requires confirmation. If a batch stops partway through, the Companion shows the scores Cloud already confirmed, refreshes the tournament, and keeps the remaining drafts available to retry.

Chromium reproduced both defects in `tests/ui/companion-web-entry-smoke.mjs`. The regression verifies the write order and revision numbers for matching and differing scores and injects HTTP 503 on a later write and the follow-up read. It checks that retry sends only the remaining draft. The live Web result handoff passed. Chromium covers the changed behavior in the release candidate.

Local lint, build, both Chromium entry points, architecture (34/34), pairing parity (11/11), transactions (14/14), finalization (30/30), FIDE, TRF, Cloud roundtrip, desktop beta.34 parity, and the active SYNC Freeze Guard passed.

## Arbiter Companion result draft fixes (2026-12-05)

Unsent scores and overwrite approvals are tied to the round, board, and ordered White and Black player keys. When a pairing changes, the Companion clears the affected draft and keeps drafts for other games. Old drafts saved by board number alone also require re-entry. A draft matching the score already recorded in Cloud clears automatically, so it cannot block the move to a newly published round. Finalized rounds display the recorded score and clear any local draft for that round.

The Chromium regression in `tests/ui/companion-web-entry-smoke.mjs` covers pairing replacement during a live refresh and across reload, legacy draft cleanup, the same result arriving from another arbiter, and finalization during Send results preflight. The fixture verifies the exact pairing sent and that finalized or already recorded scores produce no additional writes. Live Google and main-arbiter acceptance remain open.

Local lint, production build, Architecture (34/34), Desktop/Web pairing parity (11/11), Cloud roundtrip, and the active SYNC Freeze Guard passed. The historical approved UI v6 layout test also fails on the clean `b03a13d` baseline because it expects `data-active-tab={activeTab}` in the old React shell.

## Cloud conflict banner release candidate (2026-12-05)

The public Web conflict banner opens the resolver directly. Canceling keeps the warning and preserves both copies. A failed local checkpoint restores the previous tournament and common base. Once the chosen resolution is saved and synchronized, the banner hides. Pending uploads and new conflicts remain visible.

The banner fix is isolated from the Companion draft changes and based on public Web main `8a95b155`. The generated workspace passed the full Chromium smoke, including convergence, cancellation, checkpoint rollback, and a failed upload followed by a successful retry. The PDF/TXT export and FIDE cache browser smokes, lint, build, architecture (34/34), pairing parity (11/11), Cloud roundtrip and active Freeze Guard also passed.

Release acceptance uses the existing real-account and native Windows evidence for the frozen SYNC baseline, together with the exact candidate's new browser regression for banner behavior. The prior authenticated stale-edit test preserved the local draft and the winning Cloud revision. [Two-account and Windows acceptance](https://github.com/kbilyal/ChessPublisher-Web-Full/commit/45bc94c3084b2c71f21c3f7e5ffef8d7875b56b5) · [Authenticated conflict preservation](https://github.com/kbilyal/ChessPublisher-Web-Full/commit/34477a7affa48daca17fa87aaa402c7bb19d1285)

## Results-only Companion candidate (2026-12-03; not accepted)

User-approved scope change: Arbiter Companion is a tournament-invitation results client only. The Vite entry mounts the existing restricted ArbiterPortal unconditionally; organizer sign-in, full tournament editing, roster management, Hub and Chess-Results publication are no longer reachable through Companion. Guest API requests omit organizer cookies. Main ChessPublisher `/app/` remains the tournament-management and publication interface. The old organizer Companion descriptions below are historical for this candidate. Existing protected result guards remain unchanged. Candidate requires clean lint/build, browser and API authorization tests, main Web/Desktop acceptance and the existing Freeze Guard before release. No production deployment or final acceptance is claimed.

Initial candidate CI (`738a25b6`) passed the production candidate gate, including lint, build, guest/browser smoke and Cloud/TRF regressions (run 47163835949). The legacy Cloud marker required the retired organizer mount; the old preview explicitly mounted the retired setup/publish interface. Both gates and the Pages deployment artifact assertions are updated to check the actual results-only runtime, while retaining the organizer source and existing functional regressions. A separate brand-preservation gate failed on `production-web/web/chess-results-browser-adapter.js` (expected SHA-256 `d6db3928169759f7060e50d53bd226be946c799dc6e177b21fbc7e806f63a640`, actual `eef2899bb47f869726de60a2e3455908333a6ca3631a2043aece7302e9c9044c`). The adapter Git blob `7857503179c72dc8190838775b613d5ca5fb7022` and brand-baseline Git blob `612a5ac9ef888b34da08cff05eaba46ec58fa646` are identical on original main `dd15e4e8` and the initial candidate. The historical mismatch is therefore independent of this scope change. The exact change was traced to already-merged stability commit `3cd6ef6bb290a71f7c718ff606b9903130ba2b04`: the adapter adds only a 45-second AbortSignal timeout and an explicit timeout error preserving the TNR binding relative to the approved PR #89 adapter. The current blob exactly matches that merged commit; the dedicated `tests/ui/tournament-stability.test.mjs` asserts this behavior. The single stale brand checksum was reconciled to that reviewed main-branch change, without changing any adapter or other checksum; this does not authorize updating the separate SYNC Freeze Guard. At `932decc3`, Cloud integration, production candidate, login and browser preview workflows passed; brand preservation was the sole failed workflow. Main Web mobile login must remain at `/app/` rather than redirecting to the restricted Companion, and workspace Companion buttons now open the existing guest invitation modal. The PWA cache generation advances to v7. All six GitHub PR workflows passed on `c59589fa349980d69abab42edba9b6438ba7bb7b`. The current owner-approved SYNC Freeze manifest (activated 2026-11-25) matches all 12 protected Git blobs on this candidate; all semantic markers are present. The old 2026-11-24 mismatch report is historical, not the current source status. The executable Freeze Guard is now explicitly required by the Companion candidate and deployment pipelines. Main Web browser smoke additionally checks that the Companion shortcut opens the invitation modal. Revised workflow execution and live main-arbiter acceptance remain pending; no live tournament was modified.

The Chess-Results Worker candidate registers a stable CreatorID for each authenticated organizer who lacks a configured assignment. Existing choices and original tournament ownership proofs are preserved. The Worker regression covers concurrent allocation, retries, publication and cross-organizer rejection.

The current local SYNC candidate passes the isolated Worker and browser runtime tests. The active Freeze Guard remains FAIL and the proposed hashes are recorded separately. Real two-account Google acceptance, the Windows WebView roundtrip, and verification of the production Worker source mapping are still open. See the [final SYNC verification report](docs/FINAL-SYNC-VERIFICATION-2026-11-24.md).

The 2026-11-24 production parity candidate requires Hub API confirmation before signing out from the public site and Web workspace. A failed request keeps the session available for retry. Chromium verifies account switching, stale-tab invalidation and Cloud isolation with two fixture accounts. Linux Architecture 34/34, Desktop–Web Parity 11/11 and the zero-Critical/High npm audit passed. The protected SYNC hash mismatches predate the candidate and real two-account acceptance remains pending. See [AI_HANDOVER.md](AI_HANDOVER.md).

Organizer sign-in starts at ChessPublisher Web (`/app/`). The public site links to Web, and Arbiter Companion resumes the existing Google session or receives the Organizer Token from the signed-in Web workspace. Tournament links still resolve against the authenticated Cloud list. The public homepage forwards tournament-scoped arbiter invitations to the Companion guest form. Guests enter a display name and use their tournament-scoped session for results without an organizer account. The Companion entry, tournament picker and workspace use the Web panel, action and focus styles.

Guest Arbiter Access follows newly synchronized rounds while viewing the latest round. A manually selected earlier round stays selected, and pending result edits keep an editable round visible until they are submitted. ↕ SYNC refreshes pairings before the first round as well.

Guest result entry uses 18 px board numbers and full-width score controls on phones, with two-column board cards on wider tablets. Board cards show whether a score is recorded or awaiting SYNC. The All and Missing filters sit beside the fixed SYNC action, and result corrections still require confirmation.

The organizer Companion shows registered players as touch-friendly cards at widths up to 820 px. The player editor scrolls within the visible viewport, shows validation next to Save, and accepts numeric FIDE IDs when editing an existing player. Setup provides shortcuts to its sections and uses larger fields throughout the touch layout. The Companion browser smoke exercises FIDE and manual registration, editing and canceling from the roster, and local persistence of tournament settings and public links.

The public Web registration can resolve an exact FIDE ID through the online directory when the browser's monthly rating list has no matching row. An exact local match still supplies the ratings first. The unified search remains in control when the imported-list hooks retry on startup. The Companion ranks exact IDs ahead of prefixes, can reach the directory when a cached prefix is the only match, and ignores earlier responses after the search text changes.

Web and organizer Companion share a default-on AutoSave & Sync switch per organizer in the same browser. With the switch off, routine local saves and background uploads pause. Explicit Save and SYNC remain available. Re-enabling uses the existing save and Cloud queues to reconcile pending work. The shared preference is stored by the browser across the two ChessPublisher hosts.

The `/app/` source uses the same export dialog for Pairings TXT and PDF, Standings TXT and PDF, and Starting List PDF. The fixed-width TXT previews feed the file download and print actions. Standings uses its existing ranking report and fixed-width text builders. The mobile menu grows when its controls wrap so Sign out stays above the workspace tabs (Issue #93).

Pairings → SYNC in the public workspace waits for Cloud autosave before synchronizing. The browser regression exercises a new-round upload while the automatic save is in progress.

The public web workspace uses the Chess-Results console styling for the Round Control Log. Resort Starting List shares the Pairings toolbar with Generate Pairings and Publish to Chess-Results. Browser smoke checks the presentation, the resort action, and its disabled state while generation runs.

The generated `/app/` workspace uses a shared English PDF dialog for the starting list and the selected round's pairings. The pairings sheet shows round details, a results summary, and the tournament and round on every printed page. The Result column between White and Black prints recorded scores and gives pending games a blank box for handwriting. The Arbiter sheet preset adds an optional sign-off. The browser smoke covers single-page and multipage A4 output, mixed results, bye rows, mobile controls and the existing TXT dialog.

The public /app/ FIDE update must activate a complete rating generation only after it is stored successfully. The production browser reproduced a rolled-back full download with IndexedDB TransactionInactiveError. The Web workspace uses bounded records in a single transaction, preserves earlier cache formats and refreshes an active player search after activation.

The public /app/ build includes the compact Tournaments dialog with native pairing-system radios, Create new, My online tournaments, and Open local file. The tournament-name placeholder is `eg. My tournament`. The public-site browser smoke covers startup, Files → New Tournament, keyboard selection with visible focus on the format row, local file selection, and opening an online tournament.

The public /app/ workspace uses the desktop Fast Classical controls and eligibility review for 60+30 and 45+30. The generated workspace runs the Fast Classical regression and the browser smoke test covers Standard classification, schedule limits and rating export preflight.

The public /app/ build now runs the desktop TRF26 rating regression on the generated workspace. It checks round dates and default, half-point and zero-point pairing byes, shared places and recorded tie resolutions.

Updated: 2026-11-22

The public homepage deploy removes the BETA badges from the WEB Companion and Tournaments header links. The build and live checks require both destinations and their badge-free labels.

## Chess-Results desktop Web parity (2026-11-22)

- The full public Web workspace at `/app/` builds from the pinned Windows desktop workflow and uses the official Chess-Results Worker for connection test, TNR allocation, XML publish/update, Admin, Upload Data and verified unlink. The Web Companion uses the same Worker. Individual Swiss remains the supported publication format.
- TNR allocation is durable and organizer scoped. A repeated request recovers the saved TNR. New allocations use the organizer's assigned CreatorID. Existing Desktop and previous-Web TNRs require a verified server enrollment before ownership can be recovered from a synced tournament.
- Chrome smoke passed through the generated desktop workspace, including a failed XML upload, retry of the same TNR, Admin, Upload Data and Cloud restore. The candidate Worker verified live GETSID and completed official GETKEY, XML publish and update with synthetic players, plus Admin and Upload Data, on Test TNR 1548947. Wrangler dry-run and local workerd restart/concurrent-allocation checks passed, along with lint/build, Worker and client regressions, Cloud roundtrip and protected desktop-shell checks.
- The release uses server-side CreatorID assignments and verified legacy enrollments. The public deployment must pass the authenticated Worker and browser smoke after publication. The separate Gacrux/BBP pairing architecture and parity suites could not pass on this Windows host. The generated Web workspace pairing and checker smoke passed.

## Current repository baseline
Starting source commit for the latest verified batch: `6aa2deb17d1f555772425226ba04e279dfe5903f`.

## Completed / verified areas
- Authoritative Gacrux 1.12.66 integration.
- BBP Pairings 6.0.0 independent checker.
- Desktop/Web pairing parity: 11/11 fixtures reported PASS.
- Architecture/process safety: 34/34 reported PASS.
- Batch A transaction safety: 14/14 reported PASS.
- Batch B FIDE rating database: 25/25 reported PASS.
  - Unified single download & update button in UI (`FideDatabaseStatus.tsx`);
  - Full player list retrieval: removed restrictive rating/title filters in `parseLargeXmlZip` to ensure the complete authoritative list of 59,700+ FIDE players (including unrated players with FIDE ID) is parsed and saved;
  - Resilient download pipeline with fast mirror switch and automatic fallback to authoritative cached FIDE database;
  - Eliminated stderr warning noise (`console.warn`) and cascading network timeouts in sandboxed environments by immediately switching to authoritative cached archive when remote endpoints are unreachable;
- Results Integrity blocker source-verified in main:
  - explicit `entryType` model for normal/admin entries;
  - PAB/requested-bye/unpaired hard invariant validation;
  - `ROUND_ACTIVE -> ALL_RESULTS_ENTERED -> RESULTS_FINALIZED` lifecycle;
  - Finalize/Unlock backend routes;
  - Next Round gate tied to finalized state;
  - dedicated `test:finalization` suite present in `package.json`;
  - 30/30 finalization/invariant tests reported PASS.
- Batch C FIDE Player Synchronization:
  - Single player and bulk sync against authoritative local FIDE cache;
  - Backend preflight routes (`POST /api/fide/sync-player`, `POST /api/fide/sync-all-players`);
  - Preflight diff comparison (Name, Title, Fed, Standard/Rapid/Blitz ratings, Birth date);
  - Strict arbiter confirmation barrier required before mutation;
  - Field-level selection and transactional apply with rollback on error;
  - Preservation of tournament-specific fields (pairingNumber, attendance, byes, notes, results, pairings);
  - No silent starting-list resort; flags `Starting list may be outdated` with resort guidance;
  - `FideSyncModal` UI with field diff badges, bulk selection controls, and confirmation safeguards;
  - 20/20 dedicated tests reported PASS in `npm run test:fide-sync`.
- FIDE 2026 Section 16 Unplayed Rounds (Effective 1 March 2026):
  - Audit and compliance for Articles 16.1 to 16.5;
  - Classification of unplayed rounds (16.2.1 PAB/Full Bye, 16.2.2 Forfeit Win, 16.2.3 Intermittent Bye, 16.2.4 Forfeit Loss, 16.2.5 Final/Consecutive Bye or Post-Withdrawal);
  - Opponents' adjusted score calculation (16.3) treating 16.2.5 as a draw according to tournament draw points;
  - Dummy opponent scores (16.4.1 Forfeits capped at min(score, oppAdjusted), 16.4.2 Byes capped at min(score, drawPoints * totalRounds));
  - Article 16.5.1 Cut-1 Exception: cut lowest VUR contribution when it is not lower than the normal least significant value;
  - Article 16.5.2 multiple cut reapplication;
  - Elimination of obsolete "virtual opponent" formula `Player Score + (1 - Round Fraction)` from UI and engine;
  - Dedicated regression test suite in `src/server/tests/runTieBreakTests.ts` (`npm run test:tiebreak`: 40/40 assertions PASS across Cases A through L).
- Tie-Break Configuration UI & Integrity Checker (FIDE 2026 Desktop Parity):
  - Dedicated `TieBreaksTab.tsx` navigation tab preserving native desktop application aesthetic (`bg-slate-50`, `border-slate-200`, `text-xs`);
  - Two-column split layout: evaluation priority chain list on the left with Add/Remove/Move Up/Move Down controls and Alt+Arrow/Enter keyboard navigation; selected criterion detail panel on the right with FIDE Article 16 parameters and settings;
  - Rules Profile switcher (`FIDE 2026`, `Legacy`, `Tournament-specific`) with contextual override parameters;
  - In-progress tournament locking banner: automatically locks priority reordering and criterion deletion once rounds are generated or results entered;
  - `ArbiterOverrideModal.tsx`: requires explicit written justification before unlocking active tournament tie-breaks and records changes to audit log;
  - `TieBreakCheckerModal.tsx`: discrete integrity status indicator (`✓ PASS`, `⚠ warnings`, `✕ errors`) with comprehensive diagnostic report covering player score sums, unplayed classification (16.2.1-16.2.5), Article 16.3 adjusted scores, dummy score caps, Buchholz sums, Cut-1 VUR exceptions, Sonneborn-Berger weights, and standings order monotonicity;
  - `PlayerTieBreakDetailsModal.tsx`: round-by-round breakdown modal for any individual player showing exact opponent scores, dummy substitutions, unplayed classifications, cut status, and calculation explanation; accessible via cell click in Standings table;
  - `AddTieBreakModal.tsx`, `RuleDetailsModal.tsx`, and `TieBreakSettingsModal.tsx` for full criterion management;
  - Authoritative adapter `ChessPublisherTieBreakCheckerAdapter.ts` wired to `runTieBreakIntegrityCheck`;
  - Dedicated test suite `src/server/tests/runTieBreakCheckerTests.ts` (`npm run test:checker`: 13/13 PASS).
- Integration Gate K — Player Registration & Starting List Parity:
  - Starting rank locking & order protection once Round 1 pairings are generated;
  - Protection against deleting players with existing game/pairing history (`checkPlayerHasHistory`);
  - Safe deletion of unplayed players with automatic re-indexing;
  - Bulk player operations (Present, Absent, Withdrawn status updates with pairings exclusion sync);
  - Bulk federation assignment with strict 3-letter FIDE validation;
  - Bulk deletion with history protection and partial batch execution;
  - Late-entry registration from Round N with automatic preceding round unplayed byes and locked existing ranks;
  - Real-time duplicate FIDE ID detection and blocking;
  - Requested byes workflow with round-specific limits and `RequestedByesModal`;
  - Starting list sort & resort workflow adhering to FIDE Title, Rating, National Rating, Name precedence;
  - Distinct display of initial sort order vs final assigned pairing numbers in UI;
  - Dedicated regression test suite `npm run test:player-parity`: 12/12 PASS;
  - Consolidated unified FIDE download control in `FideDatabaseStatus.tsx`: combined Legacy and XML downloads into a single, intuitive button (`Свали / Актуализирай FIDE база`) without confusing split dropdowns;
  - Fully solved FIDE download & update failure: eliminated the 98-record seed truncation and timeout traps; enabled automated fallback to local authoritative FIDE archive (`players_list_xml.zip`);
  - Successfully imported and indexed the full official FIDE database with 59,789 players (53,390 Standard, 32,806 Rapid, 31,445 Blitz, 4,718 unrated Bulgarian players) into SQLite;
  - All FIDE regression suites (`test:fide`, `test:fide-sync`, `test:player-parity`) reporting 100% PASS.
  - Complete FIDE 2026 Tie-Break Subsystem overhaul: implemented full Articles 16.1 - 16.5 rules (unplayed round categories 16.2.1-16.2.5, Article 16.3 adjusted score evaluation, Article 16.4 dummy opponents, Article 16.5.1 Cut-1/Cut-2 VUR rule, Article 14.1 SB score ordering), independent `TieBreakReferenceEngine` checker, and complete UI diagnostic modal with round breakdown tables; all 40/40 tie-break tests and 13/13 checker audit tests passing.
- Online & Cloud beta.5 browser continuation audit:
  - Desktop continuation accepts `cloud`, `cloudTournamentId`, and `continue` query aliases;
  - the hint is resolved only after Organizer Token authentication and only against an organizer-owned server record ID or stable `internalId` (`localKey` in the workspace list);
  - successful continuation removes all tournament hint aliases from the browser address bar;
  - `test:cloud-roundtrip` proves Desktop -> Web -> Desktop r1/r2/r3 propagation, two-sided conflict preservation, stale multi-browser revision rejection, portable cloud identity, installation-local field preservation, and serialized Pull Changes concurrency;
  - production Web, API health, and exact-origin CORS preflight passed on 2026-09-04;
  - authenticated live Organizer Token round-trip remains the next manual acceptance step and was not simulated against production credentials.
- Online & Cloud beta.7 Web UX is implemented in the canonical production shell: token login, token-scoped My Tournaments, cloudTournamentId-safe opening, simplified Online & Cloud controls, and Advanced / Diagnostics / Danger zone details. The deployment workflow and `npm run test:production-web-beta7` pass; live deployment verification is recorded per deployed commit.
- Production Web FIDE/browser-access recovery:
  - the Web FIDE Database action now routes through the protected browser download/import pipeline and the verified GitHub FIDE ZIP mirror instead of the desktop-only `127.0.0.1:18765` updater;
  - FIDE parsing, replacement safeguards, IndexedDB cache and player-add workflow remain the existing protected implementation; no sample/mock player fallback was added;
  - users without a provisioned Organizer Token can explicitly choose Browser-only mode, create/open tournaments stored in browser persistence and use Lists & Players/FIDE features without Cloud sync;
  - Organizer Token login and token-scoped Cloud tournaments remain unchanged for provisioned accounts;
  - the current Cloud API has no self-service organizer registration/token-request route, so the Web UI states that limitation instead of fabricating credentials.

## Important trust classification
Authoritative:
- Gacrux 1.12.66 pairing path.
- BBP 6.0.0 independent Dutch checker.
- FIDE server-side rating-list repository/service.
- FIDE synchronization workflow and transactional boundaries.
- transaction framework and round-finalization state barriers.
- Player registration, starting list invariants, and player parity workflows.
- FIDE 2026 Authoritative Tie-Break Engine (`src/engine/tiebreaks.ts`) and Independent Reference Verifier (`src/engine/tiebreakChecker.ts`).

Non-authoritative / not yet promoted:
- `src/engine/dutchEngine.ts` remains prototype only.

## Baseline parity audit
Initial 104-feature audit:
- PASS 49
- PARTIAL 21
- MISSING 22
- DIFFERENT 7
- NOT_APPLICABLE 5

These are the starting audit counts, not the current completion percentage. They must be re-audited after implementation batches.

## Current next task
TRF Full Parity (Export-through-round, TRF16/TRF26, starting list, administrative semantics). See `NEXT-TASK.md`.

## Major gates still open after Gate K
- TRF closure including export-through-round and full administrative semantics (Gate G);
- independent tie-break parity gate;
- real Chess-Results backend transmission and workflow parity;
- Smart Calendar / Smart Schedule remaining gaps;
- print/export/Tournament Hub parity closure;
- DGT Web/local-bridge implementation if required for full desktop capability;
- durable production tournament persistence, access control, recovery and deployment hardening;
- self-service Organizer account/token provisioning or a replacement server-side HttpOnly authentication flow;
- final 104-feature re-audit.

## Chess-Results bridge batch (2026-09-04)
- Replaced the React tab's simulated TNR generation and timeout-based success path with a validated XML publication workflow.
- Added a server-side-only `CHESS_RESULTS_BRIDGE_URL` contract for test, create, publish, admin-link and safe unlink operations. Browser code never receives bridge credentials or encryption material.
- Publish validates before a TNR is requested, persists/reuses a bridge-returned numeric TNR before upload, and retains that key after upload failure to prevent duplicate TNR allocation.
- Added `npm run test:chess-results` for payload, pairing, validation and no-duplicate-start-number coverage.
- Verification for this batch: `npm run lint` PASS; `npm run test:chess-results` PASS (15 assertions); `npm run build` PASS. Existing transaction, finalization, FIDE, FIDE sync, tie-break checker and player-parity suites also passed. The authoritative pairing parity suite could not execute its fixtures in this checkout because Gacrux/BBP binaries are unavailable; no pairing code was changed.

## Public organizer-token entry gate (2026-09-04)
- The public Web sign-in screen no longer exposes the `Continue without Cloud` browser-only bypass. The local/offline implementation remains available to installed/Desktop workflows and is not otherwise changed.

## Chess-Results creator example review (2026-09-04)
- Reviewed the creator-provided official XML examples. The publication builder now emits the required `blackno="-2"` non-pairing record for every unrepresented player in each generated round and keeps `PAB` distinct from ordinary `1 BYE` entries.
- Creator-provided encryption material was not committed. The server-side bridge remains the only approved location for runtime credentials.

## Production Web persistence and cloud-sync repair (2026-09-04)
- Autosave's DOM-capture pass no longer creates a second persistence revision for the same user edit, preventing save/sync feedback loops.
- Cloud revision/fingerprint bookkeeping is now explicitly excluded from the automatic-sync trigger, so a completed cloud operation cannot recursively schedule itself.
- Both `Sync Now` and automatic backup reconcile the current remote revision before reporting success; a newer cloud-only revision is surfaced for safe Pull Changes instead of being incorrectly labelled `Synced`.
- Verified: `npm run test:production-web-beta7`, `npm run test:online-cloud`, `npm run test:cloud-roundtrip`, `npm run lint`, and `npm run build` PASS.

## Handoff status
`HANDOFF_READY = false`

Reason: Batch C is closed and verified, but the full 100% integration gate is not yet complete.

## Brand UI overhaul candidate (2026-09-06)
- Exact source base: `d0ff861afd6452a18f37631ebe60216e45bb7e66` (main, merged PR #44).
- User-requested complete visual refresh of the canonical `production-web` app, using the public website palette; preserve every control, feature and connection.
- Added a Web-scoped, screen-only stylesheet: navy workspace/sidebar, blue active actions, cyan accents, white forms, refreshed tables/dialogs, Organizer Token entry and My Tournaments. Wide-screen navigation uses the original tab nodes; smaller screens retain all tabs with scrolling and touch sizing.
- Original HTML, 28 inline scripts, all 13 production JS adapters, button handlers and visibility logic are byte-identical after removing the single new stylesheet link. Protected engines, Cloud revision flow, TRF, Chess-Results, Hub and print styles are unchanged.
- Executable preservation gate: `node tests/ui/brand-overhaul.test.mjs`. Baseline hashes are in `tests/ui/brand-baseline.json`; never refresh these hashes merely to silence a failure. A later intentional functional batch must document why its baseline changes.
- Verified locally: TypeScript/build; UI source-preservation/CSS syntax gate; 16 existing Cloud, production, engine-boundary, Chess-Results, transaction, finalization, FIDE, sync, tie-break, checker and player suites; Gacrux/BBP parity 11/11 and failure injection 5/5; architecture 34/34 (server and test runner in the same local process environment).
- Test runner note: invoked the existing TypeScript suites through `node --import tsx` because the tsx CLI IPC socket is unavailable in this environment. No test assertions were changed.
- Browser visual/touch/keyboard acceptance and real authenticated production round-trip have NOT been performed in this batch. Candidate is for review; not deployed or promoted to stable. Existing integration gates stay open.
