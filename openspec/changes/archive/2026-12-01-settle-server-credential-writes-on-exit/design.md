## Context

pi 1.6 exposes `ModelRuntime.settleCredentialWrites()` → `RuntimeCredentials.settled()` (`node_modules/@earendil-works/pi-coding-agent/dist/core/runtime-credentials.js:44-45`). It awaits `Promise.all(pendingModifications)` — a **snapshot** of modifications registered so far. An OAuth refresh runs inside `modify()`, so it is registered for its whole network round-trip; a refresh that has not yet called `modify()` is invisible to it. `update-pi-core-1-6-adopt-apis` D4 drafted a one-shot settle and was rejected for exactly that.

**The refresh→pending chain (verified on the vendored pi 1.6.0 / pi-ai).** `ModelRuntime.create` builds `new RuntimeCredentials(options.credentials)` and passes it to `createModels({credentials, ...})` (`pi-coding-agent/dist/core/model-runtime.js:76-80`). `runtime.getAuth` → `models.getAuth` → `resolveStoredOAuth` → `refreshStoredOAuthCredential` → `credentials.modify(providerId, fn)` (`pi-ai/dist/auth/resolve.js:70`, the network refresh runs inside `fn`) → `RuntimeCredentials.modify` adds the promise to `pendingModifications` synchronously at the call (`runtime-credentials.js:32-37`). `models.login` also goes through `credentials.modify` (`pi-ai/dist/models.js:382`). The runtime's own background `void this.refresh({allowNetwork:false})` calls (`model-runtime.js:650,689,696,722,732`) never hit an OAuth endpoint (no network), so they start no token refresh; that assumption is pinned by the existing `runtimeCreateOptions` test (`allowModelNetwork:false`, `refreshOnCreate:false`). T-contract (T6) asserts it.

The server owns ONE runtime (`packages/server/src/model-proxy/server-model-runtime.ts:132` `getServerModelRuntime`, memoized). Only two production sites start runtime auth work: `packages/server/src/model-proxy/internal-auth-storage.ts:156` (`runtime.getAuth`, the refresh path) and `packages/server/src/model-proxy/registry-singleton.ts:158` (`runtime.streamSimple`). `checkAuth` (`auth/runtime-provider-catalogue.ts:86`) refreshes nothing and writes nothing. The dashboard's own `auth.json` writes hold a lock across a synchronous read-modify-write only (spec `provider-auth-server`: "auth.json atomic write with locking"), so `process.exit` cannot cut one in half; the exposed write is the runtime's async refresh.

Exit paths today (none waits for credentials):

| Path | Where | Exit |
|---|---|---|
| idle auto-stop | `spawn-process/idle-timer.ts:44-45` | `await stopServer(); process.exit(0)` — `server.stop()` at `server.ts:5761` |
| `POST /api/shutdown` | `routes/system-routes.ts:1567-1590` | `setTimeout(() => process.exit(0), 100)` |
| `POST /api/restart`, Electron | `routes/system-routes.ts:1659-1661` | `setTimeout(() => process.exit(ELECTRON_RESTART_EXIT_CODE), 200)` |
| `POST /api/restart`, standalone | `routes/system-routes.ts:1701` | `spawnRestart(...)`, then `setTimeout(() => process.exit(0), 200)`; the orchestrator also SIGTERMs the old PID, SIGKILL after 3 s (`spawn-process/restart-helper.ts:193-198`) |
| SIGTERM / SIGINT | `cli.ts:392-406` `onExitSignal` | `recordExitIntent("signal"); server.flush(); process.exit(0)` — immediate |

The proposal names `lifecycle/home-lock-release.ts` as a racing SIGTERM owner. It is not, in the server: `server.ts:4336-4344` passes `installHandlers: false` to `establishHomeRendezvous`, so `cli.ts` is the only SIGTERM/SIGINT owner. The ordering risk is a **future** registration, so it is pinned by a static test (D5), not re-engineered.

Caller budgets: CLI `postShutdown` 5 s fetch (`cli.ts:712`, `AbortSignal.timeout(5000)`) then a PID wait; Electron `postShutdown` 3 s fetch (`server-lifecycle.ts:598`) then a graceful PID poll bounded by `FORCE_GRACEFUL_MS` = 5 s (`server-lifecycle.ts:566`) then the signal ladder. Both `/api/shutdown` and `/api/restart` reply `{ok:true}` BEFORE the exit timer, so the settle runs after the reply and the callers' fetch timeouts are not consumed by it. The binding limit is the restart orchestrator's 3 s SIGTERM→SIGKILL (`restart-helper.ts:193-198`). Other `process.exit` sites are all pre-runtime and out of scope: `server.ts:700` (rotation error before listen), `auth/node-guard.ts:88` (startup check), and the CLI sub-commands in `cli.ts:1903-1998` (client-side commands that never host a runtime).

## Goals / Non-Goals

**Goals**
- Every exit path the server controls waits (bounded) for in-flight runtime credential writes, including writes that start after any snapshot.
- No new auth work starts once an exit has committed.
- Fits inside 3 s.

**Non-Goals**
- Crash, `SIGKILL`, `taskkill /F`, power loss, `uncaughtException`: not interceptable. Unchanged.
- `process.on("exit")` handlers: synchronous, cannot await.
- Interactive login completion and API-key CRUD: synchronous locked RMW, not cut by exit.
- Changing pi, `home-lock-release.ts`, or any wire/API shape.

## Decisions

**D1. A module `lifecycle/credential-exit-barrier.ts` owns gate + settle.** Exports `exitBarrier` with `closeGate()`, `isClosed()`, `reopen()`, `guard(work)` (rejects `ServerStoppingError` when closed, else tracks the promise in an in-flight set), `assertOpen()` (for `streamSimple`, which must not hold the barrier for a whole stream), `settle(budgetMs?)`; `CREDENTIAL_SETTLE_BUDGET_MS = 2000`; `ServerStoppingError` (`code: "SERVER_STOPPING"`). `InternalAuthStorage` keeps its per-provider single-flight: a caller arriving after the gate closed while a flight is already pending JOINS it (no new runtime work starts, and the flight is tracked), so it may still receive the credential; only the flight starter and any new flight pass through `guard`. Intended — rejecting joiners would fail requests whose refresh is already being waited for. Rejected alternative: patching `RuntimeCredentials.modify` — private to pi, version-fragile.

**D1b. Exit code latch.** `/api/restart` on the Electron branch must exit with `ELECTRON_RESTART_EXIT_CODE`; the orchestrator's SIGTERM can arrive inside the same window and `onExitSignal` would exit 0, turning a restart into a shutdown. `exitBarrier` therefore holds a write-once `exitCode` (`commitExit(code)`); the first committer wins, `settleThenExit` always exits with the latched code, and `onExitSignal` commits 0 only if nothing is latched. The restart route commits its code at the point of no return (D4).

**D2. Settle is a loop, not a snapshot.** `settle()`: `closeGate()` first; then up to N=5 passes of {await `allSettled(inflight)`; await the runtime's `settleCredentialWrites()`; yield one macrotask (`setImmediate`)}; stop when a pass finds the in-flight set empty and the runtime wait returned without new in-flight work. The whole loop, including awaiting a mid-creation runtime (D3), races the budget; the loop never rejects (every await is caught and logged by error code only). Rationale: closing the gate first guarantees the in-flight set only shrinks; the in-flight wait covers the gap between a `getAuth` call and its `modify()` registration that `settled()` cannot see; the loop covers a modification registered mid-pass. `streamSimple` is gate-only (not tracked, a stream may run minutes); its refresh registers a modification within its first ticks, which the macrotask yield + second pass absorbs. Residual risk: a `streamSimple` refresh that has not reached `modify()` within one macrotask. Accepted and documented; the budget exit is the backstop.

**D3. The runtime is peeked, never created.** `server-model-runtime.ts` gains `peekServerModelRuntime(): Promise<ServerModelRuntimeHandle> | null` (the memoized `pending`, no side effect). If the runtime is mid-creation, settle awaits that promise inside the same budget race; if creation rejected or the runtime lacks `settleCredentialWrites` (older pi), skip with one log line. `ServerModelRuntime` gains optional `settleCredentialWrites?(): Promise<void>`.

**D4. Gate closure at the point of no return.** `/api/shutdown`: after `recordExitIntent` (no failure path follows). `/api/restart`: after the ephemeral refusal, CLI-path and loader checks, immediately before `spawnRestart` / the Electron `setTimeout` — never at the top, or a refused restart would leave the server permanently refusing auth. `server.stop()`: first statement after `serverStopping = true` (stop is committal). SIGTERM/SIGINT: in `onExitSignal`. Tests that create and stop several servers in one process: `createServer` calls `exitBarrier.reopen()` so the module singleton never carries a closed gate across instances. Requirement: create/stop cycles in one process are strictly sequential (overlapping A-stopping/B-created would reopen A's gate); a per-server barrier instance was rejected because the runtime and its two call sites are module-level.

**D5. One exit helper, shared settle.** `settleThenExit(code, {budgetMs, exit = process.exit, log})` in the same module: `exitBarrier.commitExit(code)` (write-once, D1b), `await exitBarrier.settle(budgetMs)`, then `exit(<latched code>)`. `settle()` memoizes its promise; the memo is cleared when the budget race resolves (settled or timed out) as well as by `reopen()`, so a second caller never reuses a dead promise, and `/api/restart`'s timer and the orchestrator's SIGTERM share one wait; both call `exit`, the second is a no-op because the first already exited. Call sites: shutdown `setTimeout(() => void settleThenExit(0), 100)`; restart both branches likewise with their existing delays/codes; `onExitSignal` after `recordExitIntent`/`flush` becomes `void settleThenExit(0)`; idle-timer unchanged because `server.stop()` now settles before returning (D6). SIGTERM ordering: `cli.ts` stays the only owner of SIGTERM/SIGINT; a static test asserts `server.ts` keeps `installHandlers: false` and that `home-lock-release.ts` is imported only by `home-rendezvous.ts`, so no second exit-forcing handler can pre-empt the barrier.

**D6. `server.stop()` settles before tearing down HTTP.** `closeGate()` right after `serverStopping = true`; `await exitBarrier.settle()` immediately before `abortAllFlows()` / `fastify.close()`, so teardown work proceeds in parallel and the added latency is zero when nothing is pending. Does not add to the idle path's own `process.exit(0)`.

**D7. Budget.** `CREDENTIAL_SETTLE_BUDGET_MS = 2000` < 3000 (SIGKILL ladder). On expiry: one log line `[credential-barrier] exiting with <n> unsettled credential operation(s)` (count only; the in-flight set size plus 1 if the runtime wait is unresolved) — never provider ids, tokens or error text.

## Risks / Trade-offs

- The runtime wait is a snapshot per pass; we rely on the gate + in-flight tracking + bounded repeat, not on pi. A future pi that adds a different async write path is invisible. Mitigation: the `getAuth`/`streamSimple` call-site contract test (T6).
- A SIGKILL ladder shorter than the budget wins; nothing can fix that.
- A refused auth call during an aborted exit cannot happen (D4) — the only reopen is test-only `reopen()`.

## Migration / Compatibility / Rollback

No persisted data, no wire or API change. Rollback: revert the commit; exit paths return to today's behaviour. `ServerStoppingError` is new but only observable during an exit already in progress.
