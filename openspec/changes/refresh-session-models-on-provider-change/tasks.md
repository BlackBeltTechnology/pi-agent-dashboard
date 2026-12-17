# Tasks

## 1. Package-scoped shared models store (D1)

- [x] 1.1 Add `packages/server/src/model-proxy/shared-models-store.ts`, exporting `PackageSharedModelsStore({ isShared, path })` (pi-ai `ModelsStore`: `read`/`write`/`delete`).
  - Shared ids: `proper-lockfile` with default `realpath:true`, `stale:30_000`, backoff up to 30 s; read under the lock; per-key read-modify-write; 2-space JSON written in place.
  - Other ids: an in-memory map.
  - Missing file reads as `{}`. Invalid JSON: read returns `undefined`, write rejects, logged once.
  - Verify: the 1.2–1.5 tests pass.
- [x] 1.2 Test (L1, new `packages/server/src/model-proxy/__tests__/shared-models-store.test.ts`; harness exemplar `packages/server/src/model-proxy/__tests__/models-block-registry.test.ts`), shared id write preserves others (test-plan #E1).
  - Input: temp file holding `anthropic`, `google`.
  - Trigger: `write("keyconnect", e)`.
  - Observable: `keyconnect` = e; others byte-identical; 2-space JSON.
- [x] 1.3 Test (L1, same file), non-shared id stays in memory (test-plan #E2).
  - Input: file holding `anthropic`.
  - Trigger: `read("anthropic")` then `write("anthropic", x)`.
  - Observable: read → `undefined`; file unchanged; a later read → `x`.
- [x] 1.4 Test (L1, same file), missing file (test-plan #E3).
  - Input: no file.
  - Trigger: read then write `keyconnect`.
  - Observable: `undefined`, then a file holding only `keyconnect`.
- [x] 1.5 Test (L1, same file), another writer between calls (test-plan #E4).
  - Input: an external rewrite adds `zai`.
  - Trigger: read again, then write `keyconnect`.
  - Observable: the read reflects the file; `zai` is kept.
- [x] 1.6 Test (L1, same file), corrupt store (test-plan #X2).
  - Input: file `{not json`.
  - Trigger: read and write `keyconnect`.
  - Observable: read → `undefined`; write rejects; bytes unchanged; one log line naming `models-store.json`.
- [x] 1.7 Test (L1, same file), lock contention (test-plan #X3).
  - Input: an external `proper-lockfile` lock (`realpath:true`) held for 300 ms.
  - Trigger: `write`.
  - Observable: completes after release; both keys present.
- [x] 1.8 Test (L1, same file), symlinked agent dir (test-plan #X4).
  - Input: a symlink to the real dir.
  - Trigger: adapter write while a lock on the realpath is held.
  - Observable: the write waits (same `<realpath>.lock`).
- [x] 1.9 Test (L1, same file), interop with pi (test-plan #E5).
  - Input: the adapter wrote `keyconnect`.
  - Trigger: pi `ModelRuntime.create({modelsPath:<tmp>/models.json})` with a stub extension provider restoring `ctx.stored.models`, then `refresh({allowNetwork:false})`.
  - Observable: `getAvailable()` includes the stored models.
- [x] 1.10 Wire it in `packages/server/src/model-proxy/server-model-runtime.ts`: `runtimeCreateOptions(credentials, storePath)` adds `modelsStore`. `storePath = join(getAgentDir(), "models-store.json")` from the loaded pi module. `isShared` = `packageProviderIds.loaderOwned()`. Test (L1, extend `packages/server/src/model-proxy/__tests__/exit-barrier-call-sites.test.ts` or the existing `runtimeCreateOptions` test; harness exemplar: that file) (test-plan #E6).
  - Input: `runtimeCreateOptions(creds, "/x/models-store.json")`.
  - Trigger: call.
  - Observable: `modelsPath:null`, `refreshOnCreate:false`, `allowModelNetwork:false` unchanged; `modelsStore` present with that path.
- [x] 1.11 Add rows for `shared-models-store.ts` and `server-model-runtime.ts` to `packages/server/src/model-proxy/AGENTS.md` with `See change: refresh-session-models-on-provider-change`. Verify: rows present.

## 2. Package refresh coordinator (D2, D4, D5)

- [x] 2.1 Add `packages/server/src/model-proxy/package-model-refresh.ts`:
  - `refreshPackageProviders(ids, trigger)`: per-id parallel `refresh({allowNetwork:true, providers:[id], force:true, signal: AbortSignal.timeout(30_000)})`; retry an id ≤ 2 times when its stored `checkedAt` is unchanged with no error or timeout; `changed` from model content excluding `checkedAt`; never rejects; one log line per run.
  - `maybeSharedPackageRefresh()`: 5-min server-wide throttle recorded at start, plus an in-flight guard; calls `notifyBridges` when `changed`.
  - Verify: the 2.2–2.8 tests pass.
- [x] 2.2 Test (L1, new `packages/server/src/model-proxy/__tests__/package-model-refresh.test.ts`; harness exemplar `packages/server/src/model-proxy/__tests__/package-provider-loader.test.ts`), throttle boundary (test-plan #E7).
  - Input: fake clock.
  - Trigger: `maybeSharedPackageRefresh()` at 0, 4:59, 5:00, 5:01.
  - Observable: runtime refresh at 0 and 5:00 only.
- [x] 2.3 Test (L1, same file), in-flight guard (test-plan #E8).
  - Input: refresh pending.
  - Trigger: 3 calls at 1 s.
  - Observable: one runtime refresh.
- [x] 2.4 Test (L1, same file), only the check timestamp moved (test-plan #E9).
  - Input: `[a,b]`/checkedAt 1 → `[a,b]`/checkedAt 2.
  - Trigger: throttled run settles.
  - Observable: `changed=false`, no `notifyBridges`.
- [x] 2.5 Test (L1, same file), model added (test-plan #E10).
  - Input: `[a,b]` → `[a,b,c]`.
  - Trigger: throttled run settles.
  - Observable: `changed=true`, `notifyBridges` once.
- [x] 2.6 Test (L1, same file), cancelled fetch retry (test-plan #E11).
  - Input: stub resolves clean without writing twice, writes on the 3rd call.
  - Trigger: `refreshPackageProviders(["keyconnect"])`.
  - Observable: 3 calls, `retried=["keyconnect"]`, never a 4th.
- [x] 2.7 Test (L1, same file), per-provider timeout (test-plan #X1).
  - Input: `slow` hangs until its signal aborts, `fast` writes; fake timers.
  - Trigger: `refreshPackageProviders(["slow","fast"])`.
  - Observable: `fast` stored immediately; `slow` aborted at 30 000 ms with no retry; `errors` names `slow`.
- [x] 2.8 Test (L1, same file), log line (test-plan #X5).
  - Input: a run with one error and a credential containing `sk-secret`.
  - Trigger: run settles.
  - Observable: exactly one `[package-model-refresh] trigger=… ids=[…] ms=… changed=… retried=[…] errors=[…]` line; no `sk-secret`.
- [x] 2.9 Test (L1, same file), timed forwarding budget (test-plan #P1).
  - Input: a coordinator whose refresh never settles.
  - Trigger: `maybeSharedPackageRefresh()` invoked from a handler.
  - Observable: the call returns in < 50 ms.
- [x] 2.10 Add a row for `package-model-refresh.ts` to `packages/server/src/model-proxy/AGENTS.md`. Verify: row present.

## 3. Loader Refresh run uses the coordinator (D2, D3)

- [x] 3.1 In `packages/server/src/model-proxy/package-provider-loader.ts`:
  - the refresh step calls `refreshPackageProviders` with all applied package ids, natives included (from `getApplyStates()` `applied`), replacing `refreshableIds()`;
  - a new `notifyBridges` dep is called after a `refresh:true` run when `changed`;
  - wire the dep in `packages/server/src/server.ts`.
  - Verify: 3.2 passes and the existing loader tests stay green.
- [x] 3.2 Test (L1, extend `packages/server/src/model-proxy/__tests__/package-provider-loader.test.ts`; harness exemplar: same file), native providers included (test-plan #E12).
  - Input: applied config `a`, applied native `n`, unapplied `x`.
  - Trigger: `requestRun({trigger:"refresh", refresh:true})`.
  - Observable: coordinator ids `[a, n]`; `notifyBridges` called when the stub reports `changed`.
- [x] 3.3 Update the `package-provider-loader.ts` row in `packages/server/src/model-proxy/AGENTS.md`. Verify: row mentions the coordinator and natives.

## 4. Setup sync from the credential routes (D3)

- [x] 4.1 In `packages/server/src/routes/package-providers-routes.ts`:
  - after package sign-in success and credential `PUT`/`DELETE`, call `refreshPackageProviders([id], "signin"|"credential")`, then `notifyBridges()` (always);
  - keep the existing immediate notify;
  - replace the `refreshProvider` default with the coordinator.
  - Verify: 4.2–4.4 pass.
- [x] 4.2 Test (L1, extend `packages/server/src/__tests__/package-providers-routes.test.ts`; harness exemplar: same file), sign-in ordering (test-plan #E13).
  - Input: sign-in succeeds; coordinator deferred.
  - Trigger: sign-in completes.
  - Observable: immediate notify; follow-up notify only after the coordinator resolves; ids `["keyconnect"]`.
- [x] 4.3 Test (L1, same file), package credential routes (test-plan #E14).
  - Input: `PUT` then `DELETE /api/package-providers/acme-llm/credential`.
  - Trigger: each request.
  - Observable: coordinator `["acme-llm"]`; follow-up notify even when `changed=false`.
- [x] 4.4 Test (L1, same file), failed sign-in (test-plan #E16).
  - Input: sign-in rejected or cancelled.
  - Trigger: the flow ends.
  - Observable: no coordinator call, no follow-up notify.
- [x] 4.5 In `packages/server/src/routes/provider-auth-routes.ts`, the api-key `PUT` and the `DELETE /api/provider-auth/:provider` route: when `getPackageProviderIds().has(id)`, run the coordinator for `[id]` and then a follow-up `notifyBridges()`. Built-in ids are unchanged. Verify: 4.6 passes.
- [x] 4.6 Test (L1, extend `packages/server/src/__tests__/provider-auth-routes.test.ts`; harness exemplar: same file), package id vs built-in id (test-plan #E15).
  - Input: `PUT` api-key for `acme-llm` and for `anthropic`; `DELETE` for `acme-llm`.
  - Trigger: each request.
  - Observable: coordinator called only for `acme-llm`; `anthropic` behaves exactly as before.
- [x] 4.7 Update the rows for `package-providers-routes.ts` (sidecar `package-providers-routes.ts.AGENTS.md`) and `provider-auth-routes.ts` in `packages/server/src/routes/`. Verify: rows present.

## 5. Throttled refresh on model-list requests (D4)

- [x] 5.1 In `packages/server/src/browser-handlers/subscription-handler.ts` and `directory-handler.ts`, call `maybeSharedPackageRefresh()` (not awaited) after forwarding `request_models`. Verify: 5.2–5.3 pass.
- [x] 5.2 Test (L1, extend `packages/server/src/__tests__/subscription-handler.test.ts`; harness exemplar: same file), subscribe path (test-plan #E17).
  - Input: a coordinator that never resolves.
  - Trigger: subscribe handler.
  - Observable: `sendToSession(request_models)` called before the handler returns; `maybeSharedPackageRefresh` called once.
- [x] 5.3 Test (L1, extend `packages/server/src/browser-handlers/__tests__/directory-handler.test.ts`; harness exemplar: same file), directory path (test-plan #E19).
  - Input: a browser `request_models`.
  - Trigger: directory handler.
  - Observable: forwarded synchronously; `maybeSharedPackageRefresh` called once.
- [x] 5.4 Regression test (L1, extend `packages/extension/src/__tests__/request-models-refresh-errors.test.ts`; harness exemplar: same file), session stays local (test-plan #E18).
  - Input: a registry spy.
  - Trigger: the bridge handles `request_models`.
  - Observable: registry `refresh` called only with `allowNetwork:false`.
- [x] 5.5 Update the rows for `subscription-handler.ts` and `directory-handler.ts` in `packages/server/src/browser-handlers/AGENTS.md`. Verify: rows present.

## 6. Docs

- [x] 6.1 Update `packages/docs-site/src/content/docs/mobile-sharing-settings/providers-health.mdx`: finishing a package provider's sign-in or key setup, or **Refresh models**, pulls its models and updates open sessions' selectors. Verify: the docs-site build passes.
- [x] 6.2 Update `packages/docs-site/src/content/docs/mobile-sharing-settings/settings-models-roles.mdx`: opening the selector refreshes package-provider model lists in the background, at most every 5 minutes. Verify: the docs-site build passes.

## 7. Integration

- [ ] 7.1 Manual (test-plan: manual-only), live KeyConnect setup sync (test-plan #M1).
  - Setup: remove the `keyconnect` entry from `models-store.json` (backup), restart the server, keep a session open.
  - Action: sign in to KeyConnect in Settings.
  - Expected: the selector lists 16 `keyconnect/*` models without reopening; `pi --list-models keyconnect` in a new shell lists them.
- [x] 7.2 `set -o pipefail; npm test 2>&1 | tee /tmp/pi-test.log` passes (grep the summary per AGENTS.md).
