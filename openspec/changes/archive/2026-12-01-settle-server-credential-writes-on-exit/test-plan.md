# Test Plan — settle-server-credential-writes-on-exit

Stage: design   Generated: 2026-11-24

Hard gate passed with no clarifications: every slot is concrete in `specs/provider-auth-server/spec.md` and `design.md`. There is no UI, so no frontend-quirk scenarios. Performance is bounded by one number (`CREDENTIAL_SETTLE_BUDGET_MS` 2000 < 3000) and is covered by E4/X2 with fake timers.

Exemplars (harness glue to copy):
- **L1 pure barrier / fake runtime:** `packages/server/src/model-proxy/__tests__/internal-auth-storage-refresh.test.ts` (fake `ServerModelRuntime`, deferred refresh, `vi.useFakeTimers`).
- **L1 call sites:** `packages/server/src/model-proxy/__tests__/registry-singleton-seam.test.ts` (`_setRuntimeModuleLoaderForTests`).
- **L1 routes + server.stop:** `packages/server/src/__tests__/recovery-exit-intent.test.ts` (`createServer` in-process, `fetch` the route, `server.stop()` in `afterEach`).
- **L1 static contracts:** `packages/server/src/__tests__/` source-grep contract tests, e.g. `cli-stop.test.ts` neighbours.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | Credential writes settle before server exit (gate) | state | L1 | automated | gate closed; real `InternalAuthStorage` over a spy runtime; `getStreamSimpleFn()` over the same | `getApiKeyAndHeaders(model)`; `getStreamSimpleFn()(…)` | both reject `ServerStoppingError` with `code: "SERVER_STOPPING"`; the runtime's `getAuth` / `streamSimple` spies have zero calls |
| E2 | settle waits for pending runtime modification | state | L1 | automated | fake runtime whose `settleCredentialWrites()` returns a deferred | `settleThenExit(0)` with injected `exit` | `exit` not called while the deferred is pending; called once with `0` after it resolves |
| E3 | write begins during the wait | state | L1 | automated | a guarded `getAuth` in flight; it registers a runtime modification (a second deferred) only after the first settle pass started | `settle()` | the second deferred is awaited: `exit` is called after both resolve, not after the first |
| E4 | stuck write cannot hold exit past the budget | BVA | L1 | automated | `settleCredentialWrites()` never resolves; fake timers | `settleThenExit(0)`; advance 1999 ms, then 2000 ms | not exited at 1999; exited at 2000; exactly one log line matching `/exiting with 1 unsettled credential operation/`; the line contains no provider id, token or error text |
| E5 | no runtime is created to settle | state | L1 | automated | `_setRuntimeModuleLoaderForTests` with a spy loader; runtime never requested | `settle()` | resolves immediately; the loader spy has zero calls |
| E6 | mid-creation / failed creation | decision table | L1 | automated | runtime promise: (a) pending then resolves with a pending write; (b) rejected; (c) never resolves | `settle()` | (a) waits for the write; (b) skips, one log line, exits; (c) exits at the budget |
| E7 | runtime without `settleCredentialWrites` | EP | L1 | automated | fake runtime lacking the method | `settle()` | skips the runtime leg, still waits for in-flight guarded calls, one log line |
| E8 | refused / failed exit request leaves gate open | decision table | L1 | automated | `createServer` with `ephemeral: true`; and with `process.argv[1]` unset | `POST /api/restart` | 409 / `{ok:false}`; `exitBarrier.isClosed()` false; `getApiKeyAndHeaders` still resolves |
| E9 | `/api/shutdown` | state | L1 | automated | `createServer`; fake runtime with a pending write; `process.exit` mocked | `POST /api/shutdown` | reply `{ok:true}` arrives before the write resolves; gate is closed on return; `process.exit` not called until the write resolves, then called once with `0`; exit intent `shutdown` recorded |
| E10 | restart keeps its exit code (Electron) | state | L1 | automated | `restartsViaElectron` true (env stub); pending write; `process.exit` mocked | `POST /api/restart`, then `onExitSignal("SIGTERM")` before the 200 ms timer | one settle; `process.exit` called once with `ELECTRON_RESTART_EXIT_CODE`, never `0` |
| E11 | restart standalone shares one settle | state | L1 | automated | `spawnRestart` mocked; pending write | `POST /api/restart`, SIGTERM during the wait | `spawnRestart` called once; runtime `settleCredentialWrites` pass count equals the single-settle count (not doubled); one exit |
| E12 | SIGTERM/SIGINT handler order | state | L1 | automated | `createExitSignalHandler` with spies for `recordExitIntent`, `flush`, `settleThenExit`; pending write | SIGTERM, then SIGINT | `recordExitIntent("signal")` and `flush` run before the wait; `exit(0)` only after the write; the second signal is ignored |
| E13 | `server.stop()` (idle path) | state | L1 | automated | `createServer` + `start()`; pending write | `server.stop()` | gate closed at the start of stop; `stop()` resolves only after the write; `fastify.close()` happens after; with no pending write stop adds no measurable delay (< 50 ms) |
| E14 | create/stop cycle leaves no closed gate | state | L1 | automated | `createServer`, `stop()`, `createServer` again in one process | auth call on the second server | resolves (gate reopened by `createServer`) |
| E15 | exit code latch is write-once | EP | L1 | automated | `commitExit(75)` then `commitExit(0)` | `settleThenExit(0)` | exits with `75` |

### Error-handling / fault

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | settle never throws | fault | L1 | automated | `settleCredentialWrites()` rejects with `new Error("token=abc123")` | `settleThenExit(0)` | `exit(0)` is still called; the logged line does not contain `abc123` |
| X2 | memo cleared after timeout | fault | L1 | automated | first `settle()` times out at the budget | second `settle()` with a runtime that now resolves | the second call runs a fresh wait and resolves; it does not return the dead promise |
| X3 | in-flight guarded call rejects | fault | L1 | automated | guarded `getAuth` rejects while settling | `settle()` | the rejection is swallowed by the barrier, the caller still sees its own rejection, `exit` is called |

### Static contracts (regression guards)

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| T6 | only the two audited sites start runtime auth work | decision table | L1 | automated | source of `packages/server/src` minus `__tests__` | grep `\.getAuth(` and `\.streamSimple(` | exactly `model-proxy/internal-auth-storage.ts` and `model-proxy/registry-singleton.ts`; `runtimeCreateOptions` still returns `allowModelNetwork:false, refreshOnCreate:false` |
| T7 | a second exit-forcing signal owner cannot pre-empt the barrier | decision table | L1 | automated | source of `server.ts`, `lifecycle/home-rendezvous.ts` | grep | `server.ts` passes `installHandlers: false`; `home-lock-release.ts` is imported only by `home-rendezvous.ts`; `cli.ts` is the only `process.on("SIGTERM"` outside `lifecycle/` |
| T8 | every runtime-phase exit goes through the helper | decision table | L1 | automated | source of `routes/system-routes.ts`, `cli.ts` `onExitSignal` | grep | no `process.exit(` remains in the `/api/shutdown` and `/api/restart` handlers or `onExitSignal` outside `settleThenExit` |

### Manual

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| M1 | real rotated token survives a quit | state | manual | manual-only | a real OAuth provider credential within 5 min of expiry (a live provider account cannot be faked in CI) | start a model-proxy call, immediately quit Electron (before-quit) and, separately, `pi-dashboard restart` | `~/.pi/agent/auth.json` holds the refreshed `access`/`refresh` pair (not the spent one); next boot serves the provider without re-login |
