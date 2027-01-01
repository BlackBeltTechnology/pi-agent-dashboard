# DOX — packages/extension/src/__tests__/helpers

Test helpers (excluded from coverage). One row per file.

| File | Purpose |
|------|---------|
| `alias-seam-harness.ts` | Real-bus harness for the alias seam tests: `mutableRegistry(models)` (swap `models`/`auth` per… → see `alias-seam-harness.ts.AGENTS.md` |
| `auto-start-deps.ts` | `makeDeps`, `cfg`, `WORKTREE_CLI`, `HOST_CLI`, `BUDGET`; `dir` live binding via `setupLockDir()`. Shared by `server-auto-start-guarded` blocking + budget files. See change: migrate-budget-assertions. |
| `bridge-inbound-peaks.ts` | Recorded peak inbound load per bridge connection (3 prompts/s, burst 8, 1 concurrent bash, /reload fan-out 40). Defaults in `inbound-limits.ts` must stay ≥ 3× these; BP1 asserts it. See change: harden-bridge-inbound-and-discovery (task 2.1). |
| `bridge-instance-stub.ts` | `makeStubPi`, `makeStubConnection`, `makeStubInstance(overrides, {generation, shared, pi})`. Stub `pi` records `pi.on` handlers in `handlers`. Unset instance fields stay `undefined` so an unexpected read fails loudly. See change: test-trust-audit. `makeStubInstance` supplies a real default `inboundLimits` (`createInboundLimits()`). See change: harden-bridge-inbound-and-discovery. |
| `bridge-source.ts` | `readBridgeSource(file)` reads `bridge.ts` / `bridge-handlers/*.ts` with the `inst.` prefix stripped. Source-text guards pin closure names, not access paths. See change: test-trust-audit. |
| `bridge-tls-child.ts` | Child-process harness for bridge TLS trust-store tests. See change: prove-vault-bridge-tls. |
| `btw-harness.ts` | `makeBtwHarness(opts)`: side-thread controller over a fake (or real `SessionManager`) session, scripted faux `streamSimple` (`deltas`, `hold`, `error`, `throws`), REAL follow-up buffer + hand-off delivery, recorders for frames, feedback, logs, `appendEntry`. See change: add-btw-side-thread. |
| `cli-sign-in-kit.ts` | `signInKit()`: real runner against the fake login program; own folders, ports and `PATH` (fakes and `node` only, so no real login can start). `lastAddress()`. See change: add-mid-turn-tool-oauth. |
| `connection-drop-report-harness.ts` | `MockWebSocket` (`throwOnSend`), `flush`, `deferred`, `connect` (open socket, `getSessionId` -> "S_self"), `reports`. Shared by `connection-inbound-drop-report` blocking + budget files. See change: migrate-budget-assertions. |
| `connection-fakes.ts` | `MockWebSocket`, `CONTROL_TYPES`, `isControl`, `cms`, `mk`, `flush` for `ConnectionManager` dropped-frame suites. Caller `afterEach` disconnects `cms`. See change: migrate-budget-assertions. |
| `connection-pump-harness.ts` | `MockWebSocket`, `flush`, `deferred`, `connect` for inbound-pump suites. Shared by `connection-inbound-pump` blocking + budget files. See change: migrate-budget-assertions. |
| `credential-guard-harness.ts` | `setupHome()` hooks (temp HOME; `home`/`logs` live bindings), `plugin`, `vault`, `make`, `blocked` for credential-guard handler suites. See change: migrate-budget-assertions. |
| `event-bus-host.ts` | `makeHost()` = one shared `EventEmitter` + two independent `events` facades (`bridgeEvents`, `foreignEvents`), pi's real topology. `makeDeps(over)` = `EventBusForwardingDeps` recording `sent` / `buffered` / `marked`. See change: skip-rpc-probes-in-event-forwarder. |
| `fixture-leaf.ts` | Fixture leaf cert helper for bridge TLS tests. See change: prove-vault-bridge-tls. |
| `implement-it-cli.ts` | Harness for the implement-it dispatcher: `startStub(route, bus)` stub dashboard (HTTP routes, auto ws-ticket, `/ws` bus with `sessions_snapshot` (`snapshot:false` stalls) + `onMessage`, records `requests`/`busMessages`), `runDispatch(args, {port, cwd})` runs real `dispatch.ts` via `tsx` (`DISPATCH` resolved from `import.meta.url`), `repoWithChange(change)` temp repo, `GIT_ENV` identity, `gitIn`. See change: implement-it. |
| `inbound-limits-harness.ts` | `setup`, `run`, `feedbacks`, `B`, `R` for inbound-limits prompt-bucket suites. Importing file owns the `vi.mock` calls. See change: migrate-budget-assertions. |
| `project-trust-fixtures.ts` | `setupTrustRoot()` hooks (`root`/`agentDir`/`logs` live bindings), `cfg`, `mkdir`, `entryFor`, `snap`, `decide`, `liveSnap`, `decideLive`, `live` + `useLiveHttpServer()` loopback HTTP fixture, `bridgeDeps`, `budget`. See change: migrate-budget-assertions. |
| `settle-prompts.ts` | Settle helper for deliberately in-flight `PromptBus.request` calls in tests (no reject path, so floating requests are safe). |
| `sudo-askpass-cache-fixtures.ts` | `setupCacheHarness()` hooks (`h` live binding), `entry`, `hit`, `cached`, `lastCacheFrame` for sudo-askpass cache suites. See change: migrate-budget-assertions. |
| `transcript-backfill-fixtures.ts` | `setupBackfillDir()` hooks (`dir`/`file` live bindings), `line`, `writeLines` for transcript-backfill suites. See change: migrate-budget-assertions. |
| `usage-drain-fixtures.ts` | `usage`, `makeSm` (fake session manager), `usageEntry` for usage-drain suites. See change: migrate-budget-assertions. |
| `vault-held-values.ts` | `setupHeldValues()` hook (`entries`/`version` live bindings), `state`, `hold` for vault redaction suites. See change: migrate-budget-assertions. |
