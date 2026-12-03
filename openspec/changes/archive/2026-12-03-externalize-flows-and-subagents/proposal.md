# Proposal

## Why

Flows and subagents are separate products, but their dashboard plugins (`packages/flows-plugin`, `packages/subagents-plugin`) leak into the rest of the monorepo. Core and other plugins know them by name, so neither plugin is a self-contained unit:

- **Core still knows them by name.** `tool-summary.ts` holds the `Agent` summary and icon (kept in core by `decouple-plugins-from-core` R11). `display-prefs.ts` maps `Agent` to a core category and owns a `toolCalls.agent` key and toggle. `custom-event-groups.ts` hardcodes their event types. The health output carries a `deferredSubagentFrames` counter. `route-tiers.ts`, `card-sections.ts`, the bus-client and the prompt component registry list their ids, routes and prompt types.
- **Other plugins know them by name.** Automation branches on `flows.run` for its card summary. Roles names the `Agent` tool. The MCP server denylists their routes.
- **Tests and tooling depend on them.** About nine test and setup files import one of them; lint baselines, kb eval rows and the docker harness read their directories.
- **They cannot be loaded from outside.** Neither manifest has `clientBundle` or `hostApi`. `flows-plugin` reads the host's `ActionListMenuContext`, and both use `useMobile`. A runtime bundle carries its own copy of those React contexts, so the copy never sees the host's provider. This hides any coupling that bypasses the public plugin surface.
- **Dead protocol code remains.** `architect_prompt_response` and the `Architect*` types survive, although the bridge routing was removed.

The goal is decoupling inside this monorepo. Both plugins stay in `packages/` and stay build-time bundled. All flows- and subagents-specific code lives only in those two packages; every other package reaches them through generic seams. The model is automation: it never knows flows. Flows publishes `automation.action.flows` through `ctx.provide` (`automation-action-registry`) and claims automation's `automation-action-editor` slot.

## What Changes

Phases 1–6 remove the first couplings and prove the boundary twice: core builds and runs with both packages absent, and both plugins run as runtime plugins on a tree without them. Phase 7 removes the remaining in-repo couplings and extends the boundary gate so they cannot return.

1. **Plugin-supplied presentation.** A `tool-renderer` claim can supply a collapsed-row summary, an icon and a display-preference category. Core holds none of these for a tool a plugin claims. Without the plugin, the tool gets the generic summary and the `generic` category. **BREAKING (spec):** reverses `decouple-plugins-from-core` R11.
2. **Manifest-declared event groups.** A plugin manifest declares its custom event groups. Core merges them only for loaded plugins, so an untrusted `pi-package` plugin contributes nothing. Core defaults drop the `subagents`, `flows` and `diagnostics` groups; existing user files keep them.
3. **Generic delivery counter.** `deferredSubagentFrames` (top-level and per-socket) becomes an owner-keyed `deferredFramesByOwner`. **BREAKING** for health-output readers.
4. **Host state through the primitive registry.** New UI primitives cover the host mobile flag, the action-list menu state and the extension-UI slot components. Both plugins reach every host component and host-stateful module through the registry.
5. **Core cleanup.** Remove the flows and subagents names listed in design.md › Context from core production code. Delete `architect_prompt_response` everywhere it appears and the `Architect*` / `FlowRecentTool` / `FlowDetailEntry` types from `shared`; flows-plugin defines its own.
6. **Removal tree.** Tests stop importing either plugin; behaviour tests move into the plugin packages. `scripts/make-removal-tree.mjs` builds a copy of the repo without the two packages, dropping only the bundling seams (client dependencies, generated registry, `bundledPlugins`). A CI job builds and tests it.
7. **Runtime-delivery proof.** Both plugins ship a prebuilt `clientBundle` and a `hostApi` range. Two E2E lanes run on the removal tree: one with both plugins installed as trusted runtime plugins from packed tarballs, one with both absent. The default build still bundles both. Runtime-plugin hardening found here lands for every plugin: a lower CSS cascade layer for plugin utilities (D12), and a re-fold of loaded sessions when a late reducer slice registers (D13).
8. **Trust for the runtime path stays default-deny.** A plugin installed as a `pi-package` needs the operator to trust its server entry and pin its client bundle. When a local operator updates a trusted plugin from the dashboard, the pin follows the update. The bundled path is unchanged.
9. **Remaining couplings become seams (phase 7).** Plugins declare in their manifest their route tiers, MCP denylist entries, session-card sections and tool-call display categories. The bus-client takes plugin-action handler ids from the server. Automation action contributions supply their own card summary. Roles publishes its guidance on a bridge seam that the subagents plugin attaches to `Agent`. Core prompt and `ask_user` code drop flows-only entries. The boundary gate fails on each removed shape.

## Capabilities

### New Capabilities
- `plugin-tool-presentation`: plugin-supplied collapsed summary, icon and display-preference category for tool rows, with a generic fallback when the owning plugin is absent.
- `plugin-manifest-registries`: manifest-declared custom event groups, route tiers, MCP denylist entries, session-card sections and tool-call categories, merged for loaded plugins.
- `first-party-plugin-decoupling`: flows and subagents code lives only in its two packages; core builds and runs with both absent (removal tree); both also load as runtime `pi-package` plugins; a boundary gate forbids plugin-specific code elsewhere.

### Modified Capabilities
- `subagents-core-boundary`: core compares no tool name to the subagents plugin's tools and names no subagent health field.
- `chat-display-preferences`: the `toolCalls` category of a plugin tool comes from its claim; core owns only the core categories; stored plugin keys such as `agent` keep working.
- `custom-event-groups`: shipped groups include plugin-declared groups; core defaults drop the flows and subagents groups.
- `ws-frame-delivery-policy`: owner-deferred frames are counted per owning plugin.
- `plugin-runtime-client-loading`: the entry module carries `summary`; runtime CSS sits in a lower cascade layer; late reducer slices re-fold loaded sessions; a dashboard-initiated update re-pins a trusted plugin.
- `plugin-ui-primitive-registry`: new primitives for host layout and menu state and the extension-UI slots; both plugins reach host components and host-stateful modules only through the registry.
- `dashboard-plugin-loader`: manifest gains `eventGroups`, `routeTiers`, `mcpDenylist`, `cardSections`, `toolCallCategories` and the `summary`/`icon`/`displayCategory` claim fields; plugin examples stop naming the two plugins.
- `session-card-section-visibility`, `focus-mode`: the `flows` section is declared by the flows plugin, not listed by core.
- `dashboard-bus-client`: plugin-action handler ids come from the server, not a client list.
- `automation-action-registry`: an action contribution may supply its card summary.
- `role-agent-guidance`: roles publishes the guidance on a bridge seam; the subagents plugin attaches it to `Agent`.

## Impact

- **Core code:**
  - client: `lib/chat/tool-summary.ts`, `ToolCallStep.tsx`, `ChatView.tsx`, `ToolBurstGroup.tsx`, `CollapsedToolGroup.tsx`, `ChatViewMenu.tsx`, `settings/SettingsPanel.tsx`, `SessionCard.tsx`, `lib/session/card-section-meta.ts`, `App.tsx`, `index.css`, the primitive registration;
  - shared: `{display-prefs,custom-event-groups,custom-event-groups-store,protocol,browser-protocol,ws-message-tiers,types,route-tiers,card-sections,question-types,dashboard-plugin/ui-primitives,dashboard-plugin/host-api}.ts`;
  - server: `{server,pairing/browser-gateway,routes/system-routes,identity/ws-message-scope,browser-handlers/acp-guard,acp-bridge/server-requests,session/custom-event-group-resolver,plugin-policy-registry}.ts`, `routes/plugin-runtime-client-routes.ts`, `questions/*`, the route-tier lookup, the package-operation path (re-pin);
  - extension: `ask-user-tool.ts`, `bridge-handlers/dispatch.ts`;
  - `bus-client`: `client.ts`, `generated/verbs.ts` (regenerated);
  - `dashboard-plugin-runtime`: claim and manifest fields, vite plugin, `prompt-component-registry.ts`, `host-api-surface.json`.
- **Other plugins:** `automation-plugin` (`AutomationBoard.tsx`, action collection), `roles-plugin` (`bridge/index.ts`), `mcp-server-plugin` (`tools.denylist.ts`, tool generator), and both plugin packages (new manifest declarations and contributions).
- **Build/lint/CI:** root `vitest.config.ts` projects, `mockups/*`, `knip.json`, `scripts/plugin-boundary-allowlist.json`, `scripts/subagent-boundary-allowlist.json`, `scripts/check-plugin-boundary.mjs`, `scripts/check-subagent-boundary.mjs`, `scripts/make-removal-tree.mjs`, theme/settings-kit baselines, `scripts/lint-ledger.mjs`, `scripts/i18n-lint.mjs`, `.github/workflows/ci.yml` (removal-tree job), `docs/architecture.md`, `docs/security/websocket-and-bridge.md`.
- **Unchanged:** `packages/client/package.json` keeps both plugin dependencies; `packages/server/package.json#piDashboard.bundledPlugins` keeps both; the Electron bundle and docker image ship both as today.
- **E2E:** about 69 specs mention flows or subagents; they run in the default lane and the runtime lane.
- **Users:** none for the bundled default. Persisted preferences (`toolCalls.agent`, the `flows` card section, event groups) keep working. Health readers see `deferredFramesByOwner`.

## Discipline Skills

- `doubt-driven-review`: the R11 reversal, the new UI primitives, the event-group boot order, and plugin-declared route tiers (auth surface).
- `security-hardening`: trust gating of manifest-declared data, regex patterns from `pi-package` manifests, and plugin-declared route tiers and MCP denylist entries (own-prefix rule, fail-closed default).
- `observability-instrumentation`: owner-keyed delivery counter in the health output.
- `systematic-debugging`: runtime-lane failures (D12, D13 were found this way).
- `review-code`: before each phase commits.
