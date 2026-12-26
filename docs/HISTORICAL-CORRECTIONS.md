# Historical corrections on Web

The pinned beta.68 unlocks a previous round based on result completeness and beta.60 patches TRF slots separately. Replace the unlock with one confirmed game change. Preserve liveBoards order, keys, opponents, assignments, history and results elsewhere. Use reported timing, require review for uncertainty, reconstruct prior inputs for verification only, and project rating overrides only into a complete, explicitly requested rating report. Run the existing critical checkpoint and restore on failure.

## Tie-break parity defect

Seed 10063, round 3, player 6 reproduced SB-C2 of 0 instead of 1 after a forfeit. Article 16.5.1 prioritizes the lowest voluntary unplayed round contribution if equal to the least significant value. Apply the same rule again for the second cut under 16.5.2. The independent reference already expects this.

## Web implementation and release checks, 26 December 2026

Use Tournament Setup → Policy and deadlines to set the policy. In Pairings select a round and game, then Correct Result… or use the row context menu. Round status records actual publication, start, finish and completion times. Generated and fully entered are different states. Record the time the Chief Arbiter was told, or the stage, and confirm any required review. A reversal is another correction on that game. The active round button returns to the latest Swiss pairing or first unfinished Berger round.

The organizer build imports corrections.js, correction-ui.js and correction.css from deploy/public-site/desktop-web. build-workspace.py patches the pinned browser snapshot and workspace-ui.js locates the buttons on the Web toolbar. The guest portal, sync implementation and Gacrux are unchanged. Existing JSON needs no eager rewrite. Optional pairings.corrections holds the policy, times, generation history offsets and audit events. The composed game key uses round and both immutable player keys within a tournament. Explicit reset archives affected events. The selected board number is audit information only. Corrections enter the existing critical checkpoint, recheck the preview, recalculate with the same standings and prize functions, force a save and restore on failure. Browser edits are serialized with Cloud activity.

Official changes update one board. The Swiss historical verifier reconstructs prior results for its own round without replacing live pairings. Normal pairing input follows the official boards. Rating-only events are projected into a full rating report after recorded completion, including the independent TRF26 comparison. A single TRF cannot express two results in one slot. Keep the official report separately. Existing legacy rating entries must be reconciled before using the new projection. No result or report is automatically published.

### Authority

- [FIDE Swiss handling, 4.3–4.4](https://handbook.fide.com/chapter/GeneralHandlingRulesForSwissTournaments202602) covers notification, later pairing and rating-only changes. Equality boundaries, missing information and final-round cases require review. The feature never changes published pairings.
- [Basic Swiss rules](https://handbook.fide.com/chapter/C0401202507) and [Dutch](https://handbook.fide.com/chapter/C0403202602) govern opponent, colour, float and bye inputs. [Tie-break rules](https://handbook.fide.com/chapter/TieBreakRegulations032026) cover unplayed rounds and repeated cuts.
- [Standard](https://handbook.fide.com/chapter/B022024) and [Rapid and Blitz](https://handbook.fide.com/chapter/B02RBRegulations2024) exclude unplayed games and require a report to the Rating Officer. The [TEC TRF26 specification](https://tec.fide.com/trf-2026/) and [TRF16 format](https://www.fide.com/FIDE/handbook/C04Annex2_TRF16.pdf) inform the existing writers. Local validation does not establish server acceptance.

### Executed checks

| Group | Status | Evidence and scope |
|---|---|---|
| A | PASS | npm run test:corrections, 13 Node cases across timing, policies, reversals, preservation and isolation |
| B | PASS | 72 ordered transitions between the nine game options, checked against independent pairs of points. Requested bye changes and PAB rejection tested separately |
| C | PASS | Exact equality of live board arrays including manual swaps, requested byes and allocated byes. Separate partially entered UI fixture |
| D | PASS | Independent reference.mjs and rank comparison, 27 golden examples, 68 prize checks in requested mode. No differences in the seeded correction runs |
| E | PASS | Nine-round Swiss. Compared round 8 and 9 inputs and outputs with and without overrides. Both formats checked for win, draw and forfeit changes. Downloaded strict rating files with a double forfeit and verified official result isolation |
| F | PASS | Corrected vs independently assigned fixed history gave identical next Gacrux TRF and pairing output |
| G | PASS | Chromium IndexedDB round trips, cancellation, stale edit, injected failed commit and rollback. Existing save and Cloud suites also ran |
| H | PASS | Seeded counts below. The 500-player pairing step ran native Gacrux because the Web adapter limits generation to 400 |
| I | PASS | Berger 10, 11, 20 and double 10. Compared schedules, scores and SB against an independent reference |
| J | PASS | Playwright in the generated Web organizer, 1280 × 720, light and dark, context menu, Escape, result hotkey, both scopes, policy persistence, deadline, history, resuming play. Native XCUITest is outside this Web project |
| K | PASS | Browser service timings below |

Local clean npm ci, lint, Vite development-mode build, production build and 26 npm test scripts passed. Architecture 34/34, parity 11/11 and failure injection 5/5 used BBP v6.0.0 compiled for macOS. The bundled Linux executable cannot run on macOS. The pinned Desktop TRF test, eligibility 16/16, beta.79, beta.96 Freeze Guard, checker metadata and phantom conflict checks passed. Chrome FIDE cache, PDF and organizer smoke passed. The manual-order rollback golden test intermittently observed a third persistence call instead of two under load. Restored places and audit were correct. The assertion is unchanged. Rerun this gate on release candidates.

### Seeded Swiss evidence

| Run | Tournaments | Games generated | Changes | Rating only | Board records compared | Standing rows checked | Tie-break values | Failures |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 10000–10999 | 1000 | 23180 | 2000 | 333 | 50648 | 169068 | 6255516 | 0 |
| Size matrix | 6 | 5675 | 12 | 1 | 11390 | 36442 | 1348354 | 0 |

Counts of rows include pending, completed and restored states plus the corrected and reopened final snapshots. Generated game counts exclude PAB and precede the manual interventions. Size seeds equal 20000 plus player count for 20/5, 51/7, 100/9 accelerated, 201/9, 300/9 and 500/11. Seeds 10063, 10424, 10748 and 10792 are retained for SB-C2. The random audit uses the browser Gacrux checker. Separate parity fixtures exercise BBP. A browser module fetch failed once under concurrent load. Increasing the local HTTP accept queue and repeating the entire affected batch succeeded.

### Apple M4, Chromium

One service sample in ms per size. Preview includes the projected score read, refresh and return time measure the synchronous calls, and persistence measures IndexedDB only. The bounded browser heap estimate was 24.5 MB for each sample. It is not a peak or a per-operation allocation.

| Players | Scope | Preview | Recalculate | Refresh | Persist | Return |
|---|---|---:|---:|---:|---:|---:|
|100|Rating|0.4|14.0|16.7|0.7|3.1|
|300|Official|0.7|32.3|36.5|1.3|6.3|
|500|Official|1.3|60.4|66.2|2.1|11.2|

### Reproduction and limits

Run npm run test:corrections. With the generated app served and AUDIT_PLAYWRIGHT and AUDIT_URL as in the repository browser audit, run node tests/tiebreak-audit/simulate.mjs with AUDIT_MODE set to ui-corrections, engine-corrections, correction-regression, correction-size or correction. For correction set AUDIT_SEED=10000 and AUDIT_COUNT=1000. Set AUDIT_NATIVE_GACRUX=engine and AUDIT_PYTHON to a Python with the engine dependencies for 500 players. The isolated local runs used AUDIT_SKIP_BBP=1 for simulations.

NOT RUN for live federation submission, external publication of corrected results, real-account concurrent edits, full browser process restart, and all combinations of withdrawals, re-entry and imported nonstandard codes. Test data stayed local. The independent score oracle covers standard individual scoring. Arbitrary custom scoring, team formats and rating overrides of unusual or administrative results are outside this verified scope. Missing historical timings require declarations. Imported TRF alone does not carry the private audit trail. Use the tournament JSON for recovery. No claims of FIDE endorsement.
