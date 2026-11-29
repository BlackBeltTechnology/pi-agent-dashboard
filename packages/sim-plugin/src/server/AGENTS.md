# DOX — packages/sim-plugin/src/server

See change: add-self-improvement-memory.

| File | Purpose |
|------|---------|
| `index.ts` | Default-export `registerPlugin(ctx)`: known cwds from `host.knownFolderCwds` (fallback session cwds), mounts routes, starts `SimObserver` (hourly when `autoObserve`), shuts it down on close. |
| `observe-worker.mjs` | Worker bootstrap: imports `pi-dashboard-sim-extension/observe-worker`. |
| `observer.ts` | `SimObserver` (worker inherits env; workerData = agentDir/windowN/redo): one observation at a time in a worker thread (`start(redo)` → false when running), progress + `lastRun` status, `cancel`, `schedule`, `whenIdle`, `shutdown` (terminate). Logs start/done/failure. |
| `sim-routes.ts` | `mountSimRoutes(fastify, {agentDir, knownCwds, admitOptions, observer})`: GET problems / problems/:id / unlinked / config; POST events / unlinked/:id/link / observe; DELETE unlinked/:id; PUT config. cwd via `admitCwd`+`admissionAllows` (400/503/403); ids `ID_RE` (400); project scope needs git (400); writes through core (`writeEvent`, `linkDraft`, `writeConfigPatch`). Global config PUT keeps known keys only, clamps budget ≤64 KB, N ≤200, list sizes. Content-screened attempts redacted (`[withheld]`, no files/prediction values/run); web-derived stay readable for review. Response `unreadable` = malformed record count. |
| `__tests__/entry.test.ts` | Server entry default-exports `registerPlugin`. |
| `__tests__/observer-perf.budget.test.ts` | P3: `/api/health` p95 < 500 ms during a 6,100-file run, measured in a child process (`helpers/p3-probe.ts`). Nightly. |
| `__tests__/observer.test.ts` | Worker run, single-flight, `lastRun` counts. |
| `__tests__/sim-routes.test.ts` | Reads, X13 access (403/400, tiers E33), X12 link refusal, link/dismiss, events, E32 config. |
| `__tests__/helpers/p3-probe.ts` | Child-process P3 probe (Fastify health + event-loop delay while the observer runs). |
