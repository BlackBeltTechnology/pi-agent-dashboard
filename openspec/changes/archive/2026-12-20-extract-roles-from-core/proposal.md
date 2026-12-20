# Proposal

## Why

Roles are a plugin feature, but core still holds most of the role logic. About 25 core files in `extension`, `server`, `client` and `shared` read `providers.json#roles`, resolve `@role` refs, relay `role_*` WebSocket verbs or fetch `/api/roles`. Seven other plugins import the role resolver from `shared`. Because core keeps its own role code, it misses role changes the plugin makes. GitHub #1358: after a preset switch or role edit, the Settings → Default model row keeps showing the old `@planning → <model>` until the page is remounted, because the core picker and `useRolesSnapshot` fetch `/api/roles` only on mount or open.

The fix is to stop core knowing about roles at all. Core gets one generic **model-ref alias** extension point, and the roles plugin becomes the provider of `@` aliases. The migration must be **invisible to users**: every surface that resolves or shows a role today must give the same result afterwards, proven by tests written against the current code before anything moves.

Intended, user-positive differences (the only ones allowed; each is listed in the test corpus's divergence list):

1. The Default model display updates live after a role or preset change (#1358).
2. Role and preset writes work without a live pi session.
3. A session-side `@role:<level>` ref (subagent or flow `model: "@fast:low"`) now resolves with the ref level. Today the core bridge throws on it (`role-manager.ts:73-80`) and subagents report a misleading "no handler" error. The server spawn path already handles it correctly.
4. A role or preset write against a corrupt `providers.json` is refused with an error. Today it silently rewrites the file without its provider credentials. The role write path also gets the credential file's 0600 mode and fsync.

## What Changes

- **Mockup:** skipped — no visual design needed. Every screen stays as it is; the only visible change (the Default model page updating live, #1358) reuses existing rendering.

- **NEW core alias seam (generic, names no plugin):**
  - Bridge: the core `model:resolve` handler expands `@<name>[:level]` by emitting a synchronous `model:expand-alias` sub-event, then runs its single registry/thinking/auth pipeline on the returned literal. A `:level` on the ref beats the level in the literal.
  - Server: the provider registers through a host service (`host.registerAliasProvider`), which enforces one provider per prefix (a second plugin is refused and logged; the same plugin may re-register). Core and other plugins look it up per call as `model.aliases`, for spawn choice (every road), question brief, completion test, the pi mirror and drift.
  - Client: a runtime alias registry (`list` / `resolve` / `subscribe`). Core's `ModelSelector` renders its alias tab and its role-ref trigger from it, and so do the Default model page, the drift view and every other surface that shows an alias. `subscribe` re-renders every consumer when aliases change, which fixes #1358.
  - When no provider answers, every `@x` fails with one generic error naming the ref; literal models are unaffected.
- **Roles plugin provides `@`:** it answers `model:expand-alias` from its bridge entry, provides `model.aliases` from its server entry, and registers the `@` alias provider in the client registry. It keeps today's role error strings verbatim.
- **Default model keeps its alias ref (option B'):** dashboard config keeps storing `defaultModel: "@planning[:level]"` exactly as today. To core it is an opaque alias string, and core never resolves it itself:
  - the bridge expands it through the session bus at `session_start` and on the pending retry (same timing as today);
  - the server expands it through `model.aliases` for spawn, the pi mirror and drift;
  - the browser shows it through the alias registry.
  
  `pi-default-remirror` stays: the roles plugin still calls `host.remirrorPiDefaults` on change, and the mirror still writes pi's file only when the resolution moved, but it resolves through `model.aliases`. Precedence is unchanged (explicit level > ref suffix > role level). No migration, no new storage.
- **MOVE to the roles plugin:** `role-manager.ts` (`lookupRole`, `resolveNamingModel`), the `list_roles` / `update_roles` tools, and `shared/role-schema.ts`'s role half, `role-config-disk.ts`, `role-config-store.ts`, `role-name-validation.ts`, `roles-prefill.ts`. Generic model-ref helpers (`THINKING_LEVELS`, `ThinkingLevel`, `parseModelRef`, `splitRef`, `joinRef`) stay in core in a new `shared/model-ref.ts`.
- **Role writes over plugin REST:** the roles plugin server writes `providers.json` through new routes under `/api/plugins/roles/`, whose tiers come from its manifest `routeTiers`. Each write runs the bindings pass and the pi re-mirror before responding, and the existing file watcher broadcasts the change. **BREAKING (internal protocol):** core drops the `role_set`, `role_preset_load` / `_save` / `_delete`, `role_remove` and `request_roles` WebSocket verbs, with their gateway relay, ACP relay, tiers, scope and ACP-guard entries. Preset switching no longer needs a live pi session. The public read-only `GET /api/roles` and `GET /api/roles/used-by` keep their paths and observe tier. Their two core tier rows stay as a recorded boundary exception, because plugin manifests can only tier `/api/plugins/<id>/` paths.
- **Consumers move to the seam:** grammar, system-one and automation stop importing role code from `shared` and use the alias service. Auto-naming and the question brief ask the alias provider for their default refs by purpose (`naming` → `@naming`, `@fast`; `brief` → `@fast`), with optional user override keys, so core code names no role and nothing is seeded. The home-frame `applyRolePreset` verb is handled by the roles plugin through a generic home-verb handler registry. Standalone tools (`memory-eval`, `openspec-pipeline`) keep their own `providers.json` reader.
- **REMOVED:** the deprecated `role:resolve-model` bus alias. Installed subagents only emit `model:resolve`.
- **Zero-regression gate:** characterization tests are recorded against `develop` before any code moves and run unchanged after every phase. A core-without-roles CI check builds and tests core with the roles plugin absent, and the boundary gate forbids role imports and literals in core.

## Capabilities

### New Capabilities
- `model-ref-aliases`: Core extension point for alias model refs (`@<name>[:level]`): the bridge `model:expand-alias` sub-event, the server `model.aliases` service, the client alias registry (list, resolve, subscribe), one provider per prefix, provider diagnostics, the no-provider error, and level precedence.

### Modified Capabilities
- `dashboard-model-resolution`: the `model:resolve` handler resolves `@` refs only through alias expansion; no role read in core.
- `dashboard-roles-ownership`: role storage, `lookupRole`, naming resolution and `roles:*` handling move to the roles plugin; the `role:resolve-model` listener is removed; core is no longer the owner.
- `agent-role-model-tools`: `list_roles` / `update_roles` are registered by the roles plugin bridge entry (`list_models` stays in core).
- `roles-plugin-bridge-decoupling`: role writes and reads travel over plugin REST plus the plugin feed instead of core WS verbs; core holds zero role literals or imports.
- `role-model-bindings`: every consumer resolves role refs through the alias seam; the roles plugin implements the single resolver behind it.
- `agent-role-introspection`: the roles plugin adds mutating role and preset routes beside the read-only `GET /api/roles`.
- `bridge-extension`: the role-ref default model still resolves at application time, now through bus alias expansion instead of a core role read.
- `settings-panel`: the Default model role display, hint and unresolved warning come from the alias registry and update live on role change; the mirror resolves through the server alias service.
- `model-selector`: the Role tab and role-ref trigger come from the alias registry and refresh on alias change.
- `bridge-auto-session-namer`: the naming refs come from the alias provider's `naming` defaults or an optional override; selection and stop texts are unchanged.
- `roles-settings-ui`: role, preset and removal writes go to roles-plugin REST routes instead of WS verbs relayed through a live pi session; the UI is otherwise unchanged.
- `bridge-default-model-gate`: the role and ref level of an alias default come from bus alias expansion, with precedence unchanged.
- `pi-agent-settings-editor`: drift repair resolves an alias default through the server alias service; without a provider it reports unresolved, as today.
- `spawn-model-choice`: alias refs expand through the server alias service, with precedence and warnings unchanged.
- `catch-all-event-forwarding`: `model:expand-alias` joins the known never-forwarded probe channels; `role:resolve-model` is gone.
- `home-frame-bridge`: `applyRolePreset` is served by a plugin-registered, tier-checked home-verb handler; the status snapshot's role refs come from the alias registry.
- `dashboard-plugin-loader`: Explore's `@fast` resolves through `model:resolve` alias expansion instead of `role:resolve-model`.
- `automation-run-lifecycle`, `grammar-settings-plugin`, `sessionless-composer-context`: alias refs resolve through the server alias service instead of the shared role resolver.
- `memory-eval`: the judge uses its own local role reader (standalone tool).
- `dashboard-bus-client`: the generated `request_roles` verb is removed.
- `plugin-ui-primitive-registry`: `ui:model-selector`'s role list comes from the browser alias registry.
- `pending-question-stack`: the brief model ref comes from the provider's `brief` default or the optional override.
- `provider-connection-test`: the completion test's preferred model comes from the provider's `completion-test` defaults.
- `plugin-ws-message-registration`: the `roles_list` frame type is registered by the roles plugin; core protocol drops its row.

## Non-goals

- Live sessions following a role or preset change (issue claim 3). Running and resumed sessions keep their model, as in the current spec; a later plugin-only change may add opt-in follow.
- Recording which role a session started with.
- Alias prefixes other than `@`.

## Discipline Skills

`doubt-driven-review` (public bus contract, protocol removal), `security-hardening` (new mutating REST routes writing `providers.json`, which also holds credentials; corrupt-file refusal, 0600, fsync, input validation, home-frame verb tiers), `observability-instrumentation` (alias-provider registration, refusal and no-provider log lines), `systematic-debugging` (if a characterization test diverges mid-migration).

## Impact

- **Code:** `packages/extension` (`provider-register.ts`, `role-manager.ts`, `role-model-tools.ts`, `default-model-apply.ts`, `bridge.ts`), `packages/server` (`spawn-choice.ts`, `plugin-spawn-choice.ts`, `brief-model.ts`, `model-proxy/completion-test.ts`, `pi-agent-settings.ts`, `pi-default-remirror.ts`, `pairing/browser-gateway.ts`, `acp-bridge/server-requests.ts`, `identity/ws-*`, `browser-handlers/acp-guard.ts`, `browser-handlers/subscription-handler.ts`, `routes/provider-routes.ts`, `system-routes.ts`, `server.ts`), `packages/client` (`components/settings/ModelSelector.tsx`, `lib/roles/useRolesSnapshot.ts`, `lib/roles/useRolePick.ts`, `hooks/useHomeStatus.ts`, `lib/home/home-status.ts`, `components/settings/pages/DefaultModelPage.tsx`, `components/settings/settings-controller.ts`, `components/folder/HomeFrame.tsx`, `App.tsx`), `packages/shared` (role files out, `model-ref.ts` in, protocol and tier tables), `packages/dashboard-plugin-runtime` (client alias registry, spawn option docs), `packages/roles-plugin` (bridge, server, client additions), and the consumers `grammar-plugin`, `system-one-plugin`, `automation-plugin`, `agent-teams-plugin`, `blackhole-plugin`, `memory-eval`.
- **Contracts:** `model:resolve` probe shape unchanged; new `model:expand-alias` bus event; new `model.aliases` server service; new `host.registerAliasProvider` host service and `model:alias-defaults` bus probe; generic home-verb handler registry; internal WS verbs removed (the plugin client, server and bridge ship together in one package).
- **Data:** no migration. Optional generic override keys `namingModelRefs` and `briefModelRef` (absent by default).
- **Docs:** `packages/docs-site/src/content/docs/mobile-sharing-settings/settings-models-roles.mdx` (note that `@role` refs need the Roles plugin, and that the Default model follows role changes live).
- **Reverses** the `decouple-roles-plugin-bridge-wiring` decision that core `@role` keeps working with the roles plugin disabled.
