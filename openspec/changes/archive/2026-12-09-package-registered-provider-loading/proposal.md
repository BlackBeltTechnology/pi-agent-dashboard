# Proposal: load package-registered providers in the dashboard

## Why

Any pi package can add model providers with `pi.registerProvider()` (a KeyConnect provider package is the motivating
case, but nothing here is specific to it). pi applies those registrations at its own startup. The dashboard does not:

- The server's pi `ModelRuntime` never runs package factories, so `GET /api/models`, the model proxy, server plugins
  and every picker without a live session (spawn chip, folder home, roles editor) never show package providers.
  Registering them would not be enough either: listing covers only a built-in snapshot plus `providers.json` /
  `models.json` entries (`packages/server/src/model-proxy/internal-registry.ts:162`, `:361-380`) and counts only
  `auth.json` and custom-endpoint credentials (`:173-184`, `:694-717`).
- Settings ▸ Providers learns of them only from a session's `providers_list`, kept as one last-writer-wins snapshot
  (`packages/server/src/package/provider-catalogue-cache.ts:37`) and re-requested only while that cache is empty
  (`packages/server/src/routes/provider-auth-routes.ts:269`). A provider a package registers after `session_start`
  reaches no UI.
- A package provider is listed like a key the user set ("Environment · from KEYCONNECT_API_KEY"); its Edit dialog's
  Advanced part answers 404 "Unknown provider", because the override route refuses a provider that is neither built
  in nor in `models.json` before it checks the extension flag (`packages/server/src/routes/provider-override-routes.ts:71-78`).
- Six server sites resolve `@earendil-works/pi-coding-agent` by bare name (`model-proxy/server-model-runtime.ts:110`,
  `auth/provider-auth-adapter.ts:437`, `model-proxy/pi-models-validator.ts:21-45`, `pi/pi-version-skew.ts:80-84`,
  `server.ts:645-655`, `auth/provider-auth-registry.ts:169-185`), so they ignore the user's selected import pi
  (`pi-runtime-selection`), while package resolution (`getPiCore()`) honours it.

## What Changes

- **Global packages load at dashboard start.** The server resolves user-scope (global) packages with pi's own
  resolver and loads each one's extensions with pi's public `discoverAndLoadExtensions`, in-process on the pi the
  user selected as the import consumer, registering their providers into the server's existing pi `ModelRuntime`.
  The load never installs anything, loads only extensions, never reads a project folder, and skips the dashboard's
  bridge and plugin bridges. Providers a package registers later are applied too.
- **Reload triggers.** The load re-runs after a package install, remove, update, move or reset, after a user-scope
  extension is enabled or disabled, and on Refresh. Runs never overlap and never block startup; each package has a
  time budget, and the Providers page shows the load state.
- **Name guard.** A package cannot take over a built-in, `models.json` or `providers.json` provider name, or a name
  another package holds, on the server, also when such an owner is created later. The registration is reported
  as `name_taken`, so the credentials of providers the dashboard owns never go to a package-chosen host.
- **No commands.** A package provider whose key, a provider header or a model header is a `!command` is not
  registered on the server (`command_value`); sessions still use it.
- **Reload policy.** The first run loads every enabled global extension once; later runs reload only packages that
  registered a provider, and packages that are new, changed or re-enabled.
- **Keys.** Details offers Add key for a package provider without a usable key (the existing key route); a package's
  OAuth sign-in stays `/login` in a session.
- **Failures.** A failing or timed-out package is reported and keeps its last good providers; other packages load.
- **Folder providers come from sessions.** Catalogues are kept per pi process (no more last-writer-wins) and dropped
  when that process's bridge disconnects. A provider a session reports that the dashboard does not otherwise know is
  listed with that session's folder.
- **Change-detection push.** A session's bridge re-sends `providers_list` and `models_list` when its registry changes
  after `session_start`.
- **Listing.** A package provider whose registered key resolves in the server environment is listed, so sessionless
  pickers and the roles editor offer it.
- **Settings ▸ Providers.** A "From packages" section lists package providers with owner, model count and freshness,
  shows the load state and failures, opens a read-only Details (with Sign out / Remove key when `auth.json` holds a
  credential), offers Refresh models with stated outcomes, and shows `name_taken` / `command_value` warnings.
- **Change event.** A `package_providers_changed` broadcast names the providers added and removed and the package
  operations a run covered; the package operation result shows it.
- **Override route.** A package provider answers `writable: false` / `set_by_extension`, not 404.
- **Selected pi everywhere.** Every server use of pi goes through the tool registry.
- Mockup: openspec/changes/package-registered-provider-loading/mockups/2026-12-09-extension-providers (in this change)

## Capabilities

### New Capabilities
- `package-provider-loading`: how the dashboard learns providers that pi packages register: the global load (when,
  which packages, on which pi, no installs, dashboard-owned extensions excluded, name guard, command values,
  failures, budget, late registrations), provenance, folder providers from sessions, the change event.

### Modified Capabilities
- `model-proxy`: `/v1/models` sources include providers registered by the global package load.
- `model-proxy-credential-routing`: a package provider whose registered key resolves counts as an `api_key` credential.
- `model-refresh`: the bridge pushes `models_list` / `providers_list` when its registry changes after `session_start`.
- `provider-overrides`: a package provider is read-only (`set_by_extension`), not 404; the routes' MCP denylist
  status is stated correctly.
- `provider-auth-ui`: "Connected" excludes package providers; the "From packages" section, load state, read-only
  Details, Refresh models, warnings and the operation result.
- `provider-auth-server`: the bridge catalogue is a per-process merge; package providers are not API-key rows and
  stay out of the sign-in registry.
- `provider-auth-bridge`: the server's own global load is a second source of "models set by an extension".
- `package-management`: operations reload global package providers without delaying completion; pi module
  resolution starts from the selected import install.
- `pi-runtime-selection`: the import selection applies to every server-side use of pi and to the version it reports.
- `landing-page-onboarding`: readiness also counts package providers that hold a stored credential.

## Non-goals

- No child-process isolation for package factories: they run in-process on the pi the server already uses (decided).
- No scan of project folders at dashboard start; folder providers arrive only through sessions (decided).
- No folder parameter on `GET /api/models`; a session's own picker already lists its folder's providers.
- No `PI_CODING_AGENT_DIR` support across the server: 17+ sites hard-code `~/.pi/agent`; that is a separate
  change. The load uses the same agent directory as package operations.
- No upstream pi `providers_changed` event or provider-origin API; the change-detection push stands in for it.
- No package name for providers a session reports (pi exposes no owner after loading); they are labelled by folder.
- Packages that add models to a built-in provider, native providers and virtual models: sessions only (decided).
- No dashboard OAuth sign-in for package providers; `/login <name>` in a session (decided).
- No change to `providers.json`, `models.json` or `auth.json` formats, and no new config keys.
- Package providers are not editable in the dashboard; the package owns their endpoint and models.

## Discipline Skills

- `security-hardening`: third-party package code runs inside the server process next to its secrets; the name
  guard and the command rule protect stored credentials.
- `doubt-driven-review`: cross-boundary change to the server's pi runtime loading and the catalogue protocol.
- `observability-instrumentation`: a new background load job at start and on package changes.
- `performance-optimization`: the load must not delay server startup; factories may do network I/O.

## Impact

- Server: `model-proxy/server-model-runtime.ts`, `model-proxy/internal-registry.ts`, `model-proxy/pi-models-validator.ts`,
  `auth/provider-auth-adapter.ts`, `auth/runtime-provider-catalogue.ts`, `auth/provider-auth-registry.ts`,
  `pi/pi-version-skew.ts`, `package/package-manager-wrapper.ts`,
  `package/provider-catalogue-cache.ts`, `routes/provider-auth-routes.ts`, `routes/provider-override-routes.ts`,
  `routes/resource-activation-routes.ts`, `server.ts`, a new package provider loader and routes.
- Extension (bridge): change-detection push in the session sync path.
- Shared: `route-tiers.ts`, REST types for the package provider list, the `package_providers_changed` event in
  `browser-protocol.ts`.
- MCP: manifest bindings for the two new routes in `packages/mcp-server-plugin`.
- Client: `components/settings/ProviderAuthSection.tsx`, `components/settings/pages/ProvidersPage.tsx`, the package
  operation result.
- Runtime risk: package factories run under the server's Node; a package with native modules built for another
  Node fails to load and is reported, not fatal (see archived change `unify-pi-runtime-identity`).
