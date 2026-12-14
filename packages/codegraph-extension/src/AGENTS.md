# DOX — packages/codegraph-extension/src

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `extension.ts` | Extension entry. Registers `codegraph_explore` (routes code-structure/who-calls/blast-radius here, docs → kb_search) + its OWN `tool_result` write/edit hook → `lifecycle.scheduleSync` + `session_shutdown`. Env: CODEGRAPH_SYNC_DEBOUNCE_MS (800), CODEGRAPH_QUERY_TIMEOUT_MS (10000), CODEGRAPH_RECONCILE_BUDGET_MS (3000). See change: add-codegraph-code-plane. |
| `index.ts` | Barrel. Default extension + lifecycle exports. |
| `lifecycle.ts` | Pure (no pi imports). `createLifecycle(driver,opts)`: `explore` (resolve → status → not-ready ⇒ guidance + ONE background init; failed init retried once after 5 min cooldown then latched+surfaced; ready ⇒ bounded reconcile (`pendingTotal>0` → sync, budget 3s, stale fallback) → explore), `scheduleSync` (per-cwd trailing debounce 800ms, coalesced, skips md/`.codegraph`/`.git`/`node_modules`/build dirs), `stateOf`, `evict`, `shutdown`. `isSourceWrite` = sync gate (NOT kb `isNudgeEligible`); excludes the `CODEGRAPH_DIR`-aware data dir (`codegraphDirName()` read per call). A `busy`/`lock-held` init is not a failure and never latches. Corrupt own index (status corruption signature, or not-initialized over own non-empty db via `hasOwnDatabase`) → `routeToHeal`: ONE background `driver.heal` per cwd (`healRunning`/`healSpent`), outcome `building` + `healScheduled`; `heal` optional on `LifecycleDriver`. See change: codegraph-project-config-wizard. |
| `__tests__/extension.test.ts` | Tool registration + hook wiring vs mocked driver. Routing description, passthrough, own tool_result hook, markdown/error/non-write ignored. |
| `__tests__/lifecycle.test.ts` | Lifecycle vs fake driver + fake timers: debounce 799/801/50ms, exclusion table, burst bound, coalescing, cold-start non-blocking, interrupted init not-ready, failure≠absence, timeout degrade, failed-init cooldown/retry-once/latch, reconcile budget. test-plan E1–E5,E16,E17,P3,X1–X4,X7. |
| `__tests__/lifecycle-busy.test.ts` | `busy` init is not a failure, never latches; `CODEGRAPH_DIR`-aware write exclusion. test-plan X3. |
| `__tests__/lifecycle-heal.test.ts` | `explore` gate routes corruption signature / not-initialized-over-own-db to heal (fake driver). One heal per cwd; refusal spends it. |
| `__tests__/reconcile-latency.test.ts` | Explore reconcile under a live lock: foreground makes ONE attempt, never waits, served inside reconcile budget. Real driver + fake binary. test-plan P1. |
