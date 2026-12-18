# DOX — packages/dashboard-plugin-runtime/src/server

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `alias-provider-registry.ts` | Host-owned server alias slot + `model.aliases` facade (D2)… → see `alias-provider-registry.ts.AGENTS.md` |
| `app-mount.ts` | `ctx.serveApp` engine. `mountApp(env,opts)` validates (`appId` `^[a-z0-9-]+$` default plugin id + unique,… → see `app-mount.ts.AGENTS.md` |
| `build-declaration-sdk.ts` | `computeBuildDeclaration(plugins, {isProd, bundleRoots})` — builds the served-artifact declaration from an… → see `build-declaration-sdk.ts.AGENTS.md` |
| `build-metadata.ts` | Build-declaration shape + IO. `BUILD_DECLARATION_FILENAME` (`pi-dashboard-build.json`),… → see `build-metadata.ts.AGENTS.md` |
| `client-content-hash.ts` | `createContentHasher({digestFile?})` → `{hashDir(dir), clear(), digestCalls}`. → see `client-content-hash.ts.AGENTS.md` |
| `client-layout.ts` | `evaluateClientLayout({packageDir, clientBundle, clientStyles, server, bridge})` → `{clientBundlePath,… → see `client-layout.ts.AGENTS.md` |
| `client-registry-set.ts` | `selectClientRegistryPlugins(discovered, {isProd, bundleRoots})` — the ONE client-registry plugin-set… → see `client-registry-set.ts.AGENTS.md` |
| `config-redact.ts` | `redactWriteOnly(config, schema)` — strips every `writeOnly:true` property, recursing `properties` +… → see `config-redact.ts.AGENTS.md` |
| `config-validator.ts` | `validatePluginConfig`, `applySchemaDefaults` — Ajv JSON-Schema 7 validation for plugin config writes. |
| `confined-static.ts` | Realpath-confined static helpers extracted from `app-mount.ts` (no behaviour change): `STATIC_MIME` (app… → see `confined-static.ts.AGENTS.md` |
| `file-validator-pool.ts` | `createFileValidatorPool({size=2,queueMax=8,timeoutMs=5000})` / `getFileValidatorPool()`. → see `file-validator-pool.ts.AGENTS.md` |
| `file-validator-registry.ts` | `FileValidatorRegistry` singleton `getFileValidatorRegistry()` keyed `(pluginId, claimId)`;… → see `file-validator-registry.ts.AGENTS.md` |
| `file-validator-worker.mjs` | Plain-ESM worker entry: imports validator module, runs `validate(bytes, ext)`, hashes bytes before/after, transfers bytes back. See change: add-editor-pane-file-handlers. |
| `first-party.ts` | First-party plugin identity = npm scope `@blackbelt-technology/` (`FIRST_PARTY_PLUGIN_SCOPE`). → see `first-party.ts.AGENTS.md` |
| `fixture-gate.ts` | `FIXTURE_PLUGINS_ENV` (`PI_DASHBOARD_FIXTURE_PLUGINS`), `fixturePluginsEnabled(env?)` (exactly `"1"`),… → see `fixture-gate.ts.AGENTS.md` |
| `index.ts` | Server-side barrel for `@blackbelt-technology/dashboard-plugin-runtime/server`. → see `index.ts.AGENTS.md` |
| `installed-probe.ts` | `createIsPiExtensionInstalled({listGlobal, listLocal, now?, ttlMs?})` — host factory for the… → see `installed-probe.ts.AGENTS.md` |
| `load-error-hint.ts` | `explainPluginLoadError(msg)` — appends a `pnpm install` / reinstall hint to a bare `Cannot find package|module '@blackbelt-technology/…'` plugin-load failure (unlinked first-party workspace package); other messages unchanged. Used by `loader.ts`. See change: codegraph-project-config-wizard. |
| `loader.ts` | `discoverPlugins` + `loadServerEntries` (failure-isolated) + `getPluginStatusStore`. → see `loader.ts.AGENTS.md` |
| `local-scope-detector.ts` | `createLocalScopeDetector({listCwds, listProjectPackageDirs?})` → `{rerun(): boolean}`: project-scope… → see `local-scope-detector.ts.AGENTS.md` |
| `host-api-gate.ts` | Pure `evaluateHostApi({source, range, hasClientBundle})` → `{status, refuse, warn, reason}`. → see `host-api-gate.ts.AGENTS.md` |
| `loopback-callback.ts` | `createLoopbackCallback({path='/callback',timeoutMs=300_000,signal,successHtml})` →… → see `loopback-callback.ts.AGENTS.md` |
| `plugin-enabled.ts` | `resolvePluginEnabled(configValue, defaultEnabled)` — explicit boolean `enabled` in config wins → manifest… → see `plugin-enabled.ts.AGENTS.md` |
| `plugin-assets-route.ts` | `registerPluginAssetsRoute(fastify,{getRegistry})`: `GET /plugin-assets/:id/:sha/*` — 404 unless `(id,sha)`… → see `plugin-assets-route.ts.AGENTS.md` |
| `plugin-policies.ts` | Plugin-facing types for the generic owner seams, no runtime code. → see `plugin-policies.ts.AGENTS.md` |
| `plugin-refresh.ts` | `createPluginRefresher({loadDeps, readDeclaredBundledIds?, clearContentHashCache?, localDetector?,… → see `plugin-refresh.ts.AGENTS.md` |
| `plugin-service-registry.ts` | Host-owned cross-plugin service registry. `createPluginServiceRegistry({warn?})` →… → see `plugin-service-registry.ts.AGENTS.md` |
| `plugin-status-store.ts` | In-memory `PluginStatusStore` for `/api/health.plugins[]`. → see `plugin-status-store.ts.AGENTS.md` |
| `providers-file.ts` | Host `~/.pi/agent/providers.json` store (D6). `providersFilePath()`, `readProvidersFileChecked`… → see `providers-file.ts.AGENTS.md` |
| `requirement-probes.ts` | Declarative requirement probes for `PluginManifest.requires`. → see `requirement-probes.ts.AGENTS.md` |
| `runtime-client-listing.ts` | `buildRuntimeClientListing(admitted)` / `toListingEntry` / `assetUrl(id,sha,rel)`: payload of `GET… → see `runtime-client-listing.ts.AGENTS.md` |
| `runtime-client-registry.ts` | `createRuntimeClientRegistry(deps)` → `{resolveClient(status), getAdmittedRuntimePlugins(),… → see `runtime-client-registry.ts.AGENTS.md` |
| `server-context.ts` | `createServerPluginContext(deps, pluginId)` factory — creates `ServerPluginContext` scoped to plugin with… → see `server-context.ts.AGENTS.md` |
| `version-range.ts` | `versionSatisfies(version, range)` (`undefined` = version not semver). Server-only `semver` wrapper for `requirement-probes.ts`; `semver` declared in runtime `package.json`. Not in shared (stays dep-free). See change: move-subagents-to-plugin. |
| `workspace-declarations.ts` | `readWorkspaceDeclarations(repoRoot)` (workspace plugins' validated `routeTiers`/`mcpDenylist`, no loading), `workspaceRouteTier(repoRoot)` (core table wins, else declared, else `operate`); used by the MCP generator + denylist. See change: externalize-flows-and-subagents. `readWorkspaceDeclarations` also returns `mcpTools` (tagged `pluginId`) (7.11b). See change: externalize-flows-and-subagents. |
| `ws-route-registry.ts` | Plugin-owned WS route scopes (add-browser-relay D1). `WsRouteRegistry` + singleton `getWsRouteRegistry()`… → see `ws-route-registry.ts.AGENTS.md` |
