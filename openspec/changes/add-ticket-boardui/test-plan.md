# Test Plan — add-ticket-boardui

Stage: design   Generated: 2026-12-03

Hard gate passed. Values settled at the clarification gate and written into the specs:

| Gap | Resolution |
|---|---|
| Virtualization observable | a 1,000-card column mounts at most 60 card elements; scrolling to the end shows the last card |
| "Server stays responsive" | an unrelated request is answered within 100 ms during a 5 s `tix show` |
| Read-error overflow | 200 entries, then "and M more — run tix validate" |
| Unreadable ticket file (`EACCES`) | diagnostics entry, no card |
| Worker crash during a build | `/board` 503 `index_unavailable`; next request rebuilds; failed re-scan keeps the index |
| Git error or timeout in `/header` | 200 with all git fields omitted |

Plugin test homes (new package): server `packages/ticket-boardui-plugin/src/server/__tests__/*.test.ts`, client `packages/ticket-boardui-plugin/src/client/__tests__/*.test.tsx`, e2e `tests/e2e/ticket-boardui.spec.ts`. "Fixture tree" = the generated tree from "New infra needed".

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | api: Ticket folders are detected cheaply | EP | L1 | automated | admitted folder with `tickets/` dir, no `config.yaml` | `GET /summary`, then `GET /board` | `/summary` → `isTicketRepo: false`; `/board` → 404 `not_a_ticket_repo` |
| E2 | api: Ticket folders are detected cheaply | EP | L1 | automated | `tickets/config.yaml` is a symlink to a valid config; second case: `tickets/` itself a symlink | `GET /summary` | `isTicketRepo: false` in both cases; symlink target never opened (fs spy) |
| E3 | api: Ticket folders are detected cheaply | state-transition | L1 | automated | valid ticket folder, no index built | `GET /summary` ×2 | no `openCount` key; no file under `tickets/*/` opened (fs spy); index count stays 0 |
| E4 | api: Ticket folders are detected cheaply | state-transition | L1 | automated | fixture with 7 open tickets; `/board` once; fake timers | advance 10 min + 1 s (eviction), then `GET /summary` | index dropped (watcher closed) and `openCount: 7` still returned |
| E5 | api: Ticket folders are detected cheaply | BVA (size) | L1 | automated | fixture tree with 6,322 ticket folders | project-type marker walk (budget 2000) + `GET /summary` | folder matches type `tix-tickets` (walk not `truncated` before matching); `isTicketRepo: true` |
| E6 | api: Card fields | EP | L1 | automated | `T-1/ticket.md` `status: in-progress`, `rank: 2000`, labels/modules/components set, `parent: T-0`, 2 relations; `comments.md` records 3 comments | `GET /board` | card `T-1` has `status: "in-progress"`, `rank: 2000`, `commentCount: 3`, `relationCount: 2`, `parent: "T-0"` and every field of the requirement list |
| E7 | api: Board list from frontmatter | EP | L1 | automated | fixture with `events.jsonl` and `index.md` in every ticket folder | first `GET /board` | fs spy records zero opens of any `events.jsonl` or `index.md` |
| E8 | api: Board payload is bounded; ui: Columns from the workflow | BVA (date) | L1 | automated | clock 2026-12-17T23:59Z; `done` tickets resolved 2026-12-17, 2026-12-03, 2026-12-02, and one with empty `resolved` | `GET /board`, `GET /board?closed=1` | default: 12-17 and 12-03 present, 12-02 and empty-`resolved` absent; `closed=1`: all four present |
| E9 | api: Board payload is bounded | BVA (date, timezone) | L1 | automated | clock 2026-12-17T00:30+02:00 (= 12-16T22:30Z); ticket resolved 2026-12-02 | `GET /board` | ticket present (UTC date 12-16 minus 14 = 12-02, inclusive) |
| E10 | api: Board payload is bounded | decision table | L1 | automated | states `todo, in-progress, done, cancelled` (`done`, `cancelled` both done-category); one `cancelled` ticket resolved today | `GET /board`, `GET /board?closed=1` | `cancelled` ticket absent by default, present with `closed=1` |
| E11 | api: Board payload is bounded | decision table | L1 | automated | keys: `T-1` done 30 days ago; `T-2` folder deleted; `T-3` malformed; `T-4` declares `ticket@2`; `T-5` valid open | `GET /board?keys=T-1,T-2,T-3,T-4,T-5` | cards for exactly `T-1`, `T-5`; `removedKeys: ["T-2"]`; `diagnostics` lists `T-3` only; `formatTooNew: true` |
| E12 | api: Broken input is reported, not fatal | decision table | L1 | automated | 8 tickets: valid; malformed YAML; valid YAML with unknown key `summary:` (closed schema); `status: triage` not in workflow; `ticket.md` mode 000 (`EACCES`); unknown module only (format warning); folder `.schema/`; file `README.md` in `tickets/` | `GET /board` | 200; cards for valid + unknown-module ticket; `diagnostics` = exactly the 4 no-card tickets, each with key + plain-text message containing no file content; `.schema/` and `README.md` not listed |
| E13 | api: Broken input is reported, not fatal | BVA (count) | L1 | automated | 199, 200, 201 and 500 malformed tickets (4 runs) | `GET /board` | entries 199/200/200/200; `diagnosticsTotal` 199/200/201/500 |
| E14 | api: Broken input; Newer format is announced once | decision table | L1 | automated | `config.yaml` variants: invalid YAML; invalid YAML containing `schema: config@2`; valid `config@1` with unknown top-level key; valid `config@1` missing `workflow`; valid `config@2` | `GET /board` | `configError`+no cards; `configError` (not `formatTooNew`)+no cards; `configError`+no cards; `configError`+no cards; `formatTooNew: true`, no `configError`, no cards |
| E15 | api: Newer format is announced once | decision table | L1 | automated | case A: `T-1` `ticket@2`, `T-2` malformed `@1`, `T-3` valid; case B: `.frontmatter.yaml` binding at an unknown version, tickets `@1`; case C: all tickets `ticket@2` | `GET /board` | A: `formatTooNew`, card `T-3` only, `diagnostics` = [`T-2`]; B: `formatTooNew: true`; C: `formatTooNew`, no per-ticket diagnostics |
| E16 | api: No symlinks are followed | EP | L1 | automated | `T-1/ticket.md` symlink to `/etc/hostname`; `T-2` folder symlink to a folder outside; `T-3/relations.md` symlink inside `tickets/` | `GET /board`, then `GET /ticket?key=T-1` | targets never opened (fs spy); `T-1`, `T-2`, `T-3` in `diagnostics`; `/ticket?key=T-1` → 404 `unreadable_ticket`, zero spawns |
| E17 | api: Ticket detail through `tix show` | EP + BVA | L1 | automated | keys `JNG-6440`, `T-0`, `../../etc`, `jng-1`, `JNG-`, `JNG-1;rm -rf ~`, `JNG-1%0a`, 1,000-char key | `GET /ticket?key=…` | only `JNG-6440` and `T-0` pass validation; every other → 400 `invalid_key` with zero spawns |
| E18 | api: Ticket detail through `tix show` | decision table | L1 | automated | non-ticket folder; key with no folder; key in `diagnostics`; newer-format key; valid key | `GET /ticket` | 404 `not_a_ticket_repo`; 404 `unknown-key`; 404 `unreadable_ticket` + message; 404 `format_too_new`; spawn of fake `tix` (only for the valid key) |
| E19 | api: Ticket detail through `tix show` | decision table | L1 | automated | fake `tix` outcomes: valid `show@1`; result with an undeclared property; envelope `unknown-key`; envelope `validation-failed`; envelope `not-a-ticket-repo`; exit 1 with empty stdout; exit 0 with `hello` stdout | `GET /ticket?key=T-1` | 200 `schemaValid: true`; 200 `schemaValid: false` + card fields; 404 `code: "unknown-key"`; 200 `tix_failed` + `tixCode: "validation-failed"`; 404 `not_a_ticket_repo`; 200 `tix_failed` no `tixCode`; 200 `tix_failed` no `tixCode` |
| E20 | api: Ticket detail through `tix show` | fault (version) | L1 | automated | fake `tix --version --json` exits 2; `tix show` succeeds | `GET /ticket?key=T-1` | 200 with the show result, no version field |
| E21 | api: `tix` is run safely | EP | L1 | automated | plugin resolution from the main export; empty `PATH`; executable `tix` and `tix.cmd` at the opened folder root; env with `TIX_ROOT`, `TIX_PERSON`, `TIX_FOO`; run once with `process.versions.electron` stubbed | `GET /ticket?key=T-1` | spawn argv `[process.execPath, <pkg-root>/bin/tix.mjs, "show", "T-1", "--json", "--root", <cwd>]`; `shell` false; `cwd` = home; no `TIX_*` in env; `ELECTRON_RUN_AS_NODE=1` only in the Electron run; folder shims never executed; plugin status `missingRequirements` empty |
| E22 | api: The server never changes tickets | EP | L1 | automated | ticket folder; snapshot of every file's mtime+hash | `POST`, `PUT`, `PATCH`, `DELETE` to each of the 4 paths | each 404 or 405; snapshot unchanged; no `tickets/.lock` created |
| E23 | api: The server never changes tickets | invariant | L1 | automated | subprocess helper spied across the whole plugin server suite | full server test run | every `tix` argv starts with `show` or `--version`; every `git` argv contains `--no-optional-locks` |
| E24 | api: The server never changes tickets | EP | L1 | automated | temp git repo; touch a tracked file's mtime without content change (stale stat cache) | `GET /header` | `.git/index` mtime unchanged |
| E25 | api: Git header state | decision table | L1 | automated | temp git repos: modified `T-1/ticket.md`; untracked new `T-9/` with 2 files; untracked file `T-7/attachments/é x.png`; folder is a subdirectory `sub/` of the repo; detached `HEAD`; unborn `main`; `origin/HEAD` unset; `origin/HEAD` 2 commits ahead touching `tickets/` | `GET /header` | keys `T-1`, `T-9`, `T-7` (non-ASCII path decoded); keys mapped under `sub/`; branch = short sha when detached; branch `main` when unborn; flag omitted without `origin/HEAD`; flag true when ahead |
| E26 | api: Git header state | EP | L1 | automated | ticket tree outside git; non-ticket folder | `GET /header` | 200 with branch, keys, flag omitted; 404 `not_a_ticket_repo` |
| E27 | api: Read routes are observe-tier | EP | L1 | automated | `ROUTE_TIERS`; a client holding only `observe` | lookup of the 4 routes; `GET /board` | each route maps to `observe`; `/board` → 200 |
| E28 | api: Ticket folders are detected cheaply (admission) | EP | L1 | automated | `cwd` not admitted; admission unavailable | each of the 4 routes | 403 / 503 `cwd-admission-unavailable`; zero fs reads under the folder |
| E29 | api: Background work stays admitted | EP | L1 | automated | `/a/repo`, `/a/repo/`, and a symlink `/b` → `/a/repo` | `GET /board` for each | one index and one watch slot in use |
| E30 | manifest + release wiring (tasks 2.1, 2.2) | EP | L1 | automated | plugin `package.json` | manifest validator; `bundled-plugins-complete`, `publish-allowlist-complete`, `publish-tarball-hygiene`, `check-plugin-boundary` | manifest valid with marker `tickets`, no `requires.binaries`, predicate name of an exported const; all 4 checks pass with the package listed |
| E31 | ui: Read-only interaction | decision table | L1 | automated | workflow `todo→in-progress`, `in-progress→done\|cancelled`, `done`/`cancelled` terminal, `initial: todo`, one start state; tickets: `todo` unassigned, `todo` assigned `ada`, `in-progress`; extra state `done; rm -rf ~` and state `wip_now`; second config with two start states | build Commands block | `todo` unassigned: `tix move K in-progress`, `tix claim K`, no `move … done`; `todo` assigned: no claim; `in-progress`: `tix move K done --reason "<reason>"`, `… cancelled --reason "<reason>"`; unsafe state never offered; `wip_now` offered when reachable; two start states: no claim; `tix note K "<text>"` and `tix edit K` always present |
| E32 | ui: Card content and order | EP + BVA | L1 | automated | column: rank 3000; rank 1000; two tickets rank 2000 created 12-01 / 11-30; unranked `JNG-10` and `JNG-2` same `created` | render column | order 1000, 2000 (11-30), 2000 (12-01), 3000, `JNG-2`, `JNG-10` |
| E33 | ui: Card content and order | BVA (count) | L1 | automated | ticket with 4 labels, ticket with 5 modules, ticket with 3 labels | render cards | 3 label chips + "+1"; 3 module chips + "+2"; 3 label chips, no "+N" |
| E34 | ui: Filters in the URL; Filter semantics | decision table | L1 | automated | 6 tickets varying label/priority/assignee; URLs `?label=ux&label=backend&priority=high`, `?q=jng-12`, `?module=no-such-module`, `?assignee=ada` | parse URL + filter | only high+ (ux or backend); `JNG-12` and `JNG-120`; filter shown active, 0 tickets; only `ada`'s; no "Mine" control rendered |
| E35 | ui: Columns from the workflow | EP | L1 | automated | states `todo, in-progress, in-review, blocked, done, cancelled`; `labels: {in-review: Ready For Test}` | render board, toggle "Show closed" | columns in that order without `cancelled`; toggle adds `cancelled` last and requests `closed=1`; `in-review` header "Ready For Test", others show state keys |
| E36 | ui: Detail panel; Safe links | EP | L1 | automated | description with `<script>alert(1)</script>`, `<img src=x onerror=alert(1)>`, `[a](javascript:alert(1))`; attachment rows `javascript:alert(1)`, `https://ex.com/a`, `attachments/58123-screenshot.png`, `gs://bucket/x` | render detail panel | no `script` element, no `on*` attribute, no `javascript:` href; `https` row is a link; LFS path copyable text; `gs://` and `javascript:` rows plain text |
| E37 | ui: Detail panel | EP | L1 | automated | `show@1` result without `comments`; card `commentCount: 4`; result with PRs and commits; result whose `history` has an unrecognised shape | render panel | other sections rendered, comment count 4 from the card; PRs and commits rendered; title, description, other sections and card fields rendered, `history` omitted, no error |
| E38 | ui: Detail errors | decision table | L1 | automated | responses: `tix_missing`; `tix_timeout`; `detail_too_large`; `tix_failed` + `tixCode: validation-failed`; HTTP 503 `busy`; deep link 404 `unreadable_ticket` with message | render panel / deep link | card fields + reinstall hint; + retry; + `tix show <KEY>`; + `validation-failed` and `tix show <KEY>`; + "busy" hint and a retry button that issues one new `/ticket` GET; "could not be read" + message, no panel |
| E39 | ui: Read errors; Newer format banner | BVA (count) | L1 | automated | `diagnostics` 1 entry (`T-2`, `invalid frontmatter`); 200 entries with `diagnosticsTotal: 500`; `formatTooNew` + empty diagnostics | render top bar, open list | "1 ticket could not be read" + `T-2 invalid frontmatter`; "500 tickets could not be read", 200 rows, last line "and 300 more — run tix validate"; one banner, no read-error indicator, no card badge |
| E40 | ui: Folder entry and board route | state-transition | L1 | automated | `/summary` pending; `isTicketRepo: false`; `isTicketRepo: true` without `openCount`; then with `openCount: 12`; a `ticket_board_changed` for the folder | render sidebar entry | nothing; nothing; "Tickets"; "Tickets 12"; one new `/summary` GET |
| E41 | ui: Embedded app; Folder entry and board route | EP | L1 | automated | board route for: folder without any `tickets` entry; `isTicketRepo: false`; `/board` `configError` | mount route | "Not available for this folder"; "No tickets in this folder" naming `tix init`; error + `tix validate`, no columns |
| E42 | ui: Folder menu entry | EP | L1 | automated | ticket folder; non-ticket folder | open folder menu, pick item | "Open ticket board" present only for the ticket folder; picking it navigates to `/folder/<encodedCwd>/tickets` |
| E43 | ui: Responsive and accessible (copy buttons) | EP | L1 | automated | Commands block for `T-1` | query buttons by role | each copy button's accessible name contains its full command; no button named "Run" |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | api: Performance budget | threshold | L1 | automated | fixture tree 6,322 tickets, 1,000 open; index warm | second `GET /board`: latency < 300 ms, body < 1 MiB | median of 5 warm requests on the CI runner |
| P2 | api: Performance budget | threshold | L1 | automated | same tree | `GET /board?closed=1` body < 5 MiB | single request |
| P3 | api: Performance budget | threshold | L1 | automated | same tree, cold | first `GET /board` build < 3 s | single cold build on the CI runner |
| P4 | api: Index work stays off the request path | tail-latency | L1 | automated | first build of the fixture tree running | unrelated server request answered < 100 ms | every 50 ms during the whole build |
| P5 | api: `tix` is run safely | tail-latency | L1 | automated | fake `tix show` sleeping 5 s | unrelated request answered < 100 ms | 10 requests spread over the 5 s |
| P6 | api: Index work stays off the request path | threshold | L1 | automated | watched folder A; folder B first build of the fixture tree running | `ticket_board_changed` for a `T-1` change in A < 1 s | single change, timed from the write |
| P7 | design Risks: recursive watch attach cost (task 3.7) | measurement | L1 | automated | 6,300-directory tree | main-thread block during `fs.watch` attach ≤ 100 ms, else attach in the worker | single attach, event-loop delay histogram max |
| P8 | api: Performance budget; ui: Live board | threshold | L3 | automated | harness ticket folder, board open | ticket file rewritten on disk → card in its new column < 1 s | single change, timed from the write |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | api: Live updates | state-transition (timers) | L1 | automated | watched folder, fake timers | single write to `T-1/ticket.md` | exactly one message `{keys: ["T-1"]}` 250 ms after the write; no ticket content in it |
| F2 | api: Live updates | BVA (debounce) | L1 | automated | 50 ticket folders | writes 10 ms apart, last at +490 ms | exactly one message with all 50 keys |
| F3 | api: Live updates | BVA (max-wait) | L1 | automated | writes every 100 ms for 3 s | continuous writes | first message ≤ 750 ms after the first write; consecutive messages ≤ 750 ms apart; every changed key delivered once per window |
| F4 | api: Live updates | decision table | L1 | automated | changes: 201 keys in one window; 200 keys; `config.yaml`; `tickets/README.md`; filename-less event; `.lock`; `T-1/.ticket.md.tix-tmp`; `tickets/.x.tix-tmp` | each event alone | `keys: "*"` + rebuild; 200 explicit keys; `*`; `*`; `*`; no message; no message; no message |
| F5 | api: Index work stays off the request path | state-transition | L1 | automated | re-scan reads `T-1` (seq 4); then a write bumps `T-1` to seq 5 and its re-parse stores; then the re-scan result arrives | re-scan completes | stored card for `T-1` is the seq-5 card |
| F6 | api: Watch count is capped | state-transition | L1 | automated | 4 ticket folders, fake timers | `/board` A, B, C, D; then 10 min without A; then `/header` D | A–C watched, D `liveUpdates: false`; after A evicts, D's `/header` → `liveUpdates: true` and D holds a watch |
| F7 | api: Git header state (`liveUpdates`) | state-transition | L1 | automated | ticket folder without an index | `GET /header`, then `/board`, then `/header` | first response has no `liveUpdates`; second `/header` has it |
| F8 | api: Backstop, degraded mode and lifecycle | state-transition (timers) | L1 | automated | board open; client `/header` every 60 s; fake timers | 30 min elapse; then requests stop | index kept for 30 min and messages still arrive; dropped + watcher closed 10 min after the last request; `/summary` calls do not extend it; shutdown closes all watchers |
| F9 | api: Backstop, degraded mode and lifecycle | fault (watch) | L1 | automated | `fs.watch` throws on attach; second run: watcher emits `error` after 1 min | ticket file changed | `/header` `liveUpdates: false`; change visible in `/board` within 60 s (re-scan) |
| F10 | api: Backstop, degraded mode and lifecycle | fault (dropped event) | L1 | automated | watch attached but the event for a `T-2` change is suppressed | 5 min elapse | backstop re-scan picks up `T-2` (only files with changed mtime/size re-parsed) |
| F11 | api: Background work stays admitted | state-transition | L1 | automated | folder with index and watch | admission revoked, then a file change | next re-parse reads no file; index dropped; watcher closed; no message broadcast |
| F12 | api: Subprocesses are bounded | state-transition | L1 | automated | fake `tix` blocking until released | 21 concurrent `/ticket`; then hold one queued 10 s; then abort a queued and a running request | 4 running, 16 queued, 21st → 503 `busy`; queued 10 s → 503 `busy`; aborted queued never spawns; aborted running process group is killed |
| F13 | ui: Live board | state-transition | L1 | automated | board with filters set, scrolled, panel `T-1` open; `usePluginMessage` mock | messages: `{keys:["T-1"]}`; refetch with `removedKeys:["T-2"]`; refetch listing `T-3` in `diagnostics`; refetch returning a card for listed `T-4`; refetch with `formatTooNew`; `{keys:"*"}` | `/board?keys=T-1` GET and `/ticket?key=T-1` GET; `T-2` removed; whole-board GET for the next four cases; filter, scroll position and open panel preserved throughout |
| F14 | ui: Git header; Live board | state-transition (timers) | L1 | automated | header `liveUpdates: false`, uncommitted `T-1`, `T-2`; fake timers | render; advance 60 s; click refresh | "2 tickets changed, not committed" + both keys; "live updates off"; one `/header` GET per 60 s; refresh issues `/board` and `/header` GETs |
| F15 | ui: Live board | convergence | L3 | automated | harness ticket folder, board open, panel of `T-1` open | rewrite `T-1/ticket.md` `status` to `in-review` (bundled `tix move` when available) | within 1 s `T-1` is in the `in-review` column; panel still open and refetched |
| F16 | ui: Folder entry and board route; Responsive and accessible | state-transition | L3 | automated | harness ticket folder | open `/folder/<enc>/tickets/T-7`; then Tab to a card and press Enter | `T-7` panel open on load; Enter opens that card's panel and focus moves into it |
| F17 | ui: Responsive and accessible | EP (viewport) | L3 | automated | harness board | render at 1440, 768, 375 px | 1440: columns in one row; 768: columns wrap to ≥ 2 rows; 375: stacked; `document.scrollingElement.scrollWidth <= innerWidth` at 768 and 375 |
| F18 | ui: Responsive and accessible (virtualization) | BVA (count) | L3 | automated | harness folder with 1,000 `todo` tickets | render board, scroll the column to its end | ≤ 60 card elements mounted at any time; the last card becomes visible |
| F19 | ui: Filters in the URL | convergence | L3 | automated | harness board | open `?module=judo-tatami&priority=high`, reload | after reload both filters shown active; only matching cards visible |
| F20 | ui: Read-only interaction | invariant | L3 | automated | harness board, network log | open board, filter, open a panel, copy a command | every request to `/api/plugins/ticket-boardui/` is `GET`; no draggable card (`draggable` absent) |
| F21 | ui: Responsive and accessible | threshold (contrast) | L3 | automated | harness board with cards, banner, read-error list, panel | run the contrast check in dark and light | no WCAG 2.2 AA contrast violation |
| F22 | design D13: mockup loop | visual/subjective | — | manual-only | approved live-component mocks | human compares the implemented board with the mocks at 375/768/1440, dark and light | [judgment: matches the approved mocks] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | api: Subprocesses are bounded | fault-injection (delay) | L1 | automated | fake `tix show` spawns a sleeping grandchild and never exits | `GET /ticket`, 10 s elapse | 200 `tix_timeout` with card fields; leader and grandchild both dead (process-group probe) |
| X2 | api: Subprocesses are bounded | BVA (size) | L1 | automated | fake `tix` prints exactly 16 MiB valid JSON; second run 16 MiB + 1 byte | `GET /ticket` | first: 200 result; second: process killed, 200 `detail_too_large` |
| X3 | api: Detail degrades instead of failing | fault-injection (abort) | L1 | automated | bundled `bin/tix.mjs` resolution throws | `GET /ticket` | 200 with card fields and `tix_missing`; board and header unaffected |
| X4 | api: Ticket detail through `tix show` | fault-injection (race) | L1 | automated | `config.yaml` removed after the check; fake `tix` answers `not-a-ticket-repo` | `GET /ticket` | 404 `not_a_ticket_repo` |
| X5 | api: Index work stays off the request path | fault-injection (abort) | L1 | automated | worker exits with an error during the first build; second build succeeds | `GET /board` twice | first 503 `index_unavailable`; second 200 with cards |
| X6 | api: Index work stays off the request path | fault-injection (abort) | L1 | automated | index built; worker throws during a 5-min re-scan | re-scan runs, then `GET /board` | 200 with the previous cards; no crash; next re-scan runs on schedule |
| X7 | api: Git header state | fault-injection (delay) | L1 | automated | git recipe exceeds `GIT_TIMEOUT`; second run: git binary missing | `GET /header` | 200 with branch, uncommitted keys and flag omitted |
| X8 | api: Broken input is reported, not fatal | fault-injection (abort) | L1 | automated | `T-4/ticket.md` read fails with `EACCES` | `GET /board` | 200; no card `T-4`; `diagnostics` lists `T-4`; all others present |
| X9 | api: `tix` is run safely | fault-injection (environment) | — | manual-only | server running on the Electron binary (`execpath-fallback`) in the packaged desktop app | open a ticket's detail panel | [judgment: the panel shows the `tix show` result, the desktop GUI does not relaunch; needs a packaged build on hardware] |

---

## Coverage summary

- Requirements covered: 36/36 (api 20, ui 16; every requirement maps to ≥ 1 scenario)
- Scenarios by class: edge 43 · perf 8 · frontend 22 · error 9
- Scenarios by level: L1 72 · L2 0 · L3 8
- Scenarios by disposition: automated 80 · manual-only 2

## New infra needed

- **Ticket-tree fixture generator** (`packages/ticket-boardui-plugin/src/__tests__/fixtures/generate-tree.ts`): writes a `tickets/` tree of N tickets (default 6,322, 1,000 open) with the judo-ng workflow, realistic keys/people/modules, and injectable broken, newer-format, symlinked, unreadable and non-key entries. Used by E5, E8–E16, P1–P7, F18.
- **Fake `tix` stub** (`packages/ticket-boardui-plugin/src/__tests__/fixtures/fake-tix.mjs`): a scriptable `bin/tix.mjs` substitute (delay, exit code, stdout size, envelope, grandchild spawn) injected through the runner's resolution seam. Used by E18–E21, P5, F12, X1–X4.
- **Docker harness ticket folder**: a workspace folder with `tickets/config.yaml` and a seeded tree (incl. a 1,000-ticket column for F18) plus the bundled `tix` from the plugin's dependency, for `tests/e2e/ticket-boardui.spec.ts`.
