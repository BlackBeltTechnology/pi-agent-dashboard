# DOX — packages/context-manager/src/__tests__

Vitest for the kernel. Harnesses in `helpers/` (own `AGENTS.md`). See change: context-manager-kernel.

| File | Purpose |
|------|---------|
| `agent-session.contract.test.ts` | Self-test of `helpers/agent-session.ts` on pi's real SDK. → see `agent-session.contract.test.ts.AGENTS.md` |
| `calibrate.test.ts` | Calibration script modes (E30) on tiny synthetic golden/negative fixtures with injected… → see `calibrate.test.ts.AGENTS.md` |
| `chassis-boundary.test.ts` | Boundary hooks (E36–E38, E40): `turn_end`/`agent_before_settle` entries chain, `continue` last-defined, throw changes neither; all nine B4 hooks silent in a refused session… → see `chassis-boundary.test.ts.AGENTS.md` |
| `chassis-compact.test.ts` | `session_before_compact` (E39): first non-null result wins, throw skipped, later not called; notification hooks call all, results ignored… → see `chassis-compact.test.ts.AGENTS.md` |
| `chassis-context.test.ts` | `context` hook (X2): messages chain, throwing consumer skipped with one warning… → see `chassis-context.test.ts.AGENTS.md` |
| `chassis-faults.test.ts` | Fault isolation (X1): throwing `tool_result`/`tool_call`/`turn_start` consumers (sync and async) skipped,… → see `chassis-faults.test.ts.AGENTS.md` |
| `chassis-hooks.test.ts` | Static hook allowlist (E52): recorded kernel `pi.on` events equal `CHASSIS_HOOKS` (one each; six kernel + nine B4 hooks)… → see `chassis-hooks.test.ts.AGENTS.md` |
| `chassis-nested-record.contract.test.ts` | Nested metadata (E49) on the real AgentSession with real `codemode`, session persisted: no `<parent>/1`… → see `chassis-nested-record.contract.test.ts.AGENTS.md` |
| `chassis-nested.contract.test.ts` | Nested calls (E35) on the real AgentSession with pi's `createCodemodeExtension` + `tools:["+codemode"]`:… → see `chassis-nested.contract.test.ts.AGENTS.md` |
| `chassis-reload.test.ts` | Reload (E11): `/reload` twice on the fake runner → one entry per owner per hook, one reindex for a markdown… → see `chassis-reload.test.ts.AGENTS.md` |
| `chassis-structured.test.ts` | `structuredContent` composition (E48): consumer A new `content` only → absent, B `content`+S2 → S2, C… → see `chassis-structured.test.ts.AGENTS.md` |
| `chassis.perf.budget.test.ts` | Dispatch budget (P1): 1,000 `tool_call` + 1,000 `tool_result` through the kernel with 5 no-op consumers per… → see `chassis.perf.budget.test.ts.AGENTS.md` |
| `chassis.test.ts` | Composition (E8): orders 10/20 whatever the bind order, `details` = order-20 return, next consumer sees… → see `chassis.test.ts.AGENTS.md` |
| `child-session.contract.test.ts` | In-process child (E12) on the real AgentSession: parent + child (`SessionManager.inMemory`, kernel +… → see `child-session.contract.test.ts.AGENTS.md` |
| `config.test.ts` | Flag resolution decision table (test-plan E1): env `1`/`0`/`yes`/unset × project × global file… → see `config.test.ts.AGENTS.md` |
| `context-get-markers.test.ts` | `context_get` markers (E40): lesson `b.md` `## X`,`## Y` + unknown section → section-missing marker listing… → see `context-get-markers.test.ts.AGENTS.md` |
| `context-get.test.ts` | `context_get` (E32): multi-section path-only → `(+N more sections` (= `kb_get`); Windows drive `ref` one docs… → see `context-get.test.ts.AGENTS.md` |
| `default-scope.test.ts` | Default scope docs-only (E27): strong lesson + weaker docs match, no `scope` → docs hit only, `outcomes… → see `default-scope.test.ts.AGENTS.md` |
| `docs-filter.test.ts` | Page length (E26): 25 lessons under docs source `.pi` outrank ≥12 docs; `context_search {scope:"docs",… → see `docs-filter.test.ts.AGENTS.md` |
| `docs-unavailable.test.ts` | No kb-extension (X4): `(docs unavailable)` not abstention text, outcome `unavailable`; json `+ []`; tagged in… → see `docs-unavailable.test.ts.AGENTS.md` |
| `extension-points.test.ts` | Consumer tools under the K1 lifecycle (E41) and `/context <name>` subcommands (E42): state check, duplicate refusal… → see `extension-points.test.ts.AGENTS.md` |
| `fake-pi.test.ts` | Self-test of `helpers/fake-pi.ts`. kb-extension alone reproduces doctrine-hook E18 first-contact;… → see `fake-pi.test.ts.AGENTS.md` |
| `first-run-injection.test.ts` | First run without `session_start` (E47, unit): kernel + real kb-extension, both load orders, first event… → see `first-run-injection.test.ts.AGENTS.md` |
| `floor-drift.test.ts` | `parseFloor` keeps a valid `chunks` (ignores string/negative/fractional/NaN without making the floor… → see `floor-drift.test.ts.AGENTS.md` |
| `floor.test.ts` | Abstention semantics (E29): raw floor with first-hit relevance v−ε / v / v+ε (below → `(no confident match)`… → see `floor.test.ts.AGENTS.md` |
| `fused-abort.budget.test.ts` | Budget-lane vitest: X5 abort while docs is blocked resolves the fused search < 2000 ms (condensed + json); same setup as the blocking twin via `helpers/fused-abort-rig.ts`. See change: migrate-budget-assertions; context-manager-kernel (task 9.9b). |
| `fused-abort.test.ts` | Stop on the real worker (X5): `logging-query-worker.mjs` over kb's blocking seam, docs/lessons/git requests… → see `fused-abort.test.ts.AGENTS.md` |
| `fusion.test.ts` | Fusion/format/empty query (E28), stub docs provider + stubbed `searchScope` lessons: A,L1,B,L2 tagged (docs… → see `fusion.test.ts.AGENTS.md` |
| `git-get.test.ts` | Git `context_get` = `kb_get` path (task 13.6, cases a–f): same index → equal text and details; two cold copies → one forge `list` each; pending refresh → cancelled at abort, no comments request until gate opens; held comments request → cancelled; no provider → `(git unavailable)`; throwing `gitGet` → `kb: retrieval failed (git provider error: …)`. → see `git-get.test.ts.AGENTS.md` Review r7 B2: cancelled fetch with `neighbors:1` (pre-abort, in-flight) → `{found:false, aborted:true}`. |
| `git-scope.test.ts` | Git scope parity, fusion, default (E36): single git scope text+`details` equal `kb_search` (condensed+json,… → see `git-scope.test.ts.AGENTS.md` |
| `git-single-operation.test.ts` | One provider operation per single git call (review B4/B6): floor on → one `gitSearch`, text from the judged… → see `git-single-operation.test.ts.AGENTS.md` |
| `git-floor.test.ts` | Git floor single scope (review B10): floor above first hit abstains for `scope:git` alone (condensed `(no… → see `git-floor.test.ts.AGENTS.md` |
| `handover-pause.test.ts` | Guard pause under the kernel (E10), both load orders: `kb_guard_pause 3` then a 3-search chain per turn; no guard text in turns 1-3, text in turn 4. Task 6.2. See change: context-manager-kernel. |
| `handover.test.ts` | Exactly-once (E9): kernel + real kb-extension, both load orders, with and without `session_start`. → see `handover.test.ts.AGENTS.md` |
| `hidden-kb-tools.contract.test.ts` | Cutover premise (E41), real `AgentSession`: a tool whose `prepareLoadout` hides… → see `hidden-kb-tools.contract.test.ts.AGENTS.md` |
| `identity.perf.budget.test.ts` | Identity-check budget (P2): cold `findOverlap` < 50 ms (best of 5 cold caches, rejects scheduler noise from… → see `identity.perf.budget.test.ts.AGENTS.md` |
| `identity.test.ts` | Identity table (E6): `npm:pi-hermes-memory@0.9.9`, path into `context-mode` dir, `npm:pi-blackhole` refuse… → see `identity.test.ts.AGENTS.md` |
| `inert.test.ts` | Flag off is inert (E2): 0 `pi.on`, 0 tools, 0 commands; prompt, active tools, tool result equal a run without… → see `inert.test.ts.AGENTS.md` |
| `kb-tools-unchanged.test.ts` | kb tools unchanged (E33): kernel active vs `PI_CONTEXT_MANAGER=0`:… → see `kb-tools-unchanged.test.ts.AGENTS.md` |
| `late-refusal.test.ts` | Late refusal (E7), both load orders with kb-extension: context-mode-sourced tool registered after prompt 1 →… → see `late-refusal.test.ts.AGENTS.md` |
| `lessons-alias-identity.test.ts` | Review r1 B1: two checkouts sharing one store via a `.pi` symlink, db not yet existing: one pass, one worker `dbPath`, one shutdown `closeDb`. See change: context-manager-kernel. |
| `lessons-shared-store-conflict.test.ts` | Review r2 B1: two checkouts with different lesson roots alias only the storage dir: other source set gets `failed` (exact `lessons provider error: lessons store shared by another root: <dir>` line), no pass, no `building`/`ok` over foreign rows; both orders; r4 B3: `lessonsCount` (cold store, no-roots path) creates no ownership, other checkout's first search builds. See change: context-manager-kernel. |
| `lessons-store-retarget.test.ts` | Review r3 B1: A and B share `.pi` by symlink; A indexes; only A's symlink is retargeted; B's pass fails (`STORE_MISMATCH` job end, no rows/coverage written); r4 B1: caller gets `stale` over the existing index, cold variant (no db) gets `failed` provider-error line. See change: context-manager-kernel. |
| `lessons-busy.budget.test.ts` | Budget-lane vitest: X6 deferred reindex under a held `BEGIN IMMEDIATE` never blocks the session thread (10 ms probe max gap < 100 ms). See change: migrate-budget-assertions; context-manager-kernel (task 8.4b). |
| `lessons-busy.test.ts` | lessons.db busy (X6): second `node:sqlite` connection holds `BEGIN IMMEDIATE`; 10 ms probe max gap < 100 ms;… → see `lessons-busy.test.ts.AGENTS.md` |
| `lessons-coverage.test.ts` | Coverage (K6.1, task 13.5): `seq`/`covered` cases i–vi: warm and cold passes; deferred and aborted at `onWalked`; fetch with nothing pending; debounce timer fires while parked. No `lessons.writes` or `lessons.indexed-gen` file ever written. |
| `lessons-first-build.test.ts` | First build under the pass lock (task 13.2, cases a–l): one `runIndexAtomic` per db; orphan `<db>.tmp-*` removed first; busy lock → `deferred`; join, restart, abort; real lock holder and real pass child. `drainPassJobs()` ends every case. → see `lessons-first-build.test.ts.AGENTS.md` |
| `lessons-freshness.test.ts` | Read-after-write (E24): `tool_result` write of `new.md` through the kernel, immediate lessons search finds it (no sleep); relative `edit` path too. Task 8.3. See change: context-manager-kernel. |
| `lessons-lock.test.ts` | Pass lock (K6.1, task 13.1): (a)–(f) busy while held, free after release or SIGKILL, one inode throughout; (g) `dir` is a regular file → not busy, error thrown; (h) 20 rounds, two children race → one `held`, one `busy`; (i) `sleep` leaves no abort listener. |
| `lessons-no-delete.test.ts` | No delete of store files (task 13.3): spies on `unlink`/`rm`/`rename`/`link`; `lessons.db` and `lessons.lock` keep one inode through build, reindex, shutdown; child A writes and searches, test deletes dir, child B rebuilds and finds `a.md`. |
| `lessons-pass-serialize.test.ts` | Pass serialisation across processes (task 13.4): B `busy` while A parked at `walked`; no `b.md` until A commits; `--no-lock` negative control shows overlap. Helpers: `lessons-pass-child*`, `no-lock-loader.mjs`. |
| `lessons-root-recreate.test.ts` | Review r1 B2: root removed → `empty` → recreated: a pass runs, deleted lesson not served (search, get, neighbors); root re-pointed by symlink also reconciles. See change: context-manager-kernel. |
| `lessons-root-removal.test.ts` | Removed lessons root (review B9): both roots indexed, project or global dir removed (or replaced by a regular… → see `lessons-root-removal.test.ts.AGENTS.md` |
| `lessons-root-reresolve.test.ts` | Review r5 B2: status from `project/subdir` before `git init project`, then lessons search from same cwd (same + new session) finds `project/.pi/lessons`; root never cached past its probe. Review r6/r7 B1: toplevel `repo ` (trailing space) and `repo\r` (trailing CR, POSIX) kept; only git's final LF stripped. See change: context-manager-kernel. |
| `lessons-shared-shutdown.test.ts` | Shutdown with two sessions on one shared reindex (review B3): ended session cancelled, posts no worker request; other session still served. See change: context-manager-kernel. |
| `lessons-shutdown-close-error.budget.test.ts` | Budget-lane vitest: B3 failed close still lets `session_shutdown` return < 2000 ms. See change: migrate-budget-assertions; context-manager-kernel (review r1 B3). |
| `lessons-shutdown-close-error.test.ts` | Review r1 B3: real worker whose handle close throws: shutdown logs `close not acknowledged: <reason>` once, returns, no throw; worker still serves (the < 2 s bound lives in `lessons-shutdown-close-error.budget.test.ts`). See change: context-manager-kernel; migrate-budget-assertions. |
| `lessons-shutdown.budget.test.ts` | Budget-lane vitest: X2 shutdown (a) parked reindex + queued requests resolves < 2000 ms, (b) wedged statement resolves < 2500 ms; rig `helpers/lessons-shutdown-rig.ts`. See change: migrate-budget-assertions; context-manager-kernel (task 8.4). |
| `lessons-shutdown.test.ts` | Shutdown (task 13.7): (a) reindex parked at `onLocked` opens no second db connection; after the handler the job ends `aborted` and the lock stays `held` by the holder; (b) statement released after the warning; second session's search returns `a.md`. → see `lessons-shutdown.test.ts.AGENTS.md` |
| `lessons-status-count.test.ts` | Status count is session-owned (review r3 B7): warm `lessonsCount` as the only operation → shutdown requests… → see `lessons-status-count.test.ts.AGENTS.md` |
| `lessons-warm-close-fault.test.ts` | Review r4 B2: spy on `SqliteFtsStore.prototype.close` throws once on the warm pass's write handle: attempt fails, `covered` unchanged, no `onWalked`, lock released, caller `stale`; next pass commits. See change: context-manager-kernel. |
| `lessons-warm-roots.test.ts` | Warm read vs root changes (review r3 B4): `context_get` neighbours (qualified ref) in one session after the… → see `lessons-warm-roots.test.ts.AGENTS.md` |
| `lessons-worker.test.ts` | Worker routing (E38): recording host, `SqliteFtsStore.prototype.search` stub: `search`+`fetch` ops on… → see `lessons-worker.test.ts.AGENTS.md` |
| `message-once.test.ts` | Nudge once (E19): kernel + kb-extension fake-pi; delivered turn 1, then `/reload` (fresh closures, same… → see `message-once.test.ts.AGENTS.md` |
| `message-single-run.test.ts` | One message per run (r4 B7): early cue + late onboarding, both load orders; r6 B4 early onboarding item held for the late binder; onboarding next run → see `message-single-run.test.ts.AGENTS.md` |
| `message.test.ts` | Message budgets (E18): (a) 3×300-char cue items prio 3/2/1 → items 3 and 2 only, ≤ 600 chars of item text;… → see `message.test.ts.AGENTS.md` |
| `negatives-validate.test.ts` | Negatives validation (E31) on a real kb store holding a doc with `zephyrquark` and a chunk of the negatives… → see `negatives-validate.test.ts.AGENTS.md` |
| `neighbours-worker.test.ts` | Docs neighbours in the worker (E51): recording host, `SqliteFtsStore.prototype.neighbors` stub: `context_get… → see `neighbours-worker.test.ts.AGENTS.md` |
| `outcomes.test.ts` | Per-scope outcomes (E39): lessons stub each of ok/stale/building/timeout/cancelled/failed(disabled, crashed)… → see `outcomes.test.ts.AGENTS.md` |
| `parity.test.ts` | Docs parity (E25): every query of both golden sets, `kb_search` vs `context_search {scope:"docs"}` json:… → see `parity.test.ts.AGENTS.md` |
| `pinned-bridge.test.ts` | Coexistence (E15): kernel + kb-extension + the real `registerDashboardContextInjector`, both orders, 2 turns:… → see `pinned-bridge.test.ts.AGENTS.md` |
| `pinned-empty.test.ts` | Nothing to pin (E17): `doctrine.inject: off` → no `context`, no `dox_doctrine` (a stale `context` is deleted), no message, both orders. See change: context-manager-kernel (task 7.4). |
| `pinned-forced.test.ts` | Forced prompt (E16): handler ahead of the kernel returns `systemPrompt`; forced text unchanged, `context`… → see `pinned-forced.test.ts.AGENTS.md` |
| `pinned.test.ts` | Byte stability (E14): 100 alternating user/custom turns, one SHA-256 of `context`, one doctrine fragment, no… → see `pinned.test.ts.AGENTS.md` |
| `registry-skew.test.ts` | Version skew (E13): kb-extension imported with `Symbol.for` redirected to `…v0` while the kernel reads `v1`;… → see `registry-skew.test.ts.AGENTS.md` |
| `rendering.test.ts` | Rendering contract (E44), stub providers: single scope untagged, byte-equal `kb_search` render (docs… → see `rendering.test.ts.AGENTS.md` |
| `resume.contract.test.ts` | Resume (E5) on the real AgentSession: session created without the package, resumed with the kernel `active` →… → see `resume.contract.test.ts.AGENTS.md` |
| `retry-run.contract.test.ts` | Manual Retry run kind (E50) on the real AgentSession: after a user prompt,… → see `retry-run.contract.test.ts.AGENTS.md` |
| `rollback.contract.test.ts` | Rollback (task 13.7) on the real-`AgentSession` harness + recording host: session 1 `active`, `/context` with a removed subcommand → one usage line naming `status`; no `closeDb` recorded; byte snapshot of `context_manager/` and kb store unchanged; next session inert. → see `rollback.contract.test.ts.AGENTS.md` |
| `scopes-lessons.test.ts` | First use/subdirectory/unconfigured (E23): global lesson, cwd `<root>/packages/x` → db at `<root>`, nothing… → see `scopes-lessons.test.ts.AGENTS.md` |
| `scopes.test.ts` | Single appearance (E22): docs scope excludes lessons root in the query, lessons returns `a.md` once, total… → see `scopes.test.ts.AGENTS.md` |
| `search-details.test.ts` | K11 `context_search` `details`: single docs scope keeps `hits`/`outcomes` + `scopes.docs`… → see `search-details.test.ts.AGENTS.md` |
| `search.perf.budget.test.ts` | Warm latency (P3): 100 golden queries, cached fixture index copy + populated `lessons.db`,… → see `search.perf.budget.test.ts.AGENTS.md` |
| `state.test.ts` | State machine (E3): start states `active`/`disabled`/`refused`; mid-session flag flips leave state, reload… → see `state.test.ts.AGENTS.md` |
| `refusal-tools.test.ts` | Refusal tool scope (review B11): initial refusal keeps another extension's active… → see `refusal-tools.test.ts.AGENTS.md` |
| `status.test.ts` | `/context status` (task 13.7): read-only; unknown subcommand and no argument = status; usage names `status` only. (a) refused through a `context-mode` tool source shows `state: refused`, package. → see `status.test.ts.AGENTS.md` |
| `subagent-child.contract.test.ts` | Real producer child (E47): real `pi-dashboard-subagents` 0.9.0 lead (harness of agent-teams-plugin… → see `subagent-child.contract.test.ts.AGENTS.md` |
| `tools-registration.contract.test.ts` | Tool registration (E4) on the real AgentSession: `active` registers + activates both tools; `disabled`… → see `tools-registration.contract.test.ts.AGENTS.md` |
| `worker-only.test.ts` | Worker-only kernel retrieval (E42): `KB_QUERY_WORKER=0` and a `workerUrl` that fails to load: every scope… → see `worker-only.test.ts.AGENTS.md` |
| `skills-rank.test.ts` | Ranker (E27/E29/E30): release-cut found for a version-bump query, Unicode tokenizer, body fallback with empty descriptions, empty query, `bodySnippet` cache. |
| `skills-rank.perf.budget.test.ts` | Ranking budget (P1): 200 queries on a 500-skill catalogue, p95 ≤ 25 ms; runs only with `RUN_BUDGET_TESTS=1`. |
| `skills-entry.test.ts` | Entry factory (E7): kernel × skills on/off with a recording pi; module-graph probe proves skills-only mode loads no kernel module. |
| `skills-default-off.contract.test.ts` | Default-off contract (E3): real pi SDK + stub model; session with the package equals one without (system, tools, messages). |
| `skills-section.contract.test.ts` | Pinned block on real pi (E15/E16/E4/E10/E11-E14/E17-E21/X5): catalogue seeded by an earlier extension; size, pin order, identical re-render, per-session settings, step-aside at 29/30, guards before/after, hidden reader, 110-char cut. Also the D2 pi-bump seam. |
| `skills-forced.test.ts` | Forced prompt (E22-E24): skills never override it; exactly one `[context-manager]` forced line per session (kernel refused / skills-only / kernel active). |
| `skills-tool.test.ts` | `skill_search` execute seam (E25/E26/E28/E31/E32/E33/X1): bound-catalogue only, limit clamp, no-match line, load cap, unreadable file. |
| `skills-tools.contract.test.ts` | `skill_search` activation (E35-E39): project override off, `--tools` allowlist, resume, restored tool in an off session, reserved name. |
| `skills-refusal.test.ts` | Skills with kernel off (E9) and active→refused (E8): `skill_search` and pinned block stay, kernel tools follow the kernel. |
| `skills-hint.test.ts` | Skills hint (E34, E40-E47): content and skip rules (6 words, `/`, `<skill name=`, floor, 3 names / 300 chars, hint:false), accepted guard-order leak, one message per kernel state (active with cues, onboarding run, refused, skills-only, custom run). |
| `skills-status.test.ts` | Skills status/log (E48-E50): one `[context-manager] skills:` line at the first `turn_start`; `/context status` skills block in skills-only, before any run (`not yet bound`) and refused states. |

