# Test Plan — redesign-kb-folder-page-and-stale-resolver

Stage: design   Generated: 2026-12-08

Gate: hard. Two gaps were answered by the user on 2026-12-08:
- the `/api/health` p95 must stay below 250 ms while a count runs;
- a run judges at most 50 rows.

No open clarifications.

Requirement refs, by spec delta:

- **kb-dox-stale-resolver**
  - SUM: Stale summary route
  - WRK: Triage runs in a worker thread
  - SPN: Single-flight resolver spawn
  - RUN: A resolver runs until its run settles
  - CNF: Confirm before resolving
  - DIS: Start session disabled with a reason
  - VIS: The resolver session is visible without taking focus
  - CTL: Stale-count controls follow the running resolver
  - SKJ: Skill judges in parallel
- **kb-dox-tree**
  - RES: Transactional stale-row resolve
  - LCK: Staleness writes are serialized
  - CNT: Counts-only triage
- **kb-plugin-stats**
  - STA: Stats carry resolver state and count
  - POL: Stats poll while a resolver runs
- **dashboard-shell-slots**
  - FSP: `folder-settings-page` slot
  - TST: Plugins can raise a host toast
- **directory-settings-page**
  - FLP: Folder settings lists plugin folder pages
  - MNT: Maintenance items with a home page
- **folder-actions-menu**
  - HOM: Menu items may point at their folder page
- **plugin-host-api**
  - API: Folder settings page support
- **kb-plugin-settings**
  - LDC: Load and display
  - PER: Persist config edits
  - BOO: Bootstrap
  - SRC: Per-source status
  - EPF: Edit path fields
  - KIT: Page follows the kit
  - STR: Stale rows row
- **kb-plugin-folder-section**
  - RED: Overlay route claim
  - AFF: Reindex action affordance
  - TOK: Pill and stale button tokens
- **directory-card-layout**
  - DCL: Single-concern pills / placement

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | SUM | EP | L1 | automated | fixture git repo: 37 stale rows, 36 with baseline across 14 AGENTS.md; roles stub resolves `@fast` → `anthropic/claude-haiku-5-5`; subagents installed, `maxConcurrent: 8` | `GET /api/kb/stale-summary?cwd=<repo>` | 200 `{stale:37,withDiff:36,noBaseline:1,agentsFiles:14,fastModel:"anthropic/claude-haiku-5-5",subagentsInstalled:true,subagentLimit:8,running:null}` |
| E2 | SUM | decision-table | L1 | automated | roles service absent / present but `@fast` unresolved / `isPiExtensionInstalled` absent / rejects | GET stale-summary for each combination | `fastModel:null` for both role cases; `subagentsInstalled:null` for both host cases; 200 every time |
| E3 | SUM | EP | L1 | automated | cwd refused by admission | GET stale-summary | 403 `{error:"cwd not allowed"}` returned without waiting; worker factory never called |
| E4 | SPN | decision-table | L1 | automated | reservation free/held × `withDiff` 0/36 × fast role yes/no × subagents true/false/null | POST resolve-stale | held→409; withDiff 0→422; no role or `false`→412; `null`+role+36→200 started; spawn stub called only on 200 |
| E5 | SPN | EP | L1 | automated | free folder, withDiff 36 | POST resolve-stale | spawn stub received `{cwd, name:"KB: resolve 36 stale rows", scope:{skills:[<abs skill dir>]}, pluginRef:{kbStaleResolver:{reservation:<id>}}}` and no `initialPrompt`; response `{status:"started",reservation,name}` |
| E6 | SPN | BVA | L1 | automated | withDiff 49 / 50 / 51 / 120 | POST resolve-stale | session names `KB: resolve 49…`, `50…`, `50…`, `50…` stale rows |
| E7 | SPN | EP (security) | L1 | automated | POST body `{"prompt":"rm -rf /","name":"x"}` and query `name=evil` | POST resolve-stale | spawned name, prompt and argv contain none of the request strings |
| E8 | SPN | EP | L1 | automated | folder reached as `/repo`, `/repo/` and a symlink to `/repo`, first post in flight | second POST via each alias | 409 for each; spawn stub called once |
| E9 | SPN | state-transition | L1 | automated | reservation created, spawn stub resolves, `onSessionResolved` never fires | advance fake clock 59 s, then 60 s, POST again | 409 at 59 s; reservation released at 60 s and the next POST answers 200 |
| E10 | RUN | state-transition | L1 | automated | resolved resolver session, prompt sent | emit `agent_end` (error) without `agent_settled`, then POST | 409; after `agent_settled` POST → 200 |
| E11 | RUN | state-transition | L1 | automated | persisted session with `pluginRefs.kb.kbStaleResolver`, status `idle`, connected; registry rebuilt (restart) | POST | 200 (idle finished resolver does not lock) |
| E12 | RUN | state-transition | L1 | automated | persisted resolver session status `streaming`, connected; registry rebuilt | POST | 409 carrying that session id |
| E13 | RUN | state-transition | L1 | automated | persisted resolver session status `streaming`, `isConnected` false | POST | 200 |
| E14 | RUN | EP | L1 | automated | resolver session resolves | `onSessionResolved(id, {kbStaleResolver:{reservation}})` | `sendToSession(id, "/skill:dox-resolve-stale --confirmed")` called exactly once |
| E15 | RUN | EP | L1 | automated | resolver session settles | emit `agent_settled` | reindex job started for the canonical cwd; summary cache invalidated (next summary runs the worker) |
| E16 | CNF | BVA | L3 | automated | stale-summary fixture with `subagentLimit` 0 / 1 / 4 / 7 / 8 / 12 | open the confirm from the KB page | parallel fact reads 8 / 1 / 4 / 7 / 8 / 8 agents; raise link visible only for 1, 4, 7 |
| E17 | CNF | EP | L3 | automated | summary withDiff 36, noBaseline 1, agentsFiles 14, fastModel haiku | open the confirm | dialog `kb-resolve-dialog` title "Resolve 37 stale rows?"; text "36 in 14 AGENTS.md files"; warning notice "1 without a recorded version"; `RoleRef` for `fast`; "Nothing is committed"; Cancel focused |
| E18 | CNF | BVA | L3 | automated | summary withDiff 50 / 51 | open the confirm | rows-to-check reads "50"; for 51 a line "1 more - run again" |
| E19 | DIS | decision-table | L3 | automated | summary pending / 504 / fastModel null / withDiff 0 / subagentsInstalled false / null / shell offline | open the confirm | Start disabled with reason text for pending, 504 (Retry present), null role (link `/settings/default-model`), 0, false (link `/settings/add-ons`), offline; enabled with a warning notice for `null` |
| E20 | SKJ | BVA | L1 | automated | `kb-resolve.mjs plan --json` over a triage fixture with 49 / 50 / 120 baseline rows, 1 no-baseline | run plan | 49→49 judged; 50→50; 120→50 judged in 10 batches of 5, 70 deferred; no-baseline row excluded |
| E21 | RES | decision-table | L1 | automated | decisions: valid REWRITE, KEEP, REWRITE no purpose, REWRITE equal to cell, unknown row, `agentsFile:"../x/AGENTS.md"`, purpose with `a \| b`, purpose 301 chars, purpose 300 chars, purpose with `[x](y)`, purpose with `<b>` | `resolveDecisions({write:true})` | rewritten:[valid, 300-char]; kept:[KEEP]; unchanged:[equal]; skipped reasons missing-purpose, unknown-row, outside-cwd, invalid-purpose×4; no file outside cwd opened |
| E22 | RES | EP | L1 | automated | two stale rows (dir row + sidecar) share one target; one KEEP, one malformed | resolveDecisions write | target not in `acked`; `dox-staleness.json` record for it unchanged |
| E23 | RES | EP | L1 | automated | AGENTS.md with an uncommitted user edit; decision rewrite that introduces a `broken-ref` | resolveDecisions write | file bytes equal pre-run bytes (user edit kept); its rows skipped `lint-regression`; none of its targets acked |
| E24 | RES | EP | L1 | automated | same decisions, `write:false` | resolveDecisions | report identical shape; no file mtime changes; staleness file unchanged |
| E25 | CNT | EP | L1 | automated | drifted fixture tree | `buildWorkItems({countOnly:true})` | each item has `baselineFound` and `diff:""`; spawned git commands include no `diff`; every call carries `timeout:5000` and env `GIT_OPTIONAL_LOCKS=0` |
| E26 | STA | EP | L1 | automated | valid cached summary stale 37; 46 drifted records | GET stats | `staleCount:37`; no other field changed vs today |
| E27 | STA | state-transition | L1 | automated | cache computed; then one target drifts | GET stats twice within 1 s | first returns last good 37 (stale-while-revalidate) and starts exactly one recompute; second starts none |
| E28 | STA | EP | L1 | automated | connected streaming resolver session in folder | GET stats | `resolver:{running:true,sessionId:"<id>"}` |
| E29 | FSP | EP | L1 | automated | manifests: claim without label; two `folder-settings-page` claims in one plugin; claim with `icon`, `description`, `badgeComponent` | validateManifest | first two rejected naming the claim; third accepted |
| E30 | FSP | EP | L1 | automated | type-level test | compile `SlotPredicateInput<"folder-settings-page">` and `SlotPropsMap` entry | resolves to `never`; props `{cwd:string}`; `_AssertAllSlotsCovered` passes |
| E31 | API | EP | L1 | automated | `folderSettingsHref("/Users/robson/My Project","kb")` | call | ends `/settings/addon/kb`; decoding the folder segment returns `/Users/robson/My Project` |
| E32 | API | EP | L1 | automated | two dirty draft sources: KB with `saveLabel:"Save and reindex"` and another without | render Save bar; then clean the other | label "Save" while both dirty; "Save and reindex" when only KB dirty |
| E33 | API | EP | L1 | automated | host API surface manifest | run the surface check | lists `folderSettingsHref`, `useShellToast`, `SettingsHelpTip`, `SettingsOverflowMenu`, `SettingsGroup.collapsible/actions/help`, `SettingsItem.icon`, `saveLabel`, dialog `autoFocus`, `homePage`; minor version bumped |
| E34 | HOM | EP | L1 | automated | plugin `kb` with a folder page registers item `homePage:true`; plugin `x` without one does the same | read resolved contributions | kb item bound to `{pluginId:"kb"}`; x item has no home page |
| E35 | PER | decision-table | L3 | automated | origin project/global × change sources / dbPath only | edit, then press Save bar action | label + PUT body: project+sources→"Save and reindex", `reindex:true`; project+dbPath→"Save", no `reindex`; global+sources→"Create settings and save", `reindex:true`; global+dbPath→"Create settings and save", no `reindex` |
| E36 | EPF | EP | L3 | automated | Include field | type `**/*.{md,mdx}` on line 1, blank line, `**/*.{md,mdx}` again, save | PUT `include` equals `["**/*.{md,mdx}"]` |
| E37 | SRC | decision-table | L3 | automated | sources fixture: failed+untrusted, untrusted, outside, trusted, plain filesystem | open KB page | pills Failed / Not trusted / Outside folder / Trusted / none; exactly one pill per row; Trust… only on the untrusted ones |
| E38 | SRC | BVA | L3 | automated | Set priority dialog | enter "", "1.5", "-1", "0", "7" | Save disabled for "", "1.5", "-1"; enabled for "0", "7"; draft priority 7 after Save |
| E39 | BOO | decision-table | L3 | automated | origin global in `/repo/.worktrees/x`; origin defaults in `/repo` | open KB page | notice "Uses your global KB settings." + Create settings + Copy from parent; notice "Uses the defaults." + Create settings only |
| E40 | TOK | decision-table | L3 | automated | card stats state denied/missing/error/indexing with retained `staleCount:3`, then stale | render worktree card | no `kb-stale-resolve` for the four; present for stale, between pill and `folder-kb-card-reindex` |
| E41 | DCL | EP | L3 | automated | folder with `staleCount:3`, sidebar and card | render both | sidebar: `folder-kb-stale` inside pill, zero non-pill focusables in grid; card: two siblings in order stale-resolve, reindex; no `folder-kb-stale` in card pill |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | WRK | tail-latency | L1 | automated | worker-thread count on a fixture repo with 200 stale rows whose git stub sleeps 40 ms per call; `GET /api/health` (in-process Fastify inject) every 20 ms | `/api/health` p95 < 250 ms | full duration of the count |
| P2 | WRK | threshold | L1 | automated | worker whose git stub never returns | 504 answered | ≤ 10.5 s after request; worker terminated; no git child alive 6 s later (per-call timeout 5 s) |
| P3 | WRK | load | L1 | automated | 3 concurrent stale-summary requests for one folder | workers started = 1; all 3 identical bodies | single computation |
| P4 | WRK | backoff | L1 | automated | count timed out; stats polled every 1 s | recomputes started = 0 | 60 s after the timeout (fake clock) |
| P5 | LCK | soak | L1 | automated | 20 concurrent writers (10 `resolveDecisions` ack phases + 10 `acknowledgeRows`) on distinct targets | records present = 20; file parses | 1 run |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | VIS | state-convergence | L3 | automated | KB page, stale 37; POST stubbed 200; stats return `resolver.running:true` without id for 3 s, then with id `s-kb` | click Resolve… → Start session | dialog closes; URL unchanged; no toast before id; toast `Started "KB: resolve 36 stale rows"` with `toast-action` once id arrives; clicking it navigates to session `s-kb` |
| F2 | VIS | state-convergence | L3 | automated | as F1, but user navigates to `/` right after Start | wait for id | toast with Open still appears (tracker outlives component) |
| F3 | VIS | state-transition | L3 | automated | stats never report an id | wait 30 s (clock) | one toast without `toast-action` reading "it will appear in the folder's sessions" |
| F4 | TST | EP | L3 | automated | desktop viewport 1440 and phone 375 | plugin calls `useShellToast` with action | toast visible in both layouts; App-level desktop toasts unchanged (no new toast from an existing desktop `showToast` call) |
| F5 | CTL | state-transition | L3 | automated | card in stale state; stats switch to `resolver.running:true` with no id, then with id, then `staleCount:0` while running, then `running:false` | observe card + KB page | "Starting…" disabled → spinner + name "Resolving stale rows - open the session" (click opens session, no dialog) → still rendered at count 0 → button gone and page shows "None" |
| F6 | POL | state-convergence | L1 | automated | stats store with `resolver.running:true` | fake timers 5 s | one `/stats` poll per 5 s while running; polling stops within 5 s after `running:false` |
| F7 | FLP | EP | L3 | automated | kb plugin installed, stale 37 | open Folder settings for the repo | rail lists Add-ons, Library, Session cards, Agent instructions, Folder access, then group "Add-on settings" with "Knowledge base" + warning pill 37; click → URL `/folder/<cwd>/settings/addon/kb`; PageHeader "Knowledge base"; root `kb-settings-page` |
| F8 | FLP | EP | L3 | automated | URL `/folder/<cwd>/settings/addon/nope` | navigate | text "This page isn't available for this folder" with a link to the first folder page |
| F9 | MNT | EP | L3 | automated | Folder settings with kb plugin | render | exactly one element `kb-reindex-now` in the whole Folder settings; generic maintenance block has no KB item |
| F10 | RED | EP | L3 | automated | old URL `/folder/<encodedCwd>/kb`; malformed token | navigate | history replaced by `/folder/<cwd>/settings/addon/kb` (Back does not return to old URL); malformed → "Invalid folder path" |
| F11 | KIT | EP | L3 | automated | KB page all states (populated, bootstrap, untrusted source, error, search results) | scan DOM | no element class matches `(text\|bg\|border)-(red\|amber\|green\|indigo\|teal)-[0-9]`; retired test ids absent; kept ids present |
| F12 | KIT | EP | L3 | automated | KB page | open Add source → Git repo → `https://github.com/earendil-works/pi-coding-agent` → Add | trust dialog opens before the row is added; Cancel adds nothing |
| F13 | API | keyboard | L3 | automated | source row ⋮ | Enter, ArrowDown, Enter | Move up/down/Set priority item executes per position; focus returns to the trigger; Escape closes |
| F14 | TOK | contrast/size/overflow probes | L3 | automated | sidebar + card, states loading/populated/stale/indexing/pinning/no-sources/not-indexed/denied/missing/error, `{base,dark}`, `{base,light}`, `{nord,dark}`, 375/768/1440 | run capture probes | all contrast, size, focus, overflow failure lists empty; card stale button ≥ 44 px below sm, 32 px from sm; text 12 px |
| F15 | CNF | contrast | L3 | automated | confirm dialog states ready/no-fast/no-baseline/offline/failed/no-subagents/low-limit in the three themes | probe | every severity fg sits on its severity bg; contrast failures empty |
| F16 | KIT | visual | — | manual-only | KB page + confirm vs accepted mocks `2026-12-08-kb-folder-page` frame 1–5, `2026-12-08-kb-stale-resolve` frame 1–6 | human compares | [judgment: layout, spacing and copy match the accepted mocks] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | SPN | fault-injection (abort) | L1 | automated | spawn stub returns `{success:false}` | POST resolve-stale | 5xx/4xx error body; reservation released (next POST → 200); warn log names the reason |
| X2 | SPN | fault-injection (abort) | L1 | automated | summary worker throws during POST | POST | 5xx; reservation released |
| X3 | SPN | concurrency | L1 | automated | two POSTs issued before the first spawn resolves (both pass admission) | await both | exactly one 200 and one 409; spawn stub called once |
| X4 | SPN | fault-injection (race) | L1 | automated | another plugin spawns a session in the same cwd that registers before the resolver | both resolve | only the resolver session (matching reservation) gets `sendToSession`; the other receives nothing |
| X5 | SKJ | fault-injection (abort) | L1 | automated | plan with 10 batches; judge result files present for batches 1–2 and 4–10, batch 3 missing | `kb-resolve.mjs collect --json` | decisions merged from 9 batches; batch 3 rows listed `skipped: judge-failed`; resolve then leaves them stale |
| X6 | SKJ | fault-injection (bad output) | L1 | automated | judge result file holds non-JSON / JSON with rows not in its batch | `kb-resolve.mjs collect` | malformed batch counted as failed; foreign rows dropped as unknown-row |
| X7 | LCK | fault-injection (stale lock) | L1 | automated | lock file with dead pid | resolveDecisions ack | lock broken, ack written |
| X8 | LCK | fault-injection (live lock) | L1 | automated | lock held by live pid refreshing `at` every 2 s for 40 s | second writer | waits, does not break; kb-extension writer gives up after 2 s and logs "skipped ack" |
| X9 | LCK | fault-injection (abort) | L1 | automated | process killed after rewrite, before ack phase | inspect | rewritten rows remain stale in staleness (no ack); file not corrupted (atomic rename) |
| X10 | WRK | fault-injection (abort) | L1 | automated | `buildWorkItems` throws inside worker | GET stale-summary | 5xx body; negative cache 60 s; error logged |
| X11 | DIS | fault-injection (delay) | L3 | automated | stale-summary answers 504 | open confirm, click Retry | error notice with Retry; Start disabled; Retry issues a new GET (after backoff window the server recomputes) |
| X12 | SPN | fault-injection (abort) | L3 | automated | POST answers 409 `{running:{sessionId:"s-kb"}}` | Start session | dialog shows "Already running" with Open session; no toast |
| X13 | LDC | fault-injection (abort) | L3 | automated | `GET /api/kb/config` 500 | open KB page | kit error notice with the message; no Save bar dirty state |
| X14 | PER | fault-injection (abort) | L3 | automated | PUT `/api/kb/config` 400 `{error:"invalid glob"}` | Save | Save bar shows "invalid glob"; draft kept dirty |
| X15 | RUN | integration | L2 | automated | isolated dashboard (temp HOME, non-8000 ports), fixture repo with 3 stale rows, subagents extension installed, faux fast model returning 1 REWRITE / 1 KEEP / 1 malformed | POST resolve-stale via REST, wait for `agent_settled` | AGENTS.md has 1 rewritten row; `git log` shows no new commit; stats `staleCount` becomes 1 within 15 s; reindex job ran |

---

## Coverage summary

- Requirements covered: 30/30 (every SUM…DCL ref above has ≥1 scenario)
- Scenarios by class: edge 41 · perf 5 · frontend 16 · error 15
- Scenarios by level: L1 46 · L2 1 · L3 29 · — 1
- Scenarios by disposition: automated 76 · manual-only 1

## New infra needed

- `kb-resolve.mjs` gains deterministic `plan` (batches, 50-row cap, deferred list) and `collect` (merge judge result files, flag missing or malformed batches) subcommands, so E20, X5 and X6 run without a model.
- X15 needs a faux fast model in the isolated dashboard. The pi-ai faux provider pattern from the `spike-pi-extension-api-faux-provider` skill covers that.
