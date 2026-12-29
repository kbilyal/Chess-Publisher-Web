# Production Parity Matrix

## Shared publishing tab, public player performance and homepage (2026-12-29)

Based on Web main `f52505d`; Web Full `f7206796` checked. The existing Hub publishing card moved from Export to Hub & Chess-Results (Publish on phones). Primary publish/update, public link and copy actions are visible; regulation, restore/delete and account-scoped publication list are collapsed. Auth-clear discards the publication list and invalidates outstanding list requests; existing authorization and publication implementation remains unchanged. Public player history retains the existing rating analysis and desktop table, with a compact mobile round list including board, opponent, colour, result and rating delta; alphabetical and prize player links open the same inspection view where a published player ID is available. Redesigned homepage keeps Mac download, Web Portal and Browse tournaments prominent.

Local Chromium marketing (320/390/768/1440), public Hub detail (320/390/430/768/1440), and actual read-only 228-player public snapshot (390px) passed. Pinned Desktop workspace FIDE cache, PDF export, full organizer browser smoke including combined Hub/Chess-Results publishing with fixture services, TRF26/FIDE eligibility, architecture 34/34, pairing, transactions, round finalization, FIDE, desktop beta.34, Cloud roundtrip and Freeze Guard passed. The full integration gate remains open: no real Google sign-in or live tournament mutation was performed; no authorization, Worker, data migration, engine, native Mac or Companion source changed. Release requires PR CI and live page/asset verification.

## Compact public tournament detail views (2026-12-29)

Web main `bb59cc3` and Web Full `f7206796` checked before release. Six live workspace JS/CSS assets matched the existing source. Prior public workflow 52405320952 succeeded; Companion build metadata reported `96b1ffa`. Read-only detail views passed new browser smoke at five widths, plus actual public 228-player snapshot at 390px. Lint/build, architecture, pairing parity, transactions, finalization, FIDE, Desktop beta.34, snapshot/regulations/publication order and active SYNC Freeze Guard passed. No changes to protected paths. Production deployment requires PR CI and live version/hash checks. Scope excludes private account/access control changes and real Google verification; the existing full integration gate remains open. Restore previous successful site assets and revert the patch commit if necessary, since the deployment materializes live assets.

## Compact public Tournament Hub (2026-12-29)

Public Web main `21b83d7` and Web Full `f7206796` checked before release. Local generated workspace and existing runtime passed Chromium and SYNC Freeze Guard. Public directory/test/marketing changes alone are released; no authentication, Worker, data migration, engines, Companion or native Mac change. A distinct two-account Worker fixture candidate remains local pending live auth acceptance. Public-site CI and post-deploy live asset/page verification are mandatory; revert this release commit if the new layout or any unchanged public entry regresses.

## Spreadsheet registration and reusable presets (2026-12-26)

Public organizer candidate based on 9bb5940. Companion metadata and the previous successful public deployment 51923685362 identify 975b6b6d. Live host, workspace UI, registration, autosave and correction scripts matched the checkout before changes. Web Full origin is f7206796. See [release verification and rollback](docs/ARBITER-IMPORT.md).

## Historical result corrections on Web (2026-12-26)

Local release base 5308b07, Web Full f7206796. Ten served workspace assets matched Web main. Companion reported f65d31d, the latest successful public site build 51063069249 recorded Worker version 1a05c54f-db06-4dad-aab4-72102d0f20ea. The [checks and limitations](docs/HISTORICAL-CORRECTIONS.md) apply to the generated organizer only. Rollback by reverting the release commit and verifying the prior assets. Retain the JSON audit history before opening corrected events in an older version.

## Mac organizer sign-in (2026-12-22)

Web main 81b8279 and Web Full f7206796 were checked. Eight live workspace assets matched main, Companion reported ebdbf20 and public deployment 50764896652 succeeded. The isolated Mac page passed five handoff tests, Freeze Guard and its companion checks, lint, build, architecture (34/34), parity, transactions, finalization, FIDE, desktop beta.34, cloud roundtrip, online cloud and Safari tests. The generated workspace passed the pinned TRF and eligibility checks and Chrome FIDE, PDF and full workspace smoke tests. Live Google consent requires a user. Rollback by reverting the isolated page commit.

## Gacrux 1.12.66 release baseline (2026-12-21)

Public Web main was `b42f8e7` and Web Full was `f7206796`. Eight live workspace assets matched main byte for byte. The deployed browser archive contained 1.11.65. Both the custom and direct Worker health endpoints reported 1.9.57. Companion reported `5c83f55` and its index matched the published SHA-256 `12e482231d34db0b6e658cb38d089967016fd833c47a04ad7f63a24998580c2f`.

Only merge the reviewed candidate after all PR checks pass. Verify the running app with a disposable fixture, compare the released archive members with the tested build and require version 1.12.66 from both Worker endpoints. If the rollout regresses, revert the release commit and verify the preceding runtime versions. No database migration is involved.

## Safari/WebKit strengthening, printing restoration & dialog footer fix (2026-12-20)

- Release candidate is isolated directly on public Web `origin/main` `25f74be` (live baseline verified byte-for-byte across all 8 checked `/app/` assets matching `25f74be`, and `https://web.chess-publisher.org/companion-build-info.json` reporting `03260c90c61ff7613ec8891ec70d0f530cbcadc8`). Web Full `main` remains `f720679652a429a343a4663c5efd06b55c9b6ec4`. Dirty `codex/gacrux-1-12-66` changes are excluded.
- Active beta.96 r4 SYNC Freeze Guard passes; `production-web/*`, `SYNC-FREEZE-v1.06.00-beta.96.json`, `tests/ui/brand-baseline.json`, `engine/gacrux/*`, `workers/*`, and protected `src/cloud/*` remain byte-identical to `origin/main`.
- Pre-push verification in the isolated release worktree runs `npm ci`, Freeze Guard, `npm run lint`, `npm run build`, `npm run test:safari`, `npm run test:standings-export`, all `deploy-web.yml` suites, pinned `a1208488` workspace build (`TRF26-RATING-EXPORT.cjs` + `FIDE-ELIGIBILITY-REGRESSION.js` 16/16), and real-Chrome `fide-cache-smoke.mjs`, `pdf-export-smoke.mjs`, and `smoke.mjs`.

## Standings, Special Prizes & Safari PDF export release check (2026-12-20)

- Release candidate is based on public Web main `ba8ae53` (pre-deploy live baseline verified at `12fda5c` byte-for-byte across all 8 checked `/app/` assets and `https://web.chess-publisher.org/companion-build-info.json`; full local verification ran on `a0a811f` prior to doc-only rebase onto `ba8ae53`). Web Full main remains `f7206796`. Dirty `codex/gacrux-1-12-66` edits were excluded from this release.
- Candidate SHA-256 hashes:
  - `deploy/public-site/desktop-web/pdf-export.js`: `d5a1cc3da8ad85ac675fb1c0f4ea0485d5f65569b7e3c217370b10e040d7c889`
  - `deploy/public-site/desktop-web/pdf-export.css`: `7cb277d6e50f6c0b0ce3b4093d4b24f39292194d5773bd756c39045c3cf2fb32`
  - `deploy/public-site/desktop-web/build-workspace.py`: `8c0cf279654db825d86f484a6f2392ea09d10f4eaf58ba13171a3269f728f368`
- Local gates passed: active beta.96 r4 SYNC Freeze Guard (`PASS`), `beta79`/`beta96`/`phantom-conflict` contracts, `npm run lint`, `npm run build` + Companion artifact checks, 27 Node/TS & UI suites including `test:standings-export` (6/6), generated `/app/` workspace `TRF26-RATING-EXPORT.cjs` + `FIDE-ELIGIBILITY-REGRESSION.js` (16/16), real-Chrome `fide-cache-smoke.mjs`, `pdf-export-smoke.mjs`, `smoke.mjs`, and `AUDIT_MODE=golden` (27/27).
- Chromium/Firefox/WebKit browser audit runs in CI (`Standings and FIDE tie-break audit`). Physical macOS/iOS Safari print-dialog manual spot-check remains a post-deploy check.

## Gacrux 1.12.66 local candidate (2026-12-17)

Public Web main was `5ff2fc5` and Web Full main was `f7206796`. The [public deployment](https://github.com/kbilyal/Chess-Publisher-Web/actions/runs/48938386599) and [Companion metadata](https://web.chess-publisher.org/companion-build-info.json) identified `463bbf6`. The live Companion index matched SHA-256 `0f2a6d36242f85d92fdc7e308312eee61c553630dac1fb2cd0f4211c4c0bf2a2`. Web host.js, login.mjs, login.css, workspace.css, autosave.js, engine-adapter.js and pairing-format.mjs matched their release blobs. The live browser adapter used 1.11.65 and [Worker health](https://engine.chess-publisher.org/api/engine/health) reported 1.9.57.

The [local checks](PROJECT-STATE.md) cover browser pairing and standings, Node, BBP, the Worker dry run and local HTTP 200, 401 and 403 boundaries. The SYNC Freeze Guard passed. The Companion pull-request guard disallows changes to the protected engine and TRF paths outside its existing PR-specific exception. It was left intact. Protected-core review and post-deployment checks remain open. No push or deployment was performed.


## Web menu icon release check (2026-12-06)

- The icon candidate is based on public Web main `4b2beb1`. Web Full main is `f7206796`. The live Web workspace matched all six checked assets from `60e6c6a`, including `workspace.css` at SHA-256 `bdeb3614adab0cf2c8520144d00c3c9f9aaeb96805182579f6fedb87d2e08113`. Arbiter Companion reported `4b2beb1`. [Public site baseline](https://github.com/kbilyal/Chess-Publisher-Web/actions/runs/47555589861) · [Companion baseline](https://github.com/kbilyal/Chess-Publisher-Web/actions/runs/47560319712)
- The generated-workspace smoke verified all 25 menu icons at desktop and phone widths. Lint, build, paired-engine and Cloud regressions, and the active SYNC Freeze Guard passed. The candidate `workspace.css` SHA-256 is `d06719542f62647d3c6fa7b752c18e33b0e50ca54d2d1090829296329e05bb59`.

## Companion stability release check (2026-12-05)

- The Companion candidate is based on public Web main `95cf890`. Web Full main remains `f7206796`. The Companion release targets GitHub Pages from Chess-Publisher-Web. [Public Web main](https://github.com/kbilyal/Chess-Publisher-Web/commit/95cf8908d266d124318fffec8ed922b2a2a1d747) · [Web Full main](https://github.com/kbilyal/ChessPublisher-Web-Full/commit/f720679652a429a343a4663c5efd06b55c9b6ec4)
- Both live sites report or match release commit `60e6c6a`. The public workspace's `host.js`, `login.mjs`, `login.css`, `workspace.css`, `autosave.js` and `engine-adapter.js` matched the released Git blobs byte for byte. The live Companion index matched SHA-256 `2630af1fd7823f7234e7a4a4ca24beafd376f11995fbe40dfc4646b5b9011737` in its deployment metadata. [Public site workflow](https://github.com/kbilyal/Chess-Publisher-Web/actions/runs/47555589861) · [Companion workflow](https://github.com/kbilyal/Chess-Publisher-Web/actions/runs/47555589897) · [Live Companion build metadata](https://web.chess-publisher.org/companion-build-info.json)
- The active SYNC Freeze Guard, its checker provenance and conflict checks, and the production API role boundary passed. The earlier real-account and native Windows acceptance verifies Cloud revision handling. The isolated browser-to-Desktop fixture covers the Companion fixes. On the live production baseline, a guest submitted board 1 (QA, Alpha–QA, Charlie) as `1 - 0` in the private, unrated `Arbiter Companion Release QA 2026-12-05` test tournament. Cloud advanced from r8 to r9 and the Web main arbiter received the score automatically. A second live guest submission recorded a draw on board 2 (QA, Delta–QA, Bravo) at Cloud r11. The Web main arbiter displayed both scores, and the organizer reported two pending results awaiting Desktop download. The exact candidate passed the isolated browser-to-Desktop regression. The owner paused Windows Desktop releases on 2026-12-05. This release covers the public Web workspace and results-only Companion. Native Windows delivery and acknowledgement are deferred.

## Public workspace release check (2026-12-05)

- The Cloud conflict banner candidate is based on public Web main `8a95b155`. Web Full main is `f7206796`. The public site deploys from Chess-Publisher-Web. [Web Full main commit](https://github.com/kbilyal/ChessPublisher-Web-Full/commit/f720679652a429a343a4663c5efd06b55c9b6ec4)
- The six live workspace assets (host, login script and stylesheet, workspace stylesheet, autosave and engine adapter) match the published `7bca4152` artifacts byte for byte. The release workflow and live workspace check succeeded for that deployment. [Public site deployment](https://github.com/kbilyal/Chess-Publisher-Web/actions/runs/47531949494)
- The active beta.96 r4 Freeze Guard passes on this candidate using the baseline adopted in `19e1b29`. The older protected hash failure below is historical. The 28 November acceptance report confirms real Google sign-in with two accounts, session isolation and sign-out, plus native Windows Cloud revision and restore handling. The 25 November report records an authenticated stale-edit conflict that retained both copies. The candidate's Chromium fixtures cover the new review and dismissal behavior, checkpoint rollback and Cloud retry. [Current baseline adoption](https://github.com/kbilyal/Chess-Publisher-Web/commit/19e1b2913456e3b2831637614edf42c5a208305c) · [Two-account and Windows acceptance](https://github.com/kbilyal/ChessPublisher-Web-Full/commit/45bc94c3084b2c71f21c3f7e5ffef8d7875b56b5) · [Authenticated conflict preservation](https://github.com/kbilyal/ChessPublisher-Web-Full/commit/34477a7affa48daca17fa87aaa402c7bb19d1285)

## Production parity audit (2026-11-24)

The [final SYNC verification report](docs/FINAL-SYNC-VERIFICATION-2026-11-24.md) records the follow-up local changes, current evidence, and remaining release blockers.

24 ноември 2026 г. · Публична базова линия `779b78b533b8338e1114816e6fb3828bcd35c4d2`. Локалният кандидат е върху `d8e8589c86fb0d8e8ddfa289e61f194950e6747a`.

## Git и production

| Компонент | Източник | Наблюдавано състояние |
| --- | --- | --- |
| Публичен сайт, Web портал и Tournament Hub | `Chess-Publisher-Web/main`, `779b78b` | Cloudflare версия `cdc1ee6b-843c-444d-ba76-1c3a22e4abad`, 100%. [Deploy Public Website 45389748925](https://github.com/kbilyal/Chess-Publisher-Web/actions/runs/45389748925) · [Verify public Hub 45390147362](https://github.com/kbilyal/Chess-Publisher-Web/actions/runs/45390147362) |
| Arbiter Companion | `Chess-Publisher-Web/main`, `779b78b` | GitHub Pages deployment `8027240849`, success. Имената на живите JS и CSS bundles съвпадат с локалния production build. [Run 45389748800](https://github.com/kbilyal/Chess-Publisher-Web/actions/runs/45389748800) |
| Hub API | Cloudflare `chess-publisher-hub-api-beta` | Версия 82, `e0d3be98-f055-4673-b729-70d0f55dcb72`, 100%. Git SHA на активната версия остава NOT VERIFIED. Последният успешен основен Hub API workflow от `ddf318ce` и Freeze baseline от `b2ad2cba` са исторически записи. Независимият read-only audit потвърди auth, bridge и cloud маршрути в живия код. [Hub deploy 34261713466](https://github.com/kbilyal/Chess-Publisher-Web/actions/runs/34261713466) · [SYNC Worker 34516377753](https://github.com/kbilyal/Chess-Publisher-Web/actions/runs/34516377753) · [Audit 45463740186](https://github.com/kbilyal/Chess-Publisher-Web/actions/runs/45463740186) |
| Chess-Results Worker | `Chess-Publisher-Web` | Активна Cloudflare версия `318f3431-0ef1-460f-92c4-c7ca973bb2ca` на 100%. Последен успешен workflow за `84f31450744b556fec12e150a30b293c09a223cf`. [Run 45064157758](https://github.com/kbilyal/Chess-Publisher-Web/actions/runs/45064157758) |
| Web Full | `ChessPublisher-Web-Full/origin/main` | Remote `9fdd8050a7b3ede30342c87f80946728bb698ffe`, локален връх `65ffad8852b8d9d37d402ad649de0f5891b20724`, 1 commit напред. Последният локален commit е идентифициран по съдържание. Git авторът `kbilyal` сам по себе си не доказва кой агент го е създал. [Verify Web Full 45266395510](https://github.com/kbilyal/ChessPublisher-Web-Full/actions/runs/45266395510) |
| Защитен SYNC | `Chess-Publisher-Web/main` | Публичният deployment commit и локално провереният `origin/main` се разминават с одобрения Freeze по два Git blobs. [Freeze Guard 45389748752](https://github.com/kbilyal/Chess-Publisher-Web/actions/runs/45389748752) |

Сервираните `/app/host.js`, `/app/login.mjs`, `/app/login.css` и `/app/workspace.css` съвпадат байт по байт с blobs от публичния deployment commit. Живият и локално генерираният `workspace.html` имат еднакъв SHA-256 след нормализиране на редовете, cache ключовете и добавения Cloudflare скрипт. Кандидатът е изграден от каноничния Web checkout. Локалният Web Full commit и работното дърво са отделни контролни точки.

## Функционалности

**PASS** се отнася до посоченото доказателство. **WARNING** обозначава ограничен обхват или остатъчен риск. **NOT VERIFIED** означава, че пълният поток за съответната среда не е изпълнен.

| Функционалност | Production преди промяната | Локален кандидат |
| --- | --- | --- |
| Google Authentication и SSO | WARNING · конфигурацията и анонимното `/api/auth/me` отговарят, реален вход не е изпълнен | PASS · Chromium с Google fixture, cookie сесия и продължаване към Companion |
| Индивидуално Cloud пространство | NOT VERIFIED · операция с реален тестов акаунт липсва | PASS · Cloud roundtrip и изолирани синтетични данни |
| User Isolation | NOT VERIFIED · две production тестови самоличности | PASS · двама Google потребители в изолираната Worker suite и проверка на обхвата на браузърното хранилище |
| Autosave и Cloud Sync | WARNING · Cloud Workspace Integration и Unified SYNC Phantom Conflict са успешни за публичния commit, Freeze Guard е FAIL | PASS · локални fixture записи, ревизии, отказ при 401/403 и сериализация. Freeze и реалният междусистемен тест остават блокери |
| HMAC Bridge Token | WARNING · read-only audit потвърди маршрута. Няма обмен с реална тестова сесия | PASS · изолирано издаване и проверка на токена. Browser transport е с fixture |
| Account Switching | NOT VERIFIED · реална смяна между два тестови Google акаунта | PASS в Chromium · два Google профила в един браузър, изход от стария таб, различни namespaces, отделен Cloud списък и 404 за чужд турнир |
| Sign Out | FAIL · regression test върху чистия production източник възпроизвежда фиктивен успех при отказ от Hub API | PASS в публичния сайт и `/app/` · HTTP 503 и `ok: false`, сесията остава и повторението завършва изхода |
| LocalStorage | NOT VERIFIED · няма вход в production | PASS · namespacing, изчистване при изход и browser persistence с fixture |
| IndexedDB | NOT VERIFIED · няма вход в production | PASS · разделяне по обхват и FIDE cache активиране, rollback и reload |
| Arbiter Companion | PASS · GitHub Pages, публична входна страница и точни имена на live bundles | PASS · Chromium Google и token handoff, избор на турнир, меню, reload и sign-out |
| Chess-Results Integration | WARNING · известен успешен deployment. Няма нова публикация към външния доставчик | PASS · локални contract/transport проверки и синтетична публикация в Chromium |
| Registration | WARNING · предходният deploy browser smoke е успешен | PASS · четирима синтетични участници и player parity suite |
| Starting List | WARNING · предходният deploy browser smoke е успешен | PASS · resort, player parity, PDF преглед и печат |
| Pairings | PASS · съществуващият production build премина native Architecture и Desktop–Web Parity | PASS · Architecture 34/34 и Desktop–Web Parity 11/11 на Ubuntu |
| Standings | WARNING · предходният deploy browser smoke е успешен | PASS · локални standings, класиране и TXT/PDF сценарии |
| Tie-Break Checkers | NOT VERIFIED · текуща автентикирана проверка | PASS · локални tie-break / checker suites и native BBP във fixtures на Linux |
| TRF16 | NOT VERIFIED · текуща автентикирана проверка | PASS · локална TRF regression suite |
| TRF26 | WARNING · проверка при предходния build | PASS · TRF regression, rating export, final-place policy и Fast Classical |
| Pairings TXT Export | WARNING · проверка при предходния deploy | PASS · съвпадение на preview, download и print |
| Standings TXT Export | WARNING · проверка при предходния deploy | PASS · съвпадение на preview, download и print |
| Printing | WARNING · текущата проверка е с публичния браузър без сесия | PASS · A4, многостраничен PDF, отделни редове и мобилни export контроли |
| Tournament Publishing | WARNING · публичният Hub е достъпен, реална тестова публикация липсва | PASS · локални Hub snapshot/publication и transport fixtures |
| Tournament Statuses | PASS · публичен списък и проверен календарен коректор | PASS · промяната се наслагва върху проверената календарна реализация |
| Актуален UI/UX и responsive | PASS · достъпни публични страници и идентифициран жив stylesheet | PASS · генерираните workspace HTML и CSS са идентични спрямо локалната база. Chromium проверява UI геометрия и mobile |
| Бутони, табове и взаимовръзки | WARNING · предходният deploy smoke и публичният UI са достъпни | WARNING · осем таба и критичните пътища участват в smoke. Пълен workflow за всяко действие не е изпълнен |
| FIDE Cache, Fast Classical, Smart Schedule | WARNING · предходният deploy smoke е успешен, планираният refresh run е FAIL | PASS · cache, eligibility, schedule, rating export и FIDE suites |
| My Tournaments, директни линкове и Organizer Token | WARNING · публичните входове и защита без сесия са налични | PASS · Chromium Google/token, турнирни линкове, филтриране и безопасно продължаване |
| PDF диалози и Arbiter sheet | WARNING · предходният deploy smoke е успешен | PASS · Starting List, Pairings, Standings и Arbiter sheet в Chromium |
| Издаване на Desktop API ключ от Web | NOT VERIFIED · изисква тестова Google сесия | PASS · локален Hub Worker fixture. Проверка в production остава открита |
| PWA и offline стартиране на Companion | NOT VERIFIED · публичният зареждащ се екран е проверен онлайн | NOT VERIFIED · browser smoke е със спрени service workers |

## Изпълнени проверки

- Публични `/`, `/app/`, `/tournaments` и Companion върнаха HTTP 200. API `/` връща `404 not_found`, `/api/v1/health` върна HTTP 200 с D1/B2 и API v1, `/api/auth/me?optional=1` върна HTTP 200 без сесия, а частният workspace върна 401. [Публичен сайт](https://chess-publisher.org/) · [Web портал](https://chess-publisher.org/app/) · [Tournament Hub](https://chess-publisher.org/tournaments) · [Arbiter Companion](https://web.chess-publisher.org/) · [Hub health](https://api.chess-publisher.org/api/v1/health)
- Повторното сравнение потвърди `origin/main` на `d8e8589`, live Companion build `779b78b` и същия production commit за шестте изтеглени `/app/` assets `host.js`, `login.mjs`, `login.css`, `workspace.css`, `autosave.js` и `engine-adapter.js`. Реален Chromium с чист профил зареди Google GIS бутона и Organizer Token входа. [Live Companion build](https://web.chess-publisher.org/companion-build-info.json)
- `npm ci`, `npm run lint` и `npm run build` преминаха. Browser runtime и порталът са изградени с пиновете от release скриптовете. Генерираният портал премина TRF26 rating export и 16/16 FIDE eligibility.
- Предходната Windows проверка покри 20 командни suites. Разрешеният тестов клон `codex/final-gate-linux-2026-11-24` изпълни `test:arch` 34/34 и `test:parity` 11/11 на Ubuntu с реалните Gacrux и BBP. GitHub Actions изпълни и lint, FIDE, Cloud roundtrip, build и Chromium. Последният тестов snapshot е `d44680c`. Workflow има само `contents: read`. [Linux validation](https://github.com/kbilyal/Chess-Publisher-Web/actions/runs/45469723648)
- В Web Full 41/41 локални теста за Hub auth, CORS/CSRF, изолация, bridge, HTTP authorization, autosave и UI преминаха. Windows опитът за целия suite на изходната версия показа девет непреминали случая при недостъпни Linux binaries. Историческият GitHub run на Web Full `origin/main` премина native suite и Docker smoke. Същият пълен run върху локалния Web Full кандидат остава непотвърден. [Web Full baseline CI](https://github.com/kbilyal/ChessPublisher-Web-Full/actions/runs/45266395510)
- Каноничният npm lockfile разрешава `proxy-addr` 2.0.8, `body-parser` 1.20.9, `adm-zip` 0.6.1, `source-map-js` 1.2.4 и `vite` 6.4.6. Съвместими версии на Express 4 и `qs` премахнаха свързаните advisory записи. `npm audit` и `npm audit --omit=dev --audit-level=high` дават 0 Critical, 0 High и един Low за `fast-xml-parser`. Web Full дава 0 общо. Използвани са съществуващите dependency диапазони.
- Синтетичният browser regression за Web Sign Out даде FAIL върху production източника и PASS върху кандидата. Browser fixtures обслужваха API заявките без запис в production. Няма използвани реални данни на потребители.
- Login fixture потвърди, че забавен отговор от Google конфигурацията не презаписва грешка при Organizer Token. Формата разрешава submit след инсталиране на JavaScript обработчика.
- Пълният `desktop-web/smoke.mjs` премина при локално обслужване на production пътя `/app/`. Проверени са осем таба на пет ширини, Chess-Results retry, Admin и Upload Data, Baku pairing, autosave, спиране при 401, restore и touch FIDE контрол. Отделните smoke проверки за FIDE cache и TXT/PDF печат също преминаха.
- В Chromium са проверени публичните страници на 390 и 1440 px, както и пренасочването при директен вход към workspace без сесия. Ширината на съдържанието съвпадна с viewport и в двата размера. Предходното измерване на patch-а само за logout отчете еднаква геометрия и медиана на DOMContentLoaded от 25,3 → 32,5 ms на 390 px и 36,4 → 34,6 ms на 1440 px. Измерването е локално със седем студени зареждания на вариант и блокирани външни заявки. Генерираният workspace HTML и stylesheet са байт по байт еднакви между двата build-а в онова сравнение.
- Публичната FIDE проверка `45408451022` е FAIL от timeout към официалния FIDE сървър. Локалният FIDE cache smoke и rating suites преминаха. [GitHub Actions run 45408451022](https://github.com/kbilyal/Chess-Publisher-Web/actions/runs/45408451022)

## Причина за разминаването в защитения SYNC

| Файл | Одобрена beta.96 r4 база | Production и `origin/main` |
| --- | --- | --- |
| `src/cloud/OnlineCloudProviderV2.tsx` | `c1e2e4a4882fc4c5e48686fdaef0108ddf96d140` | `71aa6dda90567e21e636a81b302d32ffc2d9cb1c` |
| `src/cloud/cloudWorkspaceApi.ts` | `f6adbfb385a61d2daf5702935f912dc89d350975` | `ed081163181082449605e1cef3631b00ad1d1dd1` |

И двете разлики за първи път се появяват в SSO commit `e75dfd6`. Provider-ът добавя Google resume, cookie auth, bridge state и изчистване на локалния турнир при смяна на организатор. API клиентът сменя Hub origin, включва cookies и добавя auth маршрути. Сравнението с frozen blobs показва 138/11 реда в Provider и 14/2 в API клиента. Hash-овете на останалите девет записа съвпадат. Checker provenance и phantom-conflict регресиите преминават отделно. Официалният Freeze Guard остава FAIL в LF checkout до одобрение и повторна Desktop–Web/Cloud проверка в реална среда. [SSO commit](https://github.com/kbilyal/Chess-Publisher-Web/commit/e75dfd6882af74ed74db04d3dc8d55dde5048f26) · [Freeze Guard](https://github.com/kbilyal/Chess-Publisher-Web/actions/runs/45389748752)

## Одит на Web Full `65ffad8`

Оригиналният диф спрямо `9fdd805` обхваща 17 файла, 12 319 добавени и 39 премахнати реда. От тях 8 868 са копието на Hub Worker, 1 353 са auth, CORS, cache и миграция, 1 195 са тестове, 853 са клиентският код и Express transport, а 50 са конфигурация. Worker промените обхващат също публичния Hub, администрация, Arbiter достъп, частен Cloud, revisions, публикуване и B2. Защитените шахматни файлове, двигателите, пиновете и release workflow файловете са извън дифа.

- Локалните корекции изискват потвърден logout, ограничават bridge credential до Chess-Results origin и неговите API маршрути, запазват Request метода и тялото и извличат само `cp_session` за Express authorization. Hub копието проверява предназначението на сесията и отхвърля невалидно тяло при издаване на Desktop ключ. Fixture тестовете упражняват тези граници.
- Пакетираният Worker е отделен от публичния кандидат. `wrangler.toml` сочи real Worker, custom domain и D1. Миграцията очаква съществуващи таблици и неприлагани `user_id` колони. Реалната съвместимост на D1 миграцията и пълно съвпадение на копието с действащия Worker остават непотвърдени. Изолираните проверки не доказват deploy или rollback на този Worker.
- Локална SQLite проверка с действителната миграция потвърди конфликт при свързване на legacy организатор към Google профил, който вече има собствен организатор. Уникалният индекс върху `organizers.user_id` спира присвояването. Прехвърлянето на ownership изисква отделно потвърждение за съдбата на турнирите, ревизиите, настройките и Desktop ключовете от двата организатора.
- В копието остават отделни рискове за евентуален Worker release. Stateless logout изтрива cookie без server-side отзоваване. Hard-delete търси R2 bindings и не чисти B2 файловете. При запис на Cloud snapshot се сваля предишният B2 обект за проверка на еквивалентно съдържание преди revision отказ. Това е свързано с действащата защита срещу phantom conflicts и изисква проверка преди промяна.

## Pre-Deployment Final Gate

| Критерий | Статус | Доказателство или блокер |
| --- | --- | --- |
| Production Feature Parity | NOT VERIFIED | Няма автентикиран production sweep |
| Functional Integrity | WARNING | Native и fixture проверките са успешни. Реалните Cloud операции остават непотвърдени |
| UI Regression | PASS | Локални Chromium smoke, responsive и сравнение на assets |
| Authentication | NOT VERIFIED | Google GIS се зарежда в production. Две синтетични самоличности, legacy token и отказ при logout са проверени. Няма тестови Google акаунти за реален вход |
| User Isolation | NOT VERIFIED | Chromium потвърждава две fixture самоличности в един браузър. Реалният Cloud за две самоличности остава непотвърден |
| Security | PASS за npm gate | 0 Critical и 0 High в пълен и production npm audit |
| Cloud Sync | NOT VERIFIED | Локални Cloud suites са успешни. Реален междусистемен тест остава за одобрения SYNC процес |
| Autosave | PASS | Изолирани Web Full safety и локални browser fixture проверки |
| Data Integrity | WARNING | Транзакции, finalization и Cloud fixtures са успешни. Реална recovery проверка липсва |
| Protected Core Integrity | FAIL | Freeze Guard отчита `OnlineCloudProviderV2.tsx` и `cloudWorkspaceApi.ts`. Кандидатът няма промени в двата файла или в манифеста |
| Performance | WARNING | Локално измерване на входа и размерите на assets. Production load тест липсва |
| Build | PASS | Vite/Node и генерираният Web портал са изградени |
| Regression Tests | FAIL | Native Linux suites преминаха. Freeze Guard остава FAIL |
| Deployment Readiness | FAIL | Freeze Guard и непотвърдените реални Google/Cloud потоци блокират release |

**FINAL GATE: FAIL.** Кандидатът и корекциите в Web Full са запазени локално. Изпратени са само разрешените тестови snapshot commits към отделен клон. Production версиите и main клоновете остават на проверените бази.
