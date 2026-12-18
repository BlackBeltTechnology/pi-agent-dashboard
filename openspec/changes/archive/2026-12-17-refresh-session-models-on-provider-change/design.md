# Design

## Context

See proposal.md (Why). Facts the design rests on:

- The server runtime is created with `modelsPath: null`, `refreshOnCreate: false`, `allowModelNetwork: false` (`packages/server/src/model-proxy/server-model-runtime.ts:119`). pi then backs it with `InMemoryCodingAgentModelsStore`. `ModelRuntime.create` accepts an explicit `modelsStore` even with `modelsPath: null` (pi `core/model-runtime.js:83-86`, `.d.ts:9`).
- pi sessions use `FileModelsStore` on `~/.pi/agent/models-store.json`. Each read checks the file revision and reloads on change (pi `core/models-store.js:53-91`). Writes are per-provider read-modify-write under a `proper-lockfile` lock on that path with a 30 s stale timeout (`models-store.js:92-112`, `auth-storage.js:93`). `FileModelsStore` is not exported from the package root, and the package `exports` map is `.` and `./rpc-entry` only.
- A refresh's network phase writes to the store only when the provider publishes `{persist}` (pi-ai `models.js:143-166`). Built-in remote catalogues do this. pi's wrapper for `pi.registerProvider` publishes `{update}` only (`provider-composer.js:404-425`), but a package's `refreshModels` can call `ctx.publish({persist})` itself. pi-keyconnect does (`src/models.ts` `fetchModels`).
- Every `refresh()` cancels an in-flight refresh of the same providers. An unscoped refresh, including the `void refresh({allowNetwork:false})` pi runs after every `registerProvider`/`unregisterProvider` (`model-runtime.js:653,692`), cancels all of them. A cancelled refresh reports neither `aborted` nor an error (pi-ai `models.js:190-234`). Any `refresh({providers:[id]})`, including the server's local `refreshAvailability` (`package-providers-routes.ts:469-475`), cancels an in-flight refresh of `id`.
- Sessions answer `credentials_updated` with a full refresh without the network when `providers.json` is unchanged (scoped to touched providers otherwise) (`packages/extension/src/model-refresh.ts` `refreshAfterCredentialsReload`). The offline phase reads the store again, so a list the server stored appears in the session's next `models_list` push. Confirmed manually: after storing `keyconnect` in `models-store.json`, `pi --list-models keyconnect` listed 16 models without a network request.
- Browser `request_models` passes through the server (`browser-handlers/directory-handler.ts:607`, `subscription-handler.ts:889`).

## Goals / Non-Goals

**Goals:**
- One process (the server) fetches **package-provider** model lists from the network and shares them through pi's own store. Sessions keep their existing refresh paths.
- When a package provider's setup completes (sign-in or key saved, so the connection is known to work), the server pulls that provider's models right away and syncs every session's selector. Refresh and model-list requests do the same for all package providers.

**Non-Goals:**
- Built-in providers (anthropic, google, openrouter, …). Their catalogues, and the server's `/api/models` and proxy view of them, are unchanged. pi sessions keep refreshing them as today.
- `providers.json` custom providers. They keep their existing `refreshProviders` path.
- Any bridge-extension or protocol change.
- Credentials written outside the dashboard (pi `/login` inside a session, a hand edit of `auth.json`). These are picked up by the next throttled model-list request.
- KeyConnect device-code sign-in (separate change in the keyconnect repo).

## Decisions

- **D1 Package-scoped shared store.** `runtimeCreateOptions(credentials, storePath)` passes `modelsStore: new PackageSharedModelsStore({ isShared: (id) => packageProviderIds.loaderOwned().has(id), path })`. This is a new adapter in `packages/server/src/model-proxy/shared-models-store.ts`.
  - **Shared ids** (applied global package providers, native ones included): `read`/`write`/`delete` go to `models-store.json`.
  - **Every other id**: an in-memory map, exactly as today. Built-in serving cannot change (cycle-3 findings: `/api/models` drift, OpenRouter personalisation, ambient keys).
  - `storePath = join(getAgentDir(), "models-store.json")`, using pi's own `getAgentDir` from the loaded module (`server-model-runtime.ts` already resolves it), so the file is the one sessions use.
  - **File access mirrors pi:**
    - every read and write holds a `proper-lockfile` lock on the path with pi's options (default `realpath: true`, `stale: 30_000`, retry with backoff up to 30 s);
    - a read re-reads under the lock;
    - a write does read-modify-write of one provider key and writes in place (pi's format, 2-space JSON);
    - it does **not** reuse `locked-json-file.ts` `LOCK_OPTIONS` (`realpath:false`).
  - A missing file reads as `{}`. An unparsable file makes `read` return `undefined` and `write` refuse; both are logged once. The refresh then just doesn't persist.
  - `modelsPath: null`, `refreshOnCreate: false` and `allowModelNetwork: false` are unchanged. The `model-proxy-credential-routing` clause "the runtime's own default file store SHALL NOT be used" refers to credentials (`auth.json`) and is unaffected. Task 1 adds a one-line clarification to that spec if review disagrees.
- **D2 Package refresh coordinator** (`packages/server/src/model-proxy/package-model-refresh.ts`): `refreshPackageProviders(ids, trigger)`.
  - Runs one `refresh({allowNetwork:true, providers:[id], force:true, signal: AbortSignal.timeout(30_000)})` **per id, in parallel**. Calls scoped to different ids don't cancel each other, and a slow provider times out alone.
  - **Cancellation detection is independent of call sites:** before each id, it records the stored entry's `checkedAt`. After the call settles with no error and no timeout, an unchanged `checkedAt` means a newer refresh cancelled it (pi reports that as success). It retries that id up to 2 times. Providers that never persist can't be checked, and they never reach sessions anyway.
  - `changed` = the stored **model list** (ids + `baseUrl` + cost/limits, `checkedAt` excluded) differs before vs after, for any id.
  - It returns `{changed, errors, retried}` and never rejects.
  - The loader's refresh run (`package-provider-loader.ts` `refreshRuntime`, `refreshPackageModels` `:144`) calls the coordinator with **all applied package ids including natives**, replacing `refreshableIds()` (non-native only, `:579-583`).
- **D3 Notify ordering.**
  - Existing immediate notifications stay exactly as they are; `provider-auth-server` requires them before the route answers.
  - **Additionally**, after the coordinator settles, the server sends one more `credentials_updated` to bridges: always for setup/credential triggers (a removal must be reflected), and only when `changed` for Refresh and throttled runs.
  - **Setup triggers:** package sign-in success and package credential `PUT`/`DELETE` (`package-providers-routes.ts`); `PUT /api/provider-auth/api-key` and `DELETE /api/provider-auth/:provider` when the id is a package provider (a new `getPackageProviderIds().has(id)` check in each). Each refreshes `[id]`.
  - **Refresh:** `POST /api/package-providers/refresh` has no bridge notify today (`:720-726`). The loader gets a `notifyBridges` dep, called after a run with `refresh:true` when the coordinator reports `changed`. The route stays 202.
- **D4 Throttled refresh on model-list requests.**
  - After forwarding `request_models` unchanged (`directory-handler.ts:607`, `subscription-handler.ts:889`), the server calls `maybeSharedPackageRefresh()`.
  - Unless a run is in flight or one started less than 5 min ago (server-wide, recorded at start), it refreshes all applied package ids. When `changed`, it calls `notifyBridges()`.
  - It is never awaited. The first browser request after a server start may trigger it; that is intended (no refresh runs at startup by itself).
- **D5 Logging.** One `server.log` line per coordinator run: `[package-model-refresh] trigger=<signin|credential|refresh|request_models> ids=[…] ms=… changed=… retried=[…] errors=[id: message]`. Never credentials.

## Risks / Trade-offs

- [The server and pi processes write one store file] → same lock path, options and per-key read-modify-write as pi. Torn reads are avoided by reading under the lock.
- [The server's pi version differs from a session's] → entries are pi-ai `ModelsStoreEntry`s; at worst one stale list.
- [A package provider resolved from env vars without a sign-in (e.g. `KEYCONNECT_BASE_URL`)] → the server's env may differ from a session's shell env. KeyConnect's offline phase keeps only entries for the session's own server URL, so a mismatch shows the session's previous list, never wrong models. A sign-in stores the server URL in `auth.json`, so both agree.
- [Credentials written outside the dashboard] → picked up by the next throttled model-list request (≤ 5 min).
- [Network traffic] → package providers only: scoped calls on user actions, plus at most one all-package refresh per 5 min.

## Migration Plan

No data migration. Rollback = revert: package entries already in `models-store.json` stay valid for sessions, and the server returns to in-memory.
