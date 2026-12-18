# Design

## Context

See proposal.md (Why). The state of the code this design builds on:

- **Session resolution.** The core bridge `model:resolve` handler (`packages/extension/src/provider-register.ts:1590`) expands `@role` itself through `lookupRole` (`packages/extension/src/role-manager.ts:73`), then resolves the literal (`resolveModelProbe`, `:1372`). Emitters read the probe synchronously right after `emit()`:
  - subagents: `pi-dashboard-subagents/extensions/agent.ts:1379` (emit), with probe reads at `:1389-1401`
  - pi-flows: `flow-engine/model-roles.ts`
- **The event bus** is a plain synchronous `EventEmitter`. Handlers run in registration order, and only the synchronous part of a handler counts (`pi-coding-agent/dist/core/event-bus.js`). `resolveModelProbe` sets `probe.model` before its only `await` (auth).
- **Server resolution** reads `providers.json` directly through the shared role resolver:
  - `packages/server/src/browser-handlers/spawn-choice.ts:133`
  - `spawn-process/plugin-spawn-choice.ts`
  - `questions/brief-model.ts:41`
  - `model-proxy/completion-test.ts`
  - `pi-agent-settings.ts:401`
  - `pi-default-remirror.ts`
- **Plugins** importing the shared role resolver:
  - grammar `server/grammar-service.ts:17`
  - system-one `server/llm-caller.ts:17`
  - automation `server/model-resolver.ts:11`
  - memory-eval `src/judge.ts:6`
- **Role writes** travel browser → core WS verb → core gateway relay (`packages/server/src/pairing/browser-gateway.ts:2619`) → a live pi session → the roles plugin bridge handler (`packages/roles-plugin/src/bridge/role-handlers.ts:104`) → `providers.json` → the plugin server watcher → the `roles_list` frame (`packages/roles-plugin/src/server/index.ts:113`).
- **The Settings default** stores `@role` verbatim. It is resolved:
  - at session start (`packages/extension/src/default-model-apply.ts`)
  - at spawn
  - in the pi mirror, which writes only when the resolution moved (`pi-default-remirror.ts:55`)
- **The browser** reads `/api/roles` in three hooks: `ModelSelector.tsx:486` (on mount and open), `useRolesSnapshot.ts:30` (on mount and pick) and `useRolePick.ts:34` (on each pick). Nothing re-reads after a preset switch made in the embedded Roles section, which is #1358.
- **The plugin service registry** is shared by host and plugins:
  - plugins publish into it with `ctx.provide` (`packages/server/src/server.ts:5037`)
  - the host already reads from it with `pluginServiceRegistry.get` (`server.ts:3961`)
- **Config writes** go through `saveConfigAndMirror` on one serialized chain (`packages/server/src/routes/system-routes.ts:159`). `config_updated` is broadcast only for the openspec, editor and folder-list settings (`:752-771`); `defaultModel` is not among them.

## Goals / Non-Goals

**Goals:** with the roles plugin enabled, the result of every resolution, every error string, every Settings display and every pi mirror write is unchanged, and the tests recorded before the change prove it. Core compiles and tests green with the plugin absent.

**Non-Goals (design level):** no new alias prefix; no generic "any plugin may own any setting" framework; no change to how the Default model is stored.

## Decisions

### D1. Alias expansion is a synchronous sub-event inside the core handler (durable)

- **Context:** subagents and pi-flows read the probe right after a synchronous `emit()`. Two independent `model:resolve` handlers (core for literals, plugin for `@`) would depend on extension load order, and pi gives no ordering guarantee between the core bridge and a plugin bridge entry.
- **Choice:**
  - Core keeps the only `model:resolve` handler. For a ref starting with `@`, it strips any canonical `:level`, emits `model:expand-alias` with `{ ref: "@name" }`, and reads `literal`, `error` and `available` synchronously.
  - It then runs its existing registry, thinking-level and auth pipeline on the literal, so behaviour after expansion is one code path.
  - **Presence.** The pi bus has no registration step (`emit` / `on` / `clear` only), so providers also answer a synchronous presence probe, `model:alias-providers`, by pushing their prefix. Core uses it only for the P2-P6 fallback decision: fall back only when no provider is present.
  - **Two texts per error.** A provider error carries `error` (the full text today's `model:resolve` puts in `probe.error`, e.g. `Role "@fast" is not assigned in ~/.pi/agent/providers.json#roles.`) and `reason` (today's short `lookupRole` reason, e.g. `role 'fast' not configured yet`, used by the naming stop text). Both are verbatim from the plugin, so core keeps neither string. Diagnostics merge into `probe.available`, preserving fields already present.
  - A ref level overrides the literal's level.
  - No answer sets the generic error.
  - A throwaway spike (`/tmp/alias-spike/spike.mjs`) on pi's real bus showed identical outputs for core-first and plugin-first registration, and correct level precedence.
- **Rejected:**
  - (a) A plugin `model:resolve` listener that answers `@` refs in full. It depends on load order, and it duplicates the registry and auth logic.
  - (b) The plugin rewrites `probe.ref` before core runs. It depends on order, and it mutates input that emitters may reuse.

### D2. Server expansion via the generic service key `model.aliases` (durable)

- **Context:** the server is not a pi process and has no `pi.events`.
- **Choice:**
  - The roles plugin registers through a dedicated host service, `host.registerAliasProvider({ prefix: "@", expand(ref), defaultRefs(purpose) })` (purposes: `naming`, `brief`, `completion-test`), rather than a raw `ctx.provide`. The plugin service registry overwrites on `provide` and doesn't report the provider (`plugin-service-registry.ts:49-64`). The host service keeps the provider in a host-owned slot and records the owning plugin id, so it can enforce one provider per prefix and allow a reload by the same plugin. Only the host publishes the `model.aliases` key into the service registry: the published value is a host facade that reads the slot on every call, so no plugin can overwrite it. `expand` returns `{ literal }` or `{ error, available? }`.
  - Core reads the provider lazily on every call. Other plugins must also look it up per call (`ctx.consume` at use time, never captured at register time), so load order doesn't matter.
  - The returned value is the same shape the bridge provider returns.
  - Other plugins (grammar, system-one, automation) read the same key through `ctx.consume`.
  - **One provider per prefix.** The plugin service registry overwrites on `provide` (`packages/dashboard-plugin-runtime/src/server/plugin-service-registry.ts:49-64`), and the browser registry follows the same rule. So core supports exactly one alias provider for `@`. A second registration for an owned prefix is refused, with one log line naming both plugins. On the bus, providers stay silent for names they don't own, so a single provider is the normal case there too.
  - `memory-eval` is an offline CLI with no server; it keeps its own reader (D11).
- **Rejected:** a core HTTP call to a plugin route (a loopback hop; core would name the route).

### D3. Browser alias registry in `dashboard-plugin-runtime` with change subscription (durable)

- **Choice:**
  - A module-level registry in the plugin runtime, modelled on the `slot-claims-invalidation` store: providers register `{ prefix: "@", list(), resolve(ref), subscribe(cb) }`, one provider per prefix (D2).
  - Core reads the registry through `useSyncExternalStore`, in `ModelSelector`, `DefaultModelPage`, the drift baseline in `settings-controller` and `useHomeStatus`.
  - The roles plugin's provider fires `subscribe` on every `roles_list` frame (its listener is mounted for the plugin's whole lifetime: `RolesFeedListener.tsx`) and on every bindings change.
  - Core deletes `useRolesSnapshot`, `useRolePick`'s fetch and `useRoleRows`. The one-shot "resolve once" pick behaviour stays, implemented as `resolve()`.
  - **Loading handshake.** The roles plugin registers its provider synchronously at client-plugin init, before any frame. Until its first snapshot arrives (an initial `GET /api/roles`, then `roles_list` frames), the registry reports `resolving` for its aliases. Core renders that with today's `resolving` state (the `ModelSelector` trigger already has one). The alias tab is hidden only when no provider registered once client plugins finished loading. Today's first-render behaviour (fetch on mount, then show) is preserved.
- **Rejected:**
  - Core listening to `roles_list` (it names a plugin frame).
  - Focus-based refetch (doesn't fix a switch made on the same page).
  - A plugin-contributed picker slot (the user chose the registry).

### D4. Default model keeps its alias ref; every core reader expands it (option B', durable)

- **Context:** option A (the plugin writes a concrete model into config) failed doubt cycle 2. Several surfaces read `config.defaultModel` directly:
  - the Sessions row (`SessionsPage.tsx:77-79`);
  - the spawn chips (`SpawnChoiceChip.tsx:64`, `DirectoryHomeView.tsx:166,297`);
  - the setup ReadyStep (`ReadyStep.tsx:53`);
  - the Get-started check (`setup-model.ts:71-73`).

  The migration would also overwrite pi's file on restart, and explicit levels and the Used-by row would be lost. The user switched to B'.
- **Choice:**
  - The config keeps `defaultModel: "@planning[:level]"` exactly as today. Core treats an `@` value as an opaque alias and expands it only through the seams:
    - **Bridge:** `default-model-apply` emits `model:expand-alias` **directly** (not the full `model:resolve`) at `session_start` and on the pending retry, which is today's timing. It keeps its own `provider/id` parsing, `registry.find` and pending-retry logic (`packages/extension/src/default-model-apply.ts:41-82`). So a role mapped to a model that isn't registered yet still enters the pending retry, and a literal without `provider/` is still rejected, as today (`role-schema.ts:245`). No cache. A provider error or no provider means no `setModel`, no retry and one log line, as today.
    - **Server:** spawn choice, thinking-only pairing, the pi mirror (`pi-agent-settings.ts` `resolveRoleDefault` → generic `resolveAliasDefault`) and drift expand via `model.aliases` (D2).
    - **Browser:** the Default model page, the drift baseline, `ModelSelector`'s trigger and every other display that shows an alias render through the registry (D3). Surfaces that show the raw value today (the Sessions row, spawn chips, ReadyStep, the setup check) keep showing the raw `@planning`. Nothing about them changes.
  - **Precedence is unchanged:** explicit `defaultThinkingLevel` > ref suffix > role level, where the role level arrives inside the provider's literal.
  - **The re-mirror stays.** `pi-default-remirror.ts` keeps `seed()`, `noteMirrorWrite()` and `remirror()`, and still writes pi's file only when the resolution key moved. It resolves through `model.aliases` instead of `readRoleConfigFromDisk`.
  - **Seed after the provider exists.** Today `seed()` runs at `server.ts:1878`, before plugins load (`loadServerEntries`, `:5222`). With alias resolution, an early seed would record `unresolved:@planning`, and the first `remirror()` after load would rewrite pi's file on an ordinary restart. So `host.registerAliasProvider` triggers `seed()` on the **first** registration of the `@` provider only. A same-plugin re-registration doesn't re-seed, so a resolution that moved meanwhile is still mirrored. A `remirror()` call before any seed only seeds, without writing. The server registers plugins before `fastify.listen`, so no request can arrive before the provider exists. Without a provider, the server keeps today's "unresolved → skip" behaviour. The roles plugin still calls `host.remirrorPiDefaults` from its watcher, and also from its write routes (D6). `host.defaultModelRef` stays, so the Roles "Used by: Default model (new sessions)" row is unchanged.
  - **#1358 is fixed by D3:** registry `subscribe` re-renders the Default model page, the drift view and the closed `ModelSelector` trigger whenever the provider reports a change.
  - **No provider (roles plugin disabled):** an `@x` default behaves exactly like today's unresolved role. The mirror skips with `unresolved-role`, the bridge applies nothing, spawn warns with the generic message, and Settings shows the dangling notice.
- **Rejected:**
  - Option A, the concrete projection: visible display changes, a restart-time pi write, lost explicit levels, and Save ordering complexity.
  - Keeping the core role resolver: violates the user's extraction goal.

### D5. No data migration

The config format, the `defaultModel` values and pi's mirror behaviour are unchanged. Nothing is migrated, so an upgrade or downgrade reads the same file. The only config additions are the D7 keys.

### D6. Role writes over plugin REST; core WS verbs deleted (durable)

- The roles plugin server mounts the mutating routes under its own namespace, `/api/plugins/roles/…`. Plugin manifest `routeTiers` accept only `/api/plugins/<id>/` paths (`packages/shared/src/route-tiers.ts:566-606`). There are three:
  - **Batch write:** one tab's Save. A batch is `{ preset?: name, set: {role: modelRef}, remove?: [role] }`, applied as **one** atomic write per tab. A failed batch writes nothing and that tab's staged edits stay dirty. A Save that touches several tabs sends their batches in order and stops at the first failure: earlier tabs are saved and cleared, and later ones stay dirty. That matches today's per-tab staging.
  - **Preset action:** load, save-as `{ name, fromPreset? }`, or delete.
  - **Custom-role removal.**
- **Input validation:**
  - All names travel in the JSON body, never as URL params, so there's no decoding or traversal surface.
  - Role and preset names pass the moved role-name validator; preset names reuse it.
  - Model values must be literal `provider/id[:level]` refs or empty. Alias refs are rejected, so an alias can never point at an alias and cycles are impossible.
  - The body is capped at 64 KB.
- **Write path (C9).** Writes don't use the tolerant `saveRoleConfig`. That function today writes `{roles, rolePresets, activePreset}` over a corrupt file, wiping credentials (`role-config-store.ts:25-35,56-73`), leaves the file 0644 and doesn't fsync. Writes instead go through a new core host service, `host.providersFile.update(mutator)`, built from the provider CRUD writer (`provider-routes.ts:24-75,294-312`):
  - a checked read that refuses a corrupt file (quarantine plus a 409, like `corruptProvidersRefusal`);
  - a mutator that may touch only `roles`, `rolePresets` and `activePreset`;
  - a 0600 tmp file, fsync of the file and the directory, then rename;
  - one in-process serialization chain shared with provider CRUD.
- The service is generic: the caller declares the top-level keys it owns (`update(ownedKeys, mutator)`), and the host refuses a result that changes any other key. The host also never accepts `providers`, so credentials stay out of reach. Only trusted plugins get the service, like `providerAuth` (`server-context.ts:1400-1403`). The roles plugin declares `roles`, `rolePresets` and `activePreset`. Core names no role key. Parse errors are logged with the path and reason, never with `err.message` excerpts of file content. Provider CRUD (`provider-routes.ts`) moves onto the same chain.
- **The bridge path** (`update_roles` and the remaining bridge `roles:*` handlers) uses `shared/role-config-store.ts`, hardened **in place** in P6 (refuse on corrupt, 0600, fsync). It then moves into the plugin in P7 together with its tests, which re-run there. The cross-process race between a bridge write and a server write existed before and stays. **Trade-off:** it's documented, with no cross-process lock in this change.
- **Hardening divergence.** A role write against a corrupt `providers.json` is now refused instead of silently wiping credentials. That is a safety fix added to the divergence list.
- **Re-mirror timing.** Each route runs the bindings pass and `host.remirrorPiDefaults` before responding, then calls the feed and bindings watchers' `baseline()` so its own write doesn't trigger a second run. The watcher still covers hand edits and `update_roles`.
- Tiers come from the roles plugin manifest `pi-dashboard-plugin.routeTiers` (`registerPluginRouteTiers`): mutations `operate`. Browser state-changing calls are already covered by the global CORS-denial hook (`access/cors-denial.ts:39`), and `/api/plugins/roles/*` is classified `plugin:roles:write` (`identity/http-road-classification.ts:161`).
- **Boundary exception (recorded `keep`).** The public, read-only `GET /api/roles` and `GET /api/roles/used-by` keep their paths: they are an external contract (`agent-role-introspection`). They also keep their two core rows in `route-tiers.ts:269-270`; deleting them would fail closed to `operate`, which a fail-closed design can't avoid. The rows are added to the boundary gate's `keep` list with this reason. Together with two existing compatibility literals, they are the only role literals left in core: the persisted `PiMirrorSkip` wire value `unresolved-role` (D7), and the Home status snapshot field `roles` (already a `keep` row in `plugin-boundary-allowlist.json`). The client's `home-status.ts` builds that field from the alias registry instead of `GET /api/roles`. The gate's role-vocabulary `keep` entries are exactly these four; the allowlist's unrelated `keep` rows are untouched.
- **Write serialization.** Role routes and the core provider CRUD routes (`packages/server/src/routes/provider-routes.ts`) both read-modify-write `providers.json` in the server process with no shared lock today. Both move onto one in-process write chain for that file (a small shared helper). The cross-process race with a bridge `update_roles` write exists already and is unchanged.
- The plugin's existing watcher broadcasts `roles_list`, so no extra broadcast code is needed.
- `update_roles` (moving to the plugin bridge) writes the same file the same way.
- Core removes the verb cases from `server/src/pairing/browser-gateway.ts`, `server/src/acp-bridge/server-requests.ts:113-118`, `shared/src/protocol.ts`, `shared/src/browser-protocol.ts` (including the `roles_list` row, which is now registered by the plugin through the plugin WS message registration seam), `shared/src/ws-message-tiers.ts`, `server/src/identity/ws-road-classification.ts`, `server/src/identity/ws-message-scope.ts`, `server/src/browser-handlers/acp-guard.ts` and `server/src/browser-handlers/subscription-handler.ts:895`. It also regenerates `packages/bus-client/src/generated/verbs.ts` (`:64,160`; its completeness test pairs every verb with a server handler), so the bus-client's public `request_roles` verb is gone (CHANGELOG note), and drops the `request_roles` / `role_*` rows from `packages/mcp-server-plugin/src/server/tools.denylist.ts:259-267`.
- **MCP exposure (C9).** The roles plugin manifest contributes its mutating routes to the MCP denylist through the existing manifest mechanism (`listPluginMcpDenylist`, used by `tools.denylist.ts:7`), so the MCP plugin names no role route. Role writes stay a human action, as the WS verbs are today. `GET /api/roles` stays exposed as today.
- The roles plugin also removes its own now-dead pieces: the bridge inbound handlers for the old verbs (`roles-plugin/src/bridge/index.ts:95-116`) and the `request_roles` send (`useRolesFeed.ts:73`). E2E specs that assume a live session for role writes (`tests/e2e/roles-custom.spec.ts`, `model-roles-promotion.spec.ts`) are updated in P8.
- An unknown verb from a stale cached tab takes the gateway's existing unknown-type path. Tests prove that path does not throw.

### D7. Provider-supplied default refs replace role names in core code

- Auto-naming (bridge) and the question brief (server) ask the alias provider for the refs to try, by purpose: `defaultRefs("naming")` → `["@naming","@fast"]` and `defaultRefs("brief")` → `["@fast"]`. On the bridge that's the synchronous bus probe `model:alias-defaults`; on the server it's the host service. No role names in core code, and nothing is persisted.
- Optional user override keys in `packages/shared/src/config.ts`: `namingModelRefs?: string[]` and `briefModelRef?: string`, absent by default. When present they win; when absent the provider's defaults apply. No seeding, so the race between a server's first start and a pi session reading config cannot occur.
- With no provider and no override, the ref list is empty, so naming stops with "no naming model is configured" and briefs use the existing no-model path. That only happens with the roles plugin disabled, which is the accepted reversal.
- The stop and error text keeps naming both slots, because it is built from the list (`neither the @naming role nor the @fast role is configured`, `auto-session-namer.ts:742`).
- **User-facing copy may keep the word "role".** The core boundary forbids role *mechanics* (storage reads, resolution, role names in code, role WS verbs, role route tiers apart from the recorded exception), not the English word in strings that must stay identical. The wire value `unresolved-role` (a `PiMirrorSkip`) is kept for compatibility and documented as "unresolved alias".

### D8. Split `role-schema.ts`, and account for every importer

Generic parts (`THINKING_LEVELS`, `ThinkingLevel`, `parseModelRef`, `splitRef`, `joinRef`) move to `shared/src/model-ref.ts`. Importers repoint there:

- `PiSettingsPage.tsx:24`
- `dashboard-plugin-runtime/src/server/server-context.ts:17`
- `shared/src/browser-protocol.ts:15`
- `agent-teams-plugin/src/server/agents.ts:10`
- `automation-plugin/src/client/AutomationEditor.tsx:34`
- `automation-plugin/src/server/role-usage.ts:9`
- `blackhole-plugin/src/shared/blackhole-config.ts:20`
- `grammar-plugin/src/grammar-config.ts:9`
- `system-one-plugin/src/server/llm-caller.ts:17` (`splitRef`)
- `plugin-spawn-choice.ts:13`

`shared/src/index.ts:17-18` stops exporting `isValidRoleName` / `RoleNameValidation`.


The generic parts move to `shared/src/model-ref.ts`. The role parts, `role-config-*`, `role-name-validation` and `roles-prefill` move to `packages/roles-plugin/src/shared/`, using `git mv` to keep history.

### D9. Remove `role:resolve-model`

The removal is announced in the CHANGELOG.

### D10. Home-frame role preset prefill becomes plugin-owned

- Today the core client `HomeFrame.tsx:33,242` imports `publishRolesPrefill` from `shared/roles-prefill`, and `shared/home-bridge.ts:170-180` parses an `applyRolePreset` verb with its own role-name and role-ref regexes.
- After the change:
  - `dashboard-plugin-runtime` gains a small home-verb handler registry. Each handler declares its payload validator and its **allowed trust tier**; `HomeFrame` enforces the tier before dispatch, keeping today's per-verb tier and schema checks (`home-bridge.ts:35,53-57`). The roles plugin client registers the `applyRolePreset` handler as **first-party only**, owning the name and ref validation and the prefill (`roles-prefill.ts` moves into the plugin). An `other`-tier frame can't reach it.
  - The Home status snapshot's role refs come from the alias registry, not from core role code.
  - `home-bridge.ts` keeps only the generic verb envelope and size checks, and `HomeFrame` dispatches unknown verbs to the registry.
  - With the roles plugin disabled, the verb is ignored with one log line.
- The welcome tutorial content (`packages/welcome/content/roles.ts`, `role-presets.ts`) is content shipped beside the server, not one of the core packages in C2. It keeps naming roles: it's tutorial copy and preset data that the plugin's handler applies.

### D11. Standalone tools keep their own reader

`memory-eval` (`src/judge.ts:6`) and `openspec-pipeline` (`src/model-ref.ts`) run without a dashboard runtime, so they read `providers.json#roles` with their own small reader. This is the existing openspec-pipeline precedent; the boundary gate rejects a production import of a plugin package from a non-plugin package (`scripts/check-plugin-boundary.mjs:242-246,615-621`). The `dashboard-roles-ownership` single-normalizer rule names them as explicit exceptions. `memory-eval` gets a local copy of the resolver it uses today, pinned by its existing tests.


## Phases (tasks follow this order; each phase ends green on the parity corpus)

```mermaid
flowchart LR
  P1[P1 characterize on develop] --> P2[P2 expand: seams + generic helpers]
  P2 --> P3[P3 roles plugin provides @ in all layers]
  P3 --> P4[P4 migrate consumers: bridge, server, plugins, client]
  P4 --> P5[P5 Default model via seams]
  P5 --> P6[P6 role writes over plugin REST]
  P6 --> P7[P7 contract: delete core role code, verbs, shared role files]
  P7 --> P8[P8 gates: boundary, core-without-roles, E2E, docs]
```

- **P1 Characterize.** No production change. Write the parity corpus and golden tests on `develop` through **existing** seams only (listed under Seams under test as "existing").
- **P2 Expand.** Core gains the alias seams (`model:expand-alias` and `model:alias-defaults` emits, `host.registerAliasProvider` / `model.aliases`, the browser registry, the home-verb handler registry, the optional override config keys and `shared/model-ref.ts`). The old role paths stay active: core uses the alias seam when a provider is **registered**, and falls back to the old in-core resolver only when **no provider is registered at all**. A registered provider that stays silent never triggers the fallback, so a provider gap can't be masked. From P3 every provider-path test also runs in a provider-only mode (fallback disabled by a test flag). Behaviour is unchanged.
- **P3 Provide.** The roles plugin answers all three seams through one resolver module, a **copy** of the in-core resolver while the fallback exists. A parity test pins the two copies to identical outputs over the corpus until P7 deletes the core copy. The `@role:<level>` change (divergence 3) lands here, so it is recorded here.
- **P4 Migrate consumers.** Bridge, server, grammar, system-one, automation, memory-eval, agent-teams, blackhole and the core client switch to the seams. The in-core fallback is still present.
- **P5 Default model through the seams.** `default-model-apply`, the mirror (`pi-agent-settings.ts`, `pi-default-remirror.ts`), drift and the Settings displays expand the alias ref through the seams. Registry `subscribe` delivers the #1358 live update.
- **P6 Role writes.** Plugin REST routes, the write chain and the plugin client switching off the WS verbs.
- **P7 Contract.** Delete the in-core fallback resolver, `role-manager.ts`, the role tools in core, the WS verbs (all files listed in D6), `useRolesSnapshot`, `useRoleRows`, and the role half of `shared`. The corpus must stay green with no fallback.
- **P8 Gates.** Boundary checks, the core-without-roles run, E2E, docs and the CHANGELOG.

## Testing strategy: user-invisible migration

1. **Characterize first (P1, on `develop`).**
   - **Three golden layers:**
     - (a) **Resolver goldens**: the role resolver over the corpus, in `packages/roles-plugin` tests.
     - (b) **Core seam goldens**: every core consumer through its existing seam, given a **recorded fixture alias provider**. That's a test double in `packages/dashboard-plugin-runtime/src/test-support/` whose answers are generated from layer (a), so core tests never load the roles plugin (C2) and still exercise today's paths.
     - (c) **Integration goldens**: in `packages/roles-plugin` tests, which load the real plugin against real core seams through test-only `integration-keep` edges (`scripts/check-plugin-boundary.mjs:600-601`).
   - **The parity corpus** of role configs × refs, `packages/roles-plugin/src/__tests__/fixtures/alias-parity.json`, covers:
     - assigned, unassigned, unknown, custom and preset-only roles;
     - `:level` on the ref, on the literal, on both;
     - non-canonical suffixes;
     - bare ids;
     - `provider/id` with no registry entry;
     - `@` alone;
     - malformed `providers.json`.
   - **Recorded surfaces** (all through existing seams): resolved model, level, exact `error` and `available` strings, spawn argv and warnings, tool JSON, parsed `providers.json` plus file mode after each write, pi `settings.json` bytes after each default save, auto-naming stop text with its embedded reason, home-frame `applyRolePreset` prefill result and navigation, the MCP tool list, and rendered text of:
     - the Default model page and Sessions row;
     - the `ModelSelector` trigger;
     - the drift view and dangling notice;
     - Home status;
     - the Roles section tabs, staged edits and write-error strings;
     - the Used-by row.
   - The `model:resolve` goldens run on pi's **real** `createEventBus` (`pi-coding-agent/dist/core/event-bus.js`: synchronous emit, swallowed handler errors). The existing fake awaiting bus (`model-resolve.test.ts:41-49`) is not used for goldens, so a probe filled after an `await` is caught.
2. **Golden immutability, enforced.**
   - Goldens are JSON files keyed by case id and compared only through one guarded helper, `assertGolden(caseId, actual)` (strict deep-equal, no partial matchers).
   - A CI check (task 1.9) fails when a commit changes a golden value whose case id isn't listed in `alias-parity.divergences.json` (case id → proposal reason number), or changes the helper or the corpus.
   - Driver adapters may be swapped (WS verb → REST route, in-core → provider). They can't weaken matching, because matching lives only in the guarded helper.
3. **Divergence list.** The list holds exactly the case ids of the four proposal divergences. Each entry is added **in the task where the behaviour changes**:
   - entry 3 (`@role:<level>`) in P3;
   - entry 1 (#1358 live update) in P5;
   - entry 4 (corrupt-file refusal and mode 0600) in P6 (routes);
   - entry 2 (session-less write) in P6 (client switch).
4. **Alias-default matrix (Default model):**
   - `@role`, `@role:level`, dangling, bare-id, custom-role and unknown defaults;
   - explicit `defaultThinkingLevel` versus empty;
   - bridge `setModel` and level calls at `session_start` and on retry;
   - pi `settings.json` bytes after save, after a restart (never written, including the first remirror after plugins load) and after a role change (written only when the resolution moved);
   - spawn defaults and warnings;
   - drift view and dangling notice;
   - live re-render on provider change;
   - the Used-by row.
5. **Core without roles.** Two complementary checks:
   - the boundary gate statically proves no core import of, or literal from, the roles plugin;
   - a runtime run of core tests with the roles plugin not loaded asserts that literals work and `@x` gives the generic error.
   - Together they cover the spec's "package absent". A static import is caught by the gate, which the runtime run alone can't do.
6. **Boundary.** `check-plugin-boundary.mjs` gains role-vocabulary checks for core (`providers.json#roles`, `lookupRole`, `role_set`, `request_roles`, `DEFAULT_ROLE_NAMES`, role names in code). Its role-vocabulary `keep` entries are exactly the four literals recorded in D6.
7. **E2E (Playwright, docker harness).** The role E2E specs (`roles-custom`, `model-roles-promotion`, `roles-preset-tabs`, `role-aware-model-refs`) run at the end of P5, P6 and P8, not only in P8. Scenarios:
   - Settings shows `@planning → X`;
   - a preset switch in the Roles section updates the Default model row and the Sessions page row without a reload (#1358);
   - a new session uses the new model;
   - a running session keeps its model;
   - a subagent `@fast` spawn resolves;
   - a preset switch works with no pi session connected.
8. **Protocol.** A stale-client test sends each removed verb and asserts no throw, the socket staying open, and no change on disk.

## Seams under test

- `pi.events` `model:resolve` probe (existing): catches resolution, level and error parity as subagents and pi-flows see it. Misses registry-side auth failures (covered by existing tests).
- REST spawn and the plugin `spawnSession` hook (existing): catch the spawn model, thinking argv and warnings.
- `list_roles` / `update_roles` `execute` (existing): catches identical tool JSON and `providers.json` bytes.
- `GET /api/roles` (existing, path kept): catches read parity.
- `PUT /api/config` + pi mirror (existing): catches `settings.json` bytes and the `config_updated` broadcast.
- Settings and Sessions rendered rows (existing, RTL + Playwright): catch display parity and the #1358 live update.
- `pi.events` `model:expand-alias` (new, the provider contract): catches silence for refs under a prefix the provider does not own, today's error for an unknown `@name` and the `available` diagnostics. Misses server behaviour.
- Server `model.aliases` (new, the server provider contract): catches single-provider refusal and absent-provider paths.
- Roles plugin REST routes (new, they replace WS verbs): catch bytes, tiers, validation and synchronous re-projection. Miss the multi-tab feed (E2E).
- `host.registerAliasProvider` (new): catches the single provider per prefix, same-plugin reload, and seed-on-register for the re-mirror.
- Home-verb handler registry (new): catches `applyRolePreset` parity (same prefill result) and "ignored with one log line" without a handler.
- Browser alias registry (new): catches subscription refresh in every consumer. Misses real WS timing (E2E).

- Bridge `default-model-apply` at `session_start` (existing): catches `setModel`/level, the pending retry and bare-id rejection.
- Bridge auto-namer (existing): catches the naming selection and the exact `auto_name_error` stop text.
- `model:alias-providers` presence probe (new): catches the P2-P6 fallback decision.
- `model:alias-defaults` probe (new): catches naming/brief defaults and the override precedence.
- Event-forwarding wiring (existing): catches that probe channels are never forwarded.
- Plugin loader (existing): catches the roles bridge entry registering its listeners before `session_start`.
- Generated bus-client verbs (existing): catches the removed `request_roles` verb.
- Plugin bridge `packages[]` write (existing): catches the escape-hatch behaviour.
- Also named by folded tests, all public entry points: `host.providersFile.update`, the MCP tool list, the browser WS gateway's unknown-type path, the `check-plugin-boundary.mjs` CLI, the golden immutability check and the `memory-eval` CLI.

## Risks / Trade-offs

- [The plugin bridge entry registers its `model:expand-alias` listener after an early `model:resolve`] → Expansion happens at emit time. Only a subagent spawned before plugin bridges load is exposed. Task 3.5 owns a test that plugin bridge entries register before `session_start` handlers run.
- [pi-flows is not in this repo] → Its contract is identical to the subagents probe contract, so the `model:resolve` seam goldens cover it. The E2E subagent scenario covers the real emitter.
- [A pi session runs with no roles-plugin bridge entry loaded, e.g. the plugin is disabled, so it resolves the alias default to nothing] → This is the generic no-provider path, with the same observable result as today's unresolved role. With the plugin enabled, the bridge expands at `session_start` from disk through the plugin's bridge listener, so a new session sees a preset load at once, as today. No server is needed.
- [First pi session after a fresh install: the server hasn't yet written the plugin bridge entries into pi's `packages[]` (`syncPluginBridges`, `server.ts:5849-5870`), so no provider answers] → **Trade-off:** that one session resolves `@` defaults and refs to nothing (the generic error, pi's default). Every later session has the provider. The installer and Electron first run start the server before any session, so the window is a standalone `pi` launched before the dashboard ever ran.
- [A stale browser tab sends removed verbs] → Contained by the unknown-type path (tested). The plugin client ships in the same bundle.
- [Credential exposure through the mutating routes, since `providers.json` holds credentials] → Only the `roles`, `rolePresets` and `activePreset` keys are written, file contents are never echoed, the operate tier applies, writes are serialized, and a security-hardening review is a task.
- [Four core role literals remain: the two public `/api/roles*` tier rows, the `unresolved-role` mirror wire value and the Home status `roles` field] → Recorded `keep` exceptions. Plugin `routeTiers` can't tier paths outside `/api/plugins/<id>/`, and the other two are persisted or wire compatibility values. **Needs user acceptance against C2.**
- [Reversing the 12-16 decision: users who disabled the roles plugin lose `@role`] → Accepted by the user. Docs note it; the error names the ref.

## Migration Plan

Ship as one release with the roles plugin bundled and enabled by default. No data migration (D5). An upgrade or downgrade reads the same config.

Rollback means reverting the release. The internal WS verbs come back with the old client in the same bundle.

## Decisions recorded after doubt review (user, cycle 6)

- **Corrupt `providers.json` refusal** (divergence 4): accepted as an intended safety divergence. A role or preset write against a corrupt file is refused with an error; writes pin 0600 and fsync.
- **Core role literals**: the public `GET /api/roles` and `GET /api/roles/used-by` keep their documented path, so external callers are unaffected. Their two core tier rows stay as recorded `keep` exceptions, together with the `unresolved-role` mirror wire value and the Home status `roles` field, for exactly four role-vocabulary exceptions. Decided by the agent on the user's instruction to stop asking, as the option with the least user impact.
- **`PI_DASHBOARD_DISABLE_PLUGIN_BRIDGE_PACKAGES_WRITE=1`**: accepted and documented. With the escape hatch set, the roles plugin bridge isn't added to `packages[]`. Where no earlier run wrote that entry, session-side `@role` (subagent and flow refs, Default model at `session_start`, auto-naming, `list_roles` / `update_roles`) gets the generic no-provider behaviour. The same applies to a standalone `pi` session started before the dashboard server ever wrote `packages[]`. Docs and the CHANGELOG note it (tasks 8.4, 9.1).

- **Scenario-design gaps**: 28 gaps were resolved by the user's rule (keep today's behaviour; otherwise the safest option). The full table is in `test-plan.md` under "Gap resolutions".

## Open Questions

- The exact sub-paths under `/api/plugins/roles/` (D6) can be settled during implementation; the specs only require operate-tier mutating routes beside the read-only GET.
