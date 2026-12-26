# Web organizer registration and presets

After creating or opening a tournament, choose Files → Tournament presets…, Files → Import from Excel / CSV… or Files → Spreadsheet reports…. The original Import Players command remains available for other formats.

In Tournament Setup, open Tournament presets to preview a template or saved configuration. Apply only to an empty, unpaired event. Export JSON to move a preset between browser profiles. Storage is scoped to the current organizer and browser. Clearing site data can remove saved presets. Player data and credentials are excluded from the preset format.

In Registration, use Spreadsheet or Import Players. Pick a sheet, review the header and mappings, then validate. Mapping presets describe columns only. Review all warnings, select any updates and confirm. Undo import works in this session until the roster changes or the event is paired or published. Resolve ambiguous identities before importing. Newer rating lists never imply consent to replace tournament ratings.

Spreadsheet reports provides filtered lists, player cards, cross-tables, CSV, Excel and browser printing. In Standings, configure prize priorities and local classifications. The organizer retains shared places and flags unresolved ties at the cutoff. Resolve these according to published regulations. Cash splitting is outside this tool.

## Release verification

The public site builds deploy/public-site/desktop-web against the pinned desktop snapshot. It differs from Web Full in authentication, persistence, FIDE cache, historical corrections, printing and tie handling. Preserve these production paths. No change to Gacrux, BBP, Cloud transport, protected sync, external publication or the native apps.

In addition to the public site workflow checks, run both tests/arbiter test files with Node. Run the existing smoke.mjs against a local build using CP_ARBITER_SIM=1 for the tournament simulation or CP_ARBITER_SCALE=1 for timed registration. Use CP_ARBITER_SMOKE=1 CP_ARBITER_FAILURE=1 for write failure recovery. These use synthetic data and mocked remote services.

Chromium timings in ms on a shared two-CPU runner include UI and persistence. Workload varied between samples. These are observations, not latency guarantees.

| Players | XLSX to preview | Sort and filter | Confirm to summary | Undo |
|---:|---:|---:|---:|---:|
|20|2646|556|1158|1918|
|100|1828|1020|2094|2357|
|300|2298|795|4055|2692|
|500|1166|340|2581|3528|
|1000|1757|358|3803|9918|

The registration-only refresh skips recalculating hidden standings and repeatedly building the next-round table. The Pairings tab builds that table when opened. The test verifies every registered row, a successful undo and no newly generated drawing-of-lots values. Large tables and snapshots still incur main-thread work. Follow up on large-event undo latency and end-to-end remote save measurements. No full Swiss-Manager equivalence or regulatory certification is implied.

Rollback by reverting the release commit and rerunning Deploy Public Website. Preserve tournament JSON and export saved presets before switching to an older client. No database migration is required.
