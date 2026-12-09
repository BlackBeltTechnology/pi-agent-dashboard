# Design: load package-registered providers in the dashboard

## Context

See proposal.md (Why). Current state the design builds on (pi 1.8, `node_modules/@earendil-works/pi-coding-agent/dist`):

- The server owns ONE pi `ModelRuntime`, created lazily with `modelsPath: null`, no network, the dashboard credential
  store (`packages/server/src/model-proxy/server-model-runtime.ts:1-17`, `:106-108`); it loads pi with a bare
  `import(PI_CODING_AGENT_PACKAGE)` (`:110`) and memoises the handle (`:133-136`). An import-pi change already
  requires a server restart (spec `pi-runtime-selection` "Import change requires a restart").
- The internal registry lists `builtinIds` (a `runtime.getProviders()` snapshot taken in its constructor) plus
  `providers.json` / `models.json` entries (`packages/server/src/model-proxy/internal-registry.ts:162`, `:361-380`),
  projects built-in blocks and custom providers onto the runtime (`:568-625`), neutralises `!command` values in its
  own projections (`:673`), and filters listing by `auth.json` + custom-endpoint credentials (`:173-184`, `:694-717`).
  pi's `registerProvider` stores the config in `extensionProviders` before recomposing and merges into an existing
  entry; `unregisterProvider` deletes the whole entry (`core/model-runtime.js:676-700`). Composition can throw
  (`core/provider-composer.js:374-376`) and resolves `!command` keys and headers by running them (`:288-292`, `:308`).
- Package resolution already runs in-process on the selected import pi (`getPiCore()`,
  `packages/server/src/pi/pi-resource-activation.ts:124-128`; `DefaultPackageManager.resolve(skip)` with a 5 s cap,
  `:146-164`). `resolve(skip)` records nothing for a skipped package; `listConfiguredPackages()` exposes
  `installedPath` (`core/package-manager.js:803-822`). `SettingsManager.create(cwd, agentDir, { projectTrusted: false })`
  does not read project settings (`core/settings-manager.js:238-258`).
- pi exports `discoverAndLoadExtensions(paths, cwd, agentDir)` and `createExtensionRuntime` (`dist/index.d.ts:9`).
  `discoverAndLoadExtensions` adds `<cwd>/.pi/extensions` and `<agentDir>/extensions`, then calls the uncached
  `loadExtensions` (`core/extensions/loader.js:694-730`, `:606`), which imports each entry with jiti
  `moduleCache: false` (`:492-520`). The returned `runtime` queues `registerProvider` / native / virtual calls in
  `pending*` arrays until something replaces those functions; pi's runner does that at bind time
  (`loader.js:111-180`, comment at `:170`). A registration made after loading goes through the runtime's current
  function (`loader.js:209-213`).
- Bridge catalogues go to one last-writer-wins snapshot (`packages/server/src/package/provider-catalogue-cache.ts:37-46`);
  the bridge re-sends `providers_list` in its reconnect state sync (`packages/extension/src/session-sync.ts:203`, spec
  `bridge-decomposition` "State sync on reconnect"). The fallback catalogue
  (`packages/server/src/auth/runtime-provider-catalogue.ts`) and the OAuth registry snapshot
  (`packages/server/src/auth/provider-auth-registry.ts:236`) read the shared runtime.
- The dashboard writes its own bridge into user-scope `packages[]` (`packages/shared/src/bridge-register.ts:135-197`,
  package `@blackbelt-technology/pi-dashboard-extension`, not recorded as managed) and its plugin bridges, which it
  records (`packages/shared/src/plugin-bridge-register.ts`, `listManagedPackageOwnership`).
- The internal registry projects custom providers and built-in blocks onto the runtime and unregisters ids it no longer
  wants (`internal-registry.ts:607-645`); its `builtinIds` snapshot is taken when the lazily built registry is
  constructed (`registry-singleton.ts:110-130`) and includes any provider already registered. A rejected
  registration does not throw: pi records it and reports it in `runtime.getError()` as `Provider "<id>": …`
  (`core/model-runtime.js:156-172`, `:335-346`). `invalidate()` makes a later API call throw rather than no-op
  (`loader.js:146-157`).
- `PUT /api/provider-auth/api-key` stores a key under any provider id (`routes/provider-auth-routes.ts:411`).
- Package operations reload sessions on success (`packages/server/src/package/package-manager-wrapper.ts:559-566`,
  `:639-644`; move at `:779`); `package_operation_complete` carries `operationId`
  (`packages/shared/src/browser-protocol.ts:1013`).
- Server sites resolving pi by bare name: `server-model-runtime.ts:110`, `auth/provider-auth-adapter.ts:437`,
  `model-proxy/pi-models-validator.ts:21-45`, `pi/pi-version-skew.ts:80-84`, `server.ts:645-655`,
  `auth/provider-auth-registry.ts:169-185`.
- The override route's `scope()` returns 404 before checking `extensionSet()`, and `extensionSet()` reads only the
  bridge catalogue (`packages/server/src/routes/provider-override-routes.ts:67-78`, `:96-97`); the routes are on the
  MCP denylist (`packages/mcp-server-plugin/src/server/tools.denylist.ts:28`).

## Goals / Non-Goals

Goals: global package providers on the server without a session; one pi install for every server-side pi use;
providers sessions report kept per process; honest Settings rows. Non-goals: see proposal.md. Design-level
boundaries: the server never executes a project-scope or dashboard-owned extension; a package never replaces a
provider the dashboard owns; no command runs for a package provider.

## Decisions

### D1 (durable) Load each package with pi's public discoverAndLoadExtensions, in a neutral directory
Choice: for each package group (D2), one `discoverAndLoadExtensions(entryPaths, neutralDir, neutralDir)` call on the
selected import pi. `neutralDir` is `~/.pi-dashboard/package-providers/`, created and kept empty by the loader, so
pi's own discovery adds nothing; it is also the `cwd` the extensions see (`ctx.cwd`, `pi.exec`). Each call takes the
uncached path, so a reloaded package runs its current entry code. Each group gets its own runtime, which gives exact
provenance with no path matching, and a group that hangs loses only its own providers. The per-group time budget
(20 s) moves the run on. No resource loader and no settings manager are involved, so nothing is installed and no
skills, prompts, themes or context files load.
Reload policy (user decision): the first run loads every enabled global extension once; later runs reload only
groups that registered a provider before, and groups that are new, changed (installed version or path) or
re-enabled. Side effects of extensions without providers (timers, watchers) therefore happen once per server process.
Rejected: one long-lived `DefaultResourceLoader` (`additionalExtensionPaths` is constructor-only; a fresh instance
on the same cwd reuses pi's module cache; one hung package blocks all; pending registrations are unreadable until
`reload()` resolves); `createAgentSessionServices` with the server runtime (it flushes straight in, so no name guard,
no per-package provenance and no per-package budget); a child process (user chose in-process, as the server already
uses pi); re-implementing loading (drifts from pi).

### D2 (durable) Package list from pi's resolver, user scope only, dashboard-owned entries removed
`DefaultPackageManager({ cwd: neutralDir, agentDir, settingsManager: SettingsManager.create(neutralDir, agentDir,
{ projectTrusted: false }) }).resolve(async () => "skip")` → enabled `extensions[]`. Groups: one per package source
for npm and git packages; one per entry path for `local` (top-level `extensions[]`) and `auto` (`<agentDir>/extensions`)
entries, so unrelated extensions never share a budget or a label. Because project settings are never read, a
package listed in both scopes stays user scope. Removed before loading: any entry whose `packageRoot` `package.json`
names `@blackbelt-technology/pi-dashboard-extension` (the bridge), and every entry `listManagedPackageOwnership`
returns (plugin bridges). Skipped = configured user packages the resolver returned nothing for (not installed, or
installed at another version). `agentDir` is the constant the package-manager wrapper already uses.

### D3 (durable) Every server pi use goes through the tool registry
The six bare-name sites resolve through `ToolRegistry.resolveModule("pi-coding-agent")` (or its resolved package
dir for the validator's `dist/core/model-config.js` and the version reads). The memoised runtime and the loader keep
the install they started with; a selection change applies after restart, as the existing spec states.

### D4 (durable) One writer: the internal registry reconciles package registrations with its own projections
The loader never writes the runtime's provider map. It hands the internal registry, per group, the registrations it
received (`{ name, config, source }`), and the registry is the only component that calls `registerProvider` /
`unregisterProvider`, so its projection pass can no longer delete or overwrite a package registration.
1. **Order.** The registry is constructed (and its `builtinIds` snapshot taken) before the first load hands it
   anything; the loader awaits it.
2. **Desired state.** On every reconcile (after a load run, after a late registration, and on every
   `providers.json` / `models.json` projection) the registry computes one desired map: built-in blocks and custom
   providers first; then package registrations whose name is not a built-in id, a `models.json` provider, a
   `providers.json` entry or a name another group holds. Excluded package names are recorded `name_taken` with the
   owner. A name stays with the group that first registered it while that group keeps registering it.
3. **Commands.** A package registration whose `apiKey`, a provider header or a model header starts with `!` is
   excluded (`command_value`); models returned by `refreshModels` are checked the same way after a refresh.
4. **Apply.** Package entries are applied with the package's config as given, never re-projected as custom
   providers. A changed package entry is unregistered then registered; after registering, a
   `Provider "<id>":` line in `runtime.getError()` means pi rejected it: the registry unregisters it, re-registers
   the last good config and reports the error. When an owner disappears, the package entry becomes desired again
   and is applied in the same pass.
5. **Late registrations.** After a group's call resolves, the loader drains its `pending*` arrays, then replaces the
   runtime's `registerProvider`, `unregisterProvider`, `registerNativeProvider` and `registerVirtualModel` with
   functions that record into that group and trigger a reconcile (pi's bind-time pattern). The previous runtime of a
   reloaded group gets no-op functions (not `invalidate()`, which would throw in the package's code).
6. **Removal.** A group's names are dropped when the group is no longer resolved, or it reloaded without error and did
   not register them. A failed or timed-out group keeps its last good registrations.
7. **Not applied.** Native providers and virtual models are recorded as skipped and reported.
8. **Listing.** The registry lists applied package providers' models, keeps them out of `builtinIds`, the fallback
   catalogue and the OAuth registry, and drops `cachedAllModels` / `cachedModels` after each reconcile.
Runs are serialised: one in flight, at most one queued (coalescing triggers).

### D5 Listing counts a resolved registered key
For applied package providers only, `getAvailable` / `getAllAnnotated` treat the provider as `api_key`-credentialed
when its registered `apiKey` resolves (`$NAME`, `${NAME}`, literal) with every referenced variable set, or when
`auth.json` holds a credential for it (`auth.json` first). A keyless provider gets a key through Details > Add key,
which uses the existing `PUT /api/provider-auth/api-key`. A package's OAuth sign-in is never run by the dashboard;
Details points to `/login <name>` in a session. Command values never reach the runtime (D4.3).

### D6 Catalogue per bridge connection; package providers classified on the server
`provider-catalogue-cache.ts` stores `connection → ProviderInfo[]`. A push replaces that connection's entry, a
disconnect drops it (the reconnect state sync restores it), and reads merge with the most recent push winning per id.
"Last bridge disconnects → nothing held" still holds, so the catalogue availability signal is unchanged. A catalogue
id that is not built in, not `models.json`, not `custom` and not loader-owned is origin `session` with the cwd of
the session the push names; loader-owned ids collapse into the loader entry. Package providers of either origin
produce no API-key row. `/api/models` gets no folder parameter: a session's own picker already uses its `models_list`.

### D7 Bridge change detection
After `session_start` the bridge fingerprints `buildProviderCatalogue()` + `getAvailable()` ids and re-checks on
`agent_end` and on a 30 s idle tick, sending both lists only on change. Rejected: wrapping `pi.registerProvider`
(patches pi internals inside sessions).

### D8 Routes and event
- `GET /api/package-providers` (operate tier like `/api/provider-auth/status`, MCP-denylisted as credential-adjacent): `{ state, finishedAt?, failures[], skipped[], timedOut[],
  providers[] }`, each provider `{ id, displayName, origin, source?, cwd?, models[], keySource, baseUrl, api,
  warning?, owner?, lastGoodAt?, refreshError?, storedCredential }`; never a literal key or header.
- `POST /api/package-providers/refresh` (operate tier, MCP-denylisted like `/api/providers/:name/refresh`): answers
  202 at once and queues a run that ends with `runtime.refresh({ allowNetwork: true })` for package providers that
  implement `refreshModels`; the outcome arrives in `package_providers_changed` and `GET /api/package-providers`.
- Broadcast `package_providers_changed { state, added[], removed[], operationIds[] }` after a run that changed the
  set or state, and when session-reported providers change. `package_operation_complete` is unchanged and not delayed.
- Run triggers: startup, package operation success (all actions, including partial-success moves), user-scope
  activation toggles (`resource-activation-routes`), Refresh. External edits to `settings.json` apply on the next trigger.

## Risks / Trade-offs

- [Third-party package code runs in the server process, next to secrets a session does not hold: the credential
  data key (`packages/server/src/auth/credential-key.ts:1-5`), the HTTP and WS servers] → accepted by decision
  (in-process). Limited to user-scope packages the user installed, which pi runs at every startup; project-scope
  and dashboard-owned extensions never load; dashboard-owned names are protected; no command runs. Stated in
  `docs/architecture.md` so the trust boundary is explicit.
- [Synchronous work in a factory (an infinite loop, `npm root -g` in pi's resolver) blocks the server's event loop;
  the time budget cannot interrupt it] → accepted; same exposure as pi's own startup.
- [A hung factory's promise keeps running after its budget] → it is abandoned; its runtime is never bound.
- [Providers a global package registers only from session events, and built-ins of a newer spawn pi than the
  server's import pi, are reported by sessions as origin `session`] → stated in the spec; listed by folder.
- [A factory starts timers, watchers or sockets and the server never emits `session_shutdown`] → limited by the
  reload policy (D1): extensions without providers run once per server process; provider packages re-run only on
  change or Refresh, and their old instance's side effects are not stopped; documented for package authors.
- [Every enabled global extension runs once in the server, not only provider packages] → accepted with the reload
  policy (user decision); a failing or slow extension is reported and bounded by its budget.
- [Dependencies Node already cached are not re-imported, only entries] → same freshness as pi's `/reload`.
- [Native modules built for another Node fail under the server's Node] (archived `unify-pi-runtime-identity`) →
  reported per package; the other providers still load.
- [pi changes `discoverAndLoadExtensions`, the runtime's function slots or `pending*`] → read through a narrow typed
  slice; a missing member is a reported load failure, never a throw; pinned-pi CI covers it.

## Migration Plan

No data migration. Old bridges keep working (payload unchanged). Rollback = revert; no persisted format changes.

## Seams under test

- `PackageProviderLoader.run()` with an injected pi module (new: the load is new logic and injection makes factories
  deterministic): catches package filtering, no-install, dashboard-owned exclusion, guard, command values, apply and
  rollback, removal, last good, late registrations through the bound runtime, budget, coalescing; misses real npm.
- `GET /api/models` / `/v1/models` (existing): catches listing and the credential rule; misses which pi loaded it.
- `GET /api/package-providers` + `POST /api/package-providers/refresh` (new routes): catches the client-visible
  shape, masking, refresh outcomes, the `package_providers_changed` broadcast.
- Internal registry reconcile with a loader double (existing module): catches owners appearing and disappearing,
  the pre-load `builtinIds` snapshot, rejected registrations, no re-projection of package entries.
- `GET /api/provider-overrides/:provider` (existing): catches the 404 → read-only fix for both origins.
- `GET /api/provider-auth/status` (existing): catches per-connection merge and package rows staying out.
- Bridge change-detection pump via the extension test harness (existing): catches push-on-change and no-op.
- Providers page in Playwright with `page.route` + `page.routeWebSocket` stubs (existing pattern in
  `tests/e2e/redesign-providers-list.spec.ts`): catches section split, load state, Details and Add key, Refresh,
  warnings, operation result, convergence on `package_providers_changed`.
- Package-manager-wrapper operation events and the resource-activation route (existing tests): catches load triggers
  and that `package_operation_complete` is not delayed.
- `pi-models-validator` and the version reads (health, skew, sign-in registry) with a `pi-coding-agent` registry
  override (existing tests): catches D3 beyond the runtime.
- Route-tier table + MCP manifest-completeness test (existing): catches the new routes' tier and denylist entries.
- Playwright e2e on the docker harness with a fixture global package (new fixture): catches the end-to-end path.
- `getServerModelRuntime()` default loader with a `pi-coding-agent` registry override (existing module, new test):
  catches D3 for the runtime.
