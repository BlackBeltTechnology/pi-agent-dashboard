# Test Plan — refresh-session-models-on-provider-change

Stage: design   Generated: 2026-12-17

No clarifications needed: every Triple below resolves from proposal, design and spec deltas (5 min throttle, 30 s per-provider timeout, ≤ 2 retries, package-only store scope).

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | Package-provider model lists are shared with sessions | EP (shared vs non-shared id) | L1 | automated | store adapter with `isShared = id ∈ {keyconnect}`; temp `models-store.json` = `{"anthropic":{…},"google":{…}}` | `write("keyconnect", entry)` | file holds `keyconnect` = entry; `anthropic`/`google` byte-identical; file is 2-space JSON |
| E2 | Package-provider model lists are shared with sessions ("Built-in … unaffected") | EP | L1 | automated | same file holding an `anthropic` entry | `read("anthropic")` then `write("anthropic", x)` | `read` returns `undefined` (memory only); file unchanged after write; subsequent `read("anthropic")` returns `x` from memory |
| E3 | Package-provider model lists are shared with sessions | BVA (missing file) | L1 | automated | no `models-store.json` | `read("keyconnect")`, then `write("keyconnect", e)` | read → `undefined`; write creates file containing only `keyconnect` |
| E4 | Package-provider model lists are shared with sessions | state-transition (another writer) | L1 | automated | adapter read `keyconnect`; another writer then rewrites the file adding `zai` | `read("keyconnect")` again, then `write("keyconnect", e2)` | second read reflects file content; write keeps `zai` |
| E5 | Package-provider model lists are shared with sessions | interop | L1 | automated | temp agent dir | server adapter writes `keyconnect`; pi `ModelRuntime.create({modelsPath:<tmp>/models.json})` with a stub extension provider whose offline phase returns `ctx.stored.models` | runtime `refresh({allowNetwork:false})` → `getAvailable()` includes the stored `keyconnect` models |
| E6 | Server runtime created with the shared store | decision (create options) | L1 | automated | `runtimeCreateOptions(creds, "/x/models-store.json")` | call | options keep `modelsPath:null`, `refreshOnCreate:false`, `allowModelNetwork:false` and carry a `modelsStore` whose path equals pi `getAgentDir()` + `/models-store.json` |
| E7 | Refresh and model-list requests sync package-provider models (throttle) | BVA on 5 min | L1 | automated | fake clock; coordinator with stub runtime | `maybeSharedPackageRefresh()` at t=0, t=4:59, t=5:00, t=5:01 | refresh calls at t=0 and t=5:00 only (t=5:01 skipped because t=5:00 started a new window) |
| E8 | throttle | state (in flight) | L1 | automated | refresh at t=0 still pending | `maybeSharedPackageRefresh()` ×3 at t=1s | runtime refresh called once |
| E9 | Unchanged lists notify nobody | decision table (models same / checkedAt moved) | L1 | automated | store entry before `{models:[a,b], checkedAt:1}`; refresh writes `{models:[a,b], checkedAt:2}` | throttled run settles | `changed=false`; `notifyBridges` not called |
| E10 | Refresh … sessions notified when changed | decision table (model added) | L1 | automated | before `[a,b]`, after `[a,b,c]` | throttled run settles | `changed=true`; `notifyBridges` called once |
| E11 | Cancelled fetch is retried | state-transition | L1 | automated | stub refresh resolves `{aborted:false, errors:∅}` without writing (checkedAt unchanged) on 1st and 2nd call, writes on 3rd | `refreshPackageProviders(["keyconnect"])` | runtime refresh called 3 times; result `retried=["keyconnect"]`; never a 4th call even if 3rd also does not write |
| E12 | Refresh … native ones included | EP (native vs config registration) | L1 | automated | loader with applied config provider `a`, applied native provider `n`, unapplied (`name_taken`) `x` | refresh run with `refresh:true` | coordinator receives ids `[a, n]` (not `x`) |
| E13 | Setup sync (sign-in) | ordering | L1 | automated | package sign-in for `keyconnect` succeeds; coordinator stub resolves after a deferred | sign-in completes | immediate `notifyBridges` (existing) fires; follow-up `notifyBridges` fires only after coordinator resolves; coordinator called with `["keyconnect"]`, trigger `signin` |
| E14 | Setup sync (credential PUT/DELETE, package routes) | EP | L1 | automated | `PUT` then `DELETE /api/package-providers/acme-llm/credential` | each request | coordinator called with `["acme-llm"]`; follow-up notify after it settles, also when `changed=false` |
| E15 | Key saved through the provider-auth route | EP (package id vs built-in id) | L1 | automated | `PUT /api/provider-auth/api-key` for package id `acme-llm`, then for `anthropic`; `DELETE /api/provider-auth/acme-llm` | each request | coordinator called only for `acme-llm` (PUT and DELETE); `anthropic` behaves exactly as before (no coordinator call) |
| E16 | Failed sign-in notifies nobody | state | L1 | automated | package sign-in rejected / cancelled | flow ends | coordinator not called; no follow-up notify |
| E17 | Selector open refreshes in the background | ordering | L1 | automated | browser `request_models` via subscription handler; coordinator never resolves | handler call | `piGateway.sendToSession(...request_models)` called before the handler returns; `maybeSharedPackageRefresh` called once |
| E19 | Selector open refreshes in the background | ordering | L1 | automated | browser `request_models` via directory handler; coordinator never resolves | handler call | forwarded synchronously; `maybeSharedPackageRefresh` called once |
| E18 | Selector open stays local (MODIFIED, session side) | regression | L1 | automated | extension `request_models` path with a registry spy | bridge handles `request_models` | registry `refresh` called only with `allowNetwork:false` (existing test still green) |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | model-list forwarding never waits | timed unit | L1 | automated | coordinator whose refresh never settles | `request_models` handler returns in < 50 ms | single call |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | Unreachable backend | fault-injection (delay) | L1 | automated | stub provider refresh hangs until its signal aborts; fake timers | `refreshPackageProviders(["slow","fast"])` | `fast` stored immediately; `slow` aborted at 30 000 ms; result `errors` names `slow`; no retry for a timed-out id; follow-up notify still sent for a setup trigger |
| X2 | Unreadable store | fault-injection (corrupt file) | L1 | automated | `models-store.json` = `{not json` | adapter `read` and `write("keyconnect")` | read → `undefined`; write rejects; file bytes unchanged; one log line containing `models-store.json`; coordinator run still resolves (never rejects) |
| X3 | Lock contention | fault-injection (held lock) | L1 | automated | another holder holds `proper-lockfile` lock on the path for 300 ms (same `realpath:true` options) | adapter `write` | write completes after release; both writers' keys present |
| X4 | Lock path compatibility | interop | L1 | automated | symlinked agent dir → real dir | adapter lock vs pi `FileModelsStore` lock | both resolve to the same `<realpath>.lock` (adapter write waits while pi-side lock held) |
| X5 | Logging | observability | L1 | automated | coordinator run with one error | run settles | exactly one `[package-model-refresh] trigger=… ids=[…] ms=… changed=… retried=[…] errors=[…]` line; no key/token substring from the credential |

### Manual

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| M1 | First sign-in populates open sessions' selectors | end-to-end against live KeyConnect | — | manual-only | `keyconnect` entry removed from `models-store.json` (backup); server restarted; one session open | sign in to KeyConnect in Settings | without reopening, the session's selector lists 16 `keyconnect/*` models; `pi --list-models keyconnect` in a new shell lists them |

---

## Coverage summary

- Requirements covered: 4/4 (3 ADDED in package-provider-loading + 1 MODIFIED in custom-provider-model-registry)
- Scenarios by class: edge 19 · perf 1 · frontend 0 · error 5 · manual 1
- Scenarios by level: L1 25 · L2 0 · L3 0
- Scenarios by disposition: automated 25 · manual-only 1

## New infra needed

- none (vitest temp-dir + fake timers; pi `ModelRuntime` already used in `models-block-registry.test.ts`)
