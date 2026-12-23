# DOX — packages/google-plugin/src

Files in this directory. One row per source file. See change: add-google-connect.

| File | Purpose |
|------|---------|
| `__tests__/fakes.ts` | Test fakes. `memoryCredentials(initial,maxKeys)` (host key limit → `too_many_keys`), `fakeGoogleFetch` (token + revoke; records `calls`/`revokes`), `capturingLogger`, `account()`/`ownClient()` record builders, `makeHarness` (store + clients + `ConnectService` over a fake `ctx.oauth.startFlow`; `runFlow(i,{deliver})` drives login → code → persist; `reply` mutates the fake Google's answer). |
| `__tests__/fs-in-flight.ts` | `trackFs(actual)` wraps `node:fs/promises` for `vi.mock`; `fsInFlight {count, delayMs}`. Lets fake-timer tests hold the clock while real file I/O is pending. See change: fix-recurring-flaky-tests. |
| `__tests__/setup-harness.ts` | Automatic-setup harness: `makeHarness`, `preset`, `autopilot`, `until`; fake-timer `advanceUntil` / `advanceBy` (jumps ≤ 250 ms, clock held while `fsInFlight.count > 0`). See change: fix-recurring-flaky-tests. |
| `i18n.ts` | `catalog` — zh-CN + hu leaf keys (parity enforced); English at call sites. |
