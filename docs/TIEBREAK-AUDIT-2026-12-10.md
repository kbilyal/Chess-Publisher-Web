# ChessPublisher Web tie-break audit

**FINAL GATE: BLOCKED.** The candidate corrects the findings below and the isolated simulations passed. The protected Gacrux checker still disagrees with Web on the interim Article 16.4.2 fixture. The public browser adapter caps the field at 400 players. The 500-player field completed with the same Gacrux source run natively. Native Windows Desktop and Safari acceptance require a different environment.

## Baselines and regulations

| Item | Verified revision |
| --- | --- |
| Live Web Companion and organizer build | [`16d4847d390954c4c6b5f71266a11100eca505c2`](https://github.com/kbilyal/Chess-Publisher-Web/commit/16d4847d390954c4c6b5f71266a11100eca505c2) |
| Candidate branch base from `origin/main` | [`8c903c48485e78bb7c8712453b25a7c556ee69fb`](https://github.com/kbilyal/Chess-Publisher-Web/commit/8c903c48485e78bb7c8712453b25a7c556ee69fb) |
| Desktop source pinned by the organizer build | [`a12084883fa8bd84f09a678e53f288cf780060fa`](https://github.com/kbilyal/ChessPublisher/commit/a12084883fa8bd84f09a678e53f288cf780060fa) |
| Web Full mirror | [`f720679652a429a343a4663c5efd06b55c9b6ec4`](https://github.com/kbilyal/ChessPublisher-Web-Full/commit/f720679652a429a343a4663c5efd06b55c9b6ec4) |
| Candidate branch | [`codex/fide-tiebreak-audit`](https://github.com/kbilyal/Chess-Publisher-Web/tree/codex/fide-tiebreak-audit) |

The live Companion reported the deployed SHA in its build metadata. The served organizer `workspace.html` and the generated baseline matched byte for byte, with SHA-256 `afbbdb7cf1d3859075868fdcb031562272f5ae4dd647ab31778c4ca52d695958`. The branch base adds the December FIDE rating list and deployment diagnostics above that release. [Live Companion metadata](https://web.chess-publisher.org/companion-build-info.json) · [Organizer workspace](https://chess-publisher.org/app/workspace.html)

Open development included `codex/cloud-first-web-workspace` at `56b02fd` and `codex/web-tec-tiebreak-release` at `34ce176`. The recent Cloud session and refresh branches were also checked before branching. The candidate starts from main so the audit can be reviewed independently of the open TEC and Cloud-first proposals. [Cloud-first PR](https://github.com/kbilyal/Chess-Publisher-Web/pull/132) · [TEC PR](https://github.com/kbilyal/Chess-Publisher-Web/pull/129)

The FIDE Handbook's C.07 index on 10 December 2026 listed the March 2026 text as current and the August 2024 edition as its immediate predecessor. No later C.07 amendment was listed. The reference uses the current text and official rating tables 8.1.1 and 8.1.2. The historical regression uses the uncapped dummy from August 2024 Article 16.4. [Current C.07](https://handbook.fide.com/chapter/TieBreakRegulations032026) · [August 2024 C.07](https://handbook.fide.com/chapter/TieBreakRegulations082024) · [Rating tables](https://handbook.fide.com/chapter/B022024)

## Simulation results

The seeded runner uses the generated organizer app, its production TRF builder, and its Gacrux 1.11.65 browser adapter. It validates game coverage, repeated opponents and repeat PABs. It checks BBP output on standard Dutch batches, with browser Gacrux validation for Baku. The separate 500-player lane supplies the organizer's TRF to the exact Gacrux bundle through native Python and feeds those pairings back into the browser standings.

| Lane | Tournaments | Paired games | Completed player-round standings | Score, value and contribution comparisons |
| --- | ---: | ---: | ---: | ---: |
| Chromium, randomized seeds 10000–10999 | 1,000 | 23,180 | 48,304 | 5,796,480 |
| Chromium, named browser scenarios | 11 | 4,213 | 8,449 | 1,013,880 |
| 500 players, native Gacrux with browser standings | 1 | 3,250 | 6,500 | 370,500 |
| **Swiss total** | **1,012** | **30,643** | **63,253** | **7,180,860** |

The 11 organizer scenarios cover 8/5, 9/5, 24/7, 51/7, 64/9, 100/9, 151/11, 250/11, 32/7 all draws, 64/9 high draws, and 128/9 Baku. The independent evaluator found zero differences in the counted comparisons. The browser lanes verify pending, completed and IndexedDB-restored views separately. These lanes include 37 numerical criteria per player per view and 12,261 independent ranking snapshots. The earlier native stress run used the 16-criterion evaluator and JSON restoration. PABs are counted as round entries. The separate Berger fixtures exercise even and odd Round Robin events and are outside the Swiss totals.

Unrated players, varied draw rates and rating-based win probabilities are deterministic. For the numerical rating comparisons, the synthetic event regulations specify a replacement rating of 1400. A separate fixture checks both the Article 10 exclusion rule and explicit exclusion of unrated opponents. Small DE groups use exhaustive completion of missing games. The randomized runner uses the other selected criteria when a group exceeds the bound for exhaustive DE. Dedicated DE fixtures cover complete, incomplete, recursive, repeated and priority-sensitive cases.

## Findings and corrections

| Regulation or flow | Baseline example | Candidate behavior |
| --- | --- | --- |
| 7.5 Progressive Score | After one win in a three-round event, PS was 3 | One finished round gives PS 1. Pending and future rounds add nothing. |
| 8.3 Fore Buchholz | One fixture gave FB 2 with the final pairing pending and FB 4 once the real result was entered | FB is 4.5 in both cases. The final pairing is projected as a draw and the projection updates the participant's dummy score too. |
| 16.2 and 16.3 | A full-point bye was classified as category 0. A player omitted after withdrawal contributed 0 to a former opponent, and that opponent had BH 3 on screen versus 4 in TRF. | Full-point bye is category 1. The absent player contributes 1 adjusted point for two completed unplayed rounds. The opponent has BH 4 on screen, in the round-scoped TRF calculation and in Chess-Results historical rows. |
| 16.4, edition handling | The same capped calculation was used for a February 2026 and a March 2026 event | Golden fixture BH is 7.5 under the August 2024 edition and 6.5 under the March 2026 edition. |
| 6.2 and 6.3 Direct Encounter | One incomplete group produced `4, (1=2=3)`. DE after BH could show players 1 and 2 as sharing first place despite the direct win. | Reapply DE to the unresolved subgroup and obtain `4, 3, 2, 1`. Build the DE display and sporting groups from the configured chain. |
| 8 and 14, Round Robin removal and SB cuts | Imported Buchholz could enter an all-play-all tie sequence. One SB-C2 example returned 1 after removing the smallest products. | Buchholz family is excluded. SB-C2 removes the opponents with the two weakest scores and produces 0. |
| 9.2, 14.5 and 15.2 Koya variants | In an odd Berger event a scheduled forfeit win gave 0 under both lowered Koya limits. Existing Round Robin menu entries could be dropped from the effective criteria. | Both variants give 1. The maximum is four games for five players and the scheduled forfeit counts. The existing Round Robin entries persist in the effective order. |
| 10, unrated opponents | A new event implicitly ranked players by ARO using the default substitute even without a saved rule. | The effective order requires a saved choice when unrated players are present. The selection remains visible in configuration. A saved zero means exclude unrated opponents. |
| Shared places and publication | Four equal players in the browser could become Hub ranks `1,2,3,4`, all with `equal=N` in Chess-Results. Selecting lot mode before drawing could assign separate places. | The Hub sends `1,1,1,1`. Chess-Results sends `N,J,J,J` in its existing protocol. Lot mode preserves shared places until a draw exists. |
| React standings and verifier snapshot | Pending entries could be sent as zero-score rounds and inflate completion. A configured zero-point PAB was read as one point. | Pending entries remain empty. A zero PAB stays worth zero. DE and sporting rank feed React, CSV, print and Hub outputs. |

### Independent checker findings

The browser checker received a round-scoped TRF and selected `PTS → BH → SB` and passed a complete scored fixture. Its August 2024 / March 2026 cutover is selected from the TRF event start date. In the interim 2026 fixture a player scores 1 point by PAB in Round 1 of 5. Article 16.4.2 says to cap the dummy at draw points times the number of rounds in the tournament, yielding `min(1, 0.5 × 5) = 1`. Gacrux 1.11.65 uses rounds played so far and reports 0.5. The fixture records the request, exact discrepancy and regulation as `checker-interim-cap.json`. The protected checker is unchanged. The separate TypeScript integrity checker also emits an obsolete-criterion warning for PS despite Article 7.5. That diagnostic remains open under the checker-core restriction. [FIDE C.07](https://handbook.fide.com/chapter/TieBreakRegulations032026) · [Pinned upstream source](https://github.com/OttoMilvang/TieBreakServer/tree/49b01e67ccb2f94945fa97b97ade66a35584b341)

## Coverage and open acceptance

- **Verified for standard individual Swiss.** BH, BH-C1/C2/M1/M2, SB and SB-C1/C2, WIN, WON, BPG, BWG, ARO and its four modifiers, PS and its two cut variants, FB and its four modifiers, REP, STD, AOB, AOB/F, TPR, PTP, APRO, APPO, RTNG/R, TPN/R and their base orderings. DE was verified as a ranking procedure. DE/P, mixed rating histories and custom cutoff combinations have narrower coverage than the base criteria. When an imported chain repeats the identical DE label, ordering uses each application and the displayed value is keyed by the label.
- **Verified for the exercised Berger fixtures.** Round Robin BH exclusion, SB/C1/C2 and Koya with relative limits. Round Robin rating and participant-record edge-case permutations have partial coverage. Swiss-only Buchholz and Fore Buchholz are unavailable for Round Robin ranking.
- **Compatibility and unsupported cases.** The pinned browser accepts some imported TUNX criterion labels and has legacy additional computations, including recursive rating performance, special color points and opponent rating sum. Independent mathematical certification of the custom definitions and parameters remains open. Team-specific board and match criteria, general alternative scoring, and historical C.07 editions before August 2024 are outside the verified profiles.
- **Persistence and exports.** Chromium passed the isolated organizer workspace smoke with mocked Google and Cloud, concurrent device synchronization, offline/reconnect recovery, and private checkpoint/publication boundary checks. The print regression passed matching TXT preview/download/print and generated PDFs. Fixture publication validated local Hub JSON and Chess-Results XML. TRF16/TRF26, Cloud roundtrip, Companion contracts, and the protected sync freeze guard passed.
- **Desktop and native browsers.** The pinned Desktop-derived browser baseline reproduced the arithmetic differences. Linux Desktop/Web pairing parity returned 11/11 fixtures and five error-injection passes. The legacy desktop snapshot/adapter tests passed. Native Windows Desktop calculation and native Safari are **BLOCKED** in this Linux environment.
- **Browser size limit.** The 500-player production browser request is **BLOCKED** at the existing 400-player validation limit. Native Gacrux completed all 13 rounds and BBP checked them. The 128-player accelerated lane used Baku and the browser's Gacrux checks. BBP does not cover that accelerated configuration here.
- **Publication isolation.** All audit tournaments are labeled TEST ONLY, storage is isolated, and publication is mocked or examined as a local payload. Production customer accounts and real tournament records were excluded. No simulated tournament was published.

## Browser and performance evidence

Chromium passed the full organizer workspace and export suites at desktop and mobile widths. Firefox and WebKit passed the golden standings and checker tests. WebKit ran through Playwright's Linux WPE build with libraries installed in the audit workspace. Native Safari remains **BLOCKED**.

The original 1,000-seed comparison found 95,568 Progressive Score differences across the intermediate and restored snapshots. The corrected run found zero. The 151- and 250-player performance runs used the same seeds and comparison harness. They made 529,320 comparisons per build. The baseline had 40,895 differences, mainly from PS and FB. The candidate had zero.

| Measurement on the 151- and 250-player fields | Baseline | Candidate |
| --- | ---: | ---: |
| Recalculate standings, median / p95 | 171.0 / 470.5 ms | 67.4 / 135.8 ms |
| Insert a batch of synthetic results, median / p95 | 15.2 / 53.5 ms | 6.8 / 13.9 ms |
| IndexedDB write, read and restore, median / p95 | 7.4 / 18.2 ms | 6.8 / 12.6 ms |
| Browser JS heap used at end | 26.5 MB | 23.3 MB |

The timings are observations from the shared Linux host. The result batch metric measures model writes across Playwright and omits operator interaction and network latency. The isolated Cloud smoke observed a 2.507 s refresh with an injected 150 ms snapshot response delay and one snapshot fetch.

The counted mathematical suites include 40 existing tie-break assertions, 13 integrity-checker assertions, 7 new React tests and 21 golden cases in each of Chromium, Firefox and WebKit. All 123 counted cases passed. Transaction and finalization suites passed 14/14 and 30/30. The former production artifact failed 13 of the 19 cases run against it. Its failures are evidence for the corrections and are excluded from candidate totals.

The first PR matrix failed during installation because `ubuntu-latest` selected Ubuntu 26.04, which the pinned Playwright does not support. The audit job now uses Ubuntu 24.04. A separate Companion job rejects any diff under `src/engine/`, including the two standings and export files in this audit. That release guard remains in force. The Companion FIDE browser fallback job also timed out waiting for its fallback notice. The local FIDE database regression passed 25/25, with complete-list and monthly refresh checks passing. [Draft PR checks](https://github.com/kbilyal/Chess-Publisher-Web/pull/138/checks)

## Reproduction

Use Node 24, Python 3.12 and the production build scripts. Install Playwright into an isolated folder and use the local app origin:

```sh
npm ci
npm install --prefix .git/audit-browser --no-save playwright@1.58.2
.git/audit-browser/node_modules/.bin/playwright install chromium firefox webkit
bash deploy/public-site/pairing-preview/build.sh .git/tiebreak-audit/engine
bash deploy/public-site/desktop-web/build.sh .git/tiebreak-audit/site/app .git/tiebreak-audit/engine
python -m http.server 8793 --bind 127.0.0.1 --directory .git/tiebreak-audit/site
```

| Purpose | Command |
| --- | --- |
| Quick smoke | `npm run test:tiebreak:audit:smoke` |
| Deterministic suite | `npm run test:tiebreak:audit:regression` |
| Randomized suite | `npm run test:tiebreak:audit:random` |
| Reproduce seed 10042 | `AUDIT_SEED=10042 AUDIT_COUNT=1 npm run test:tiebreak:audit:random` |
| Named fields through 250 | `AUDIT_MODE=supported node tests/tiebreak-audit/simulate.mjs` |
| Browser and mobile | `AUDIT_BROWSER=webkit AUDIT_MOBILE=1 npm run test:tiebreak:audit:browser` |
| Desktop contracts | `npm run test:tiebreak:audit:desktop` |
| Standalone large-field measurements | `npm run test:tiebreak:audit:performance` |
| Native 500-player measurement | `AUDIT_MODE=extreme AUDIT_NATIVE_GACRUX=.git/tiebreak-audit/engine/runtime/gacrux.zip node tests/tiebreak-audit/simulate.mjs` |

For the native lane, install NetworkX in the Python environment used by `AUDIT_PYTHON`. For the pinned Desktop-source arithmetic comparison, generate the same app directory at the production SHA in an isolated worktree and run the golden command against that baseline server via `AUDIT_URL`. The known baseline discrepancies are expected to fail. The browser-specific Linux libraries can be installed with Playwright's browser dependencies on a provisioned test runner. The workflow retains reports, raw checker evidence, seeds and first-failure fixtures in CI artifacts.

## Changed areas

The organizer patches are in `deploy/public-site/desktop-web/build-workspace.py`. The React calculation and shared-rank consumers are in `src/engine/tiebreaks.ts`, `src/types.ts`, `src/components/StandingsTab.tsx`, `src/components/PrintDocumentModal.tsx`, `src/engine/exportFormats.ts` and `src/cloud/publicHubSnapshot.ts`. The simulator, independent reference, official rating tables and golden fixtures are under `tests/tiebreak-audit/`. Test entry points are defined in `package.json` and `.github/workflows/tiebreak-audit.yml`. Gacrux, BBP and checker core files are outside the diff.


## Post-audit remediation candidate — verification pending

The original report above preserves the evidence from the initial audit. Follow-up changes on this draft branch:

- CP-TB-2026-01: pin the same Gacrux upstream commit and apply Article 16.4.2 only to a separate standings-checker module. The original `gacrux/tiebreak.py` and pairing source remain byte-for-byte upstream. The generated ZIP includes the local patch identifier and upstream SHA. Build fails if the exact patch context changes.
- Browser golden fixtures now require interim BH = 1 for the PAB in Round 1 of 5, final BH = 0.5 for a one-round event, and rejection of a deliberately wrong interim expectation. The checker still calculates its own values.
- The TypeScript integrity checker no longer flags Progressive Score as obsolete; Article 7.5 allows it.
- Browser adapter candidate limit is 500, with the full 500-player 13-round tournament required in the Chromium named CI lane, rather than a native substitute.
- The Companion FIDE fallback browser test now matches the exact rendered status message (the old test expected “or”, while the component says “and”). The forced API failure, actual local database results, exact-ID and directory fallback assertions remain.
- The Companion production-candidate protected-core rule has not been weakened. Its broad `src/engine/` exclusion remains an unresolved release-policy blocker for this audit. Native Safari and Windows Desktop acceptance are still outstanding.

**FINAL GATE: BLOCKED pending results and protected-core/native acceptance.** None of the follow-up changes is certified by the earlier audit results. No merge or deployment was performed by this remediation.
