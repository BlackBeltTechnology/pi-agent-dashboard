# DOX — packages/context-manager/src/__tests__

Vitest for the kernel. Harnesses in `helpers/` (own `AGENTS.md`). See change: context-manager-kernel.

| File | Purpose |
|------|---------|
| `agent-session.contract.test.ts` | Self-test of `helpers/agent-session.ts` on pi's real SDK. → see `agent-session.contract.test.ts.AGENTS.md` |
| `calibrate.test.ts` | Calibration script modes (E30) on tiny synthetic golden/negative fixtures with injected… → see `calibrate.test.ts.AGENTS.md` |
| `chassis-faults.test.ts` | Fault isolation (X1): throwing `tool_result`/`tool_call`/`turn_start` consumers (sync and async) skipped,… → see `chassis-faults.test.ts.AGENTS.md` |
| `chassis-hooks.test.ts` | Static hook allowlist (E52): recorded kernel `pi.on` events equal `CHASSIS_HOOKS` (one each), none of… → see `chassis-hooks.test.ts.AGENTS.md` |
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
| `fake-pi.test.ts` | Self-test of `helpers/fake-pi.ts`. kb-extension alone reproduces doctrine-hook E18 first-contact;… → see `fake-pi.test.ts.AGENTS.md` |
| `first-run-injection.test.ts` | First run without `session_start` (E47, unit): kernel + real kb-extension, both load orders, first event… → see `first-run-injection.test.ts.AGENTS.md` |
| `floor-drift.test.ts` | `parseFloor` keeps a valid `chunks` (ignores string/negative/fractional/NaN without making the floor… → see `floor-drift.test.ts.AGENTS.md` |
| `floor.test.ts` | Abstention semantics (E29): raw floor with first-hit relevance v−ε / v / v+ε (below → `(no confident match)`… → see `floor.test.ts.AGENTS.md` |
| `fused-abort.test.ts` | Stop on the real worker (X5): `logging-query-worker.mjs` over kb's blocking seam, docs/lessons/git requests… → see `fused-abort.test.ts.AGENTS.md` |
| `fusion.test.ts` | Fusion/format/empty query (E28), stub docs provider + stubbed `searchScope` lessons: A,L1,B,L2 tagged (docs… → see `fusion.test.ts.AGENTS.md` |
| `git-get.test.ts` | Git `context_get` + missing provider (E37): `context_get {scope:git, ref:pr/12}` text+`details` equal… → see `git-get.test.ts.AGENTS.md` |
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
| `lessons-busy.test.ts` | lessons.db busy (X6): second `node:sqlite` connection holds `BEGIN IMMEDIATE`; 10 ms probe max gap < 100 ms;… → see `lessons-busy.test.ts.AGENTS.md` |
| `lessons-claim-fence-process.test.ts` | Fenced former holder (review r3 B2), two real processes: child (`helpers/lessons-frozen-holder.ts`, tsx)… → see `lessons-claim-fence-process.test.ts.AGENTS.md` |
| `lessons-claim-fence.test.ts` | Fenced former holder (review r3 B2), in-process `node:fs` hooks: claim swapped after the sweep / at the… → see `lessons-claim-fence.test.ts.AGENTS.md` |
| `lessons-claim-recovery.test.ts` | Claim recovery (X11): live unrelated child PID in `<db>.build-claim`, leftover `<db>.tmp-<pid>`+`-wal`; mtime… → see `lessons-claim-recovery.test.ts.AGENTS.md` |
| `lessons-ownership.test.ts` | Claim ownership (review B2): stale takeover only under `<claim>.takeover` (live lock → `building`, claim… → see `lessons-ownership.test.ts.AGENTS.md` |
| `lessons-first-build.test.ts` | First-build coordination (X9): (a) two sessions one `runIndexAtomic`/one temp; (b) foreign live claim →… → see `lessons-first-build.test.ts.AGENTS.md` |
| `lessons-freshness.test.ts` | Read-after-write (E24): `tool_result` write of `new.md` through the kernel, immediate lessons search finds it (no sleep); relative `edit` path too. Task 8.3. See change: context-manager-kernel. |
| `lessons-lock-race.test.ts` | Takeover lock + purge hold (review B2): slower contender interleaved at stat→unlink leaves the faster lock;… → see `lessons-lock-race.test.ts.AGENTS.md` |
| `lessons-purge.test.ts` | Purge barrier (X10): `closeDb(db,{hold:true})` uncapped (> 2 s), queued search settles before ack, search… → see `lessons-purge.test.ts.AGENTS.md` |
| `lessons-root-removal.test.ts` | Removed lessons root (review B9): both roots indexed, project or global dir removed (or replaced by a regular… → see `lessons-root-removal.test.ts.AGENTS.md` |
| `lessons-shared-shutdown.test.ts` | Shutdown with two sessions on one shared reindex (review B3): ended session cancelled, posts no worker request; other session still served. See change: context-manager-kernel. |
| `lessons-shutdown.test.ts` | Shutdown (X2): `session_shutdown` → `release(owner)`, aborts reindex wait, `closeDb` no hold acked before… → see `lessons-shutdown.test.ts.AGENTS.md` |
| `lessons-status-count.test.ts` | Status count is session-owned (review r3 B7): warm `lessonsCount` as the only operation → shutdown requests… → see `lessons-status-count.test.ts.AGENTS.md` |
| `lessons-takeover-window.test.ts` | Round 6 B1: holder resumes while the successor still BUILDS (publish removes only its own inode; purge/sweep restoration keeps both entries); claim `gen`. R7 B1: "Superseded holder resumes after takeover" (builder/purger publish/delete nothing; displaced store rebuilt, sources untouched; failed put-back link keeps the temp). → see `lessons-takeover-window.test.ts.AGENTS.md` |
| `lessons-unsupported-publish.test.ts` | R9 B5 (cm half): kb `runIndexAtomic` mocked `{status:"unsupported"}` → every lessons search `failed` + `kb: retrieval failed (lessons provider error: filesystem without hard links)`, no hits, build retried. See change: context-manager-kernel (review r9 B5). |
| `lessons-warm-fence.test.ts` | R9 B3, two processes: older warm pass (child `FREEZE_AT=begin`, frozen before its write transaction, EMPTY root) loses its claim to a successor that indexes `new.md`; resumed, its in-transaction fence rolls its deletion back; the synced session still finds `new.md`. See change: context-manager-kernel (review r9 B3). |
| `lessons-warm-foreign-wait.test.ts` | R9 B6: a lessons search awaits a foreign warm pass (child frozen `reindex`): finishes in budget → reindex → `ok` with the new lesson; outlasts a 500 ms budget → `stale` with the existing hit; abort → `cancelled`. See change: context-manager-kernel (review r9 B6). |
| `lessons-warm-roots.test.ts` | Warm read vs root changes (review r3 B4): `context_get` neighbours (qualified ref) in one session after the… → see `lessons-warm-roots.test.ts.AGENTS.md` |
| `lessons-warm-serialize.test.ts` | R8 B3: a newer warm pass cannot index while an older pass (child frozen after its walk) holds the claim → `stale`; the older pass deletes nothing; next search finds the new lesson. → see `lessons-warm-serialize.test.ts.AGENTS.md` |
| `lessons-worker.test.ts` | Worker routing (E38): recording host, `SqliteFtsStore.prototype.search` stub: `search`+`fetch` ops on… → see `lessons-worker.test.ts.AGENTS.md` |
| `lessons-write-marker.test.ts` | Round 6 B3: write by another process during a first build (builder child frozen at publish) → builder session finds it via `lessons.writes`. → see `lessons-write-marker.test.ts.AGENTS.md` |
| `lessons-write-generation.test.ts` | Round 7 B3: writer child (no db seen, frozen before its marker append, exits without debounce) appends after the builder child published+synced → builder's next search finds the lesson; dirty pass at budget expiry → `stale`; writer child that sees a db and exits before its debounce → another session's search finds the lesson (hook records every write). See change: context-manager-kernel. |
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
| `rollback.contract.test.ts` | X3 on the real-`AgentSession` harness + recording host: session 1 `active` (docs + lessons searches, markdown… → see `rollback.contract.test.ts.AGENTS.md` |
| `scopes-lessons.test.ts` | First use/subdirectory/unconfigured (E23): global lesson, cwd `<root>/packages/x` → db at `<root>`, nothing… → see `scopes-lessons.test.ts.AGENTS.md` |
| `scopes.test.ts` | Single appearance (E22): docs scope excludes lessons root in the query, lessons returns `a.md` once, total… → see `scopes.test.ts.AGENTS.md` |
| `search-details.test.ts` | K11 `context_search` `details`: single docs scope keeps `hits`/`outcomes` + `scopes.docs`… → see `search-details.test.ts.AGENTS.md` |
| `search.perf.budget.test.ts` | Warm latency (P3): 100 golden queries, cached fixture index copy + populated `lessons.db`,… → see `search.perf.budget.test.ts.AGENTS.md` |
| `state.test.ts` | State machine (E3): start states `active`/`disabled`/`refused`; mid-session flag flips leave state, reload… → see `state.test.ts.AGENTS.md` |
| `refusal-tools.test.ts` | Refusal tool scope (review B11): initial refusal keeps another extension's active… → see `refusal-tools.test.ts.AGENTS.md` |
| `status.test.ts` | E34 `/context status`: (a) refused through a `context-mode` tool source shows `state: refused`, package,… → see `status.test.ts.AGENTS.md` |
| `subagent-child.contract.test.ts` | Real producer child (E47): real `pi-dashboard-subagents` 0.9.0 lead (harness of agent-teams-plugin… → see `subagent-child.contract.test.ts.AGENTS.md` |
| `tools-registration.contract.test.ts` | Tool registration (E4) on the real AgentSession: `active` registers + activates both tools; `disabled`… → see `tools-registration.contract.test.ts.AGENTS.md` |
| `worker-only.test.ts` | Worker-only kernel retrieval (E42): `KB_QUERY_WORKER=0` and a `workerUrl` that fails to load: every scope… → see `worker-only.test.ts.AGENTS.md` |
