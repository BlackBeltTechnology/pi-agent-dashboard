# Proposal

## Why

Flows and subagents are separate products. They are owned and released from their own repos (`pi-flows`, `pi-dashboard-subagents`), but their dashboard plugins (`packages/flows-plugin`, `packages/subagents-plugin`) still live in this monorepo. Neither plugin can be removed from the monorepo or loaded from outside today:

- **Core still knows them by name.** `tool-summary.ts` holds the `Agent` summary and icon (kept in core by `decouple-plugins-from-core` R11). `display-prefs.ts` maps `Agent` to a core category. `custom-event-groups.ts` hardcodes their event types. The health output carries a `deferredSubagentFrames` counter.
- **The repo depends on them.** `packages/client/package.json` lists both as production dependencies. The committed `generated/plugin-registry.tsx` deep-imports both, and about nine test and setup files import one of them. `bundledPlugins`, lint baselines and the docker harness list them.
- **They cannot be delivered at runtime.** Neither manifest has `clientBundle` or `hostApi`. `flows-plugin` reads the host's `ActionListMenuContext`, and both use `useMobile`. A runtime bundle carries its own copy of those React contexts, so the copy never sees the host's provider.
- **Dead protocol code remains.** `architect_prompt_response` and the `Architect*` types survive, although the bridge routing was removed.

The flows and subagents changes that were in flight (`add-flow-open-tool`, `adopt-flow-parent-mailbox`, `unify-flow-rendering`, `background-subagent-ux`) have shipped, so the plugin code is stable enough to move.

## What Changes

The plugins stay in the monorepo until the last phase. Phases 1–6 prove that the dashboard works with both plugins absent and with both delivered as runtime plugins. Phase 7 moves them out.

1. **Plugin-supplied presentation.** A `tool-renderer` claim can supply a collapsed-row summary, an icon and a display-preference category. Core holds none of these for a tool a plugin claims. Without the plugin, the tool gets the generic summary and the `generic` category. **BREAKING (spec):** reverses `decouple-plugins-from-core` R11.
2. **Manifest-declared event groups.** A plugin manifest declares its custom event groups. Core merges them only for loaded plugins, so an untrusted `pi-package` plugin contributes nothing. Core defaults drop the `subagents`, `flows` and `diagnostics` groups; existing user files keep them.
3. **Generic delivery counter.** `deferredSubagentFrames` (top-level and per-socket) becomes an owner-keyed `deferredFramesByOwner`. **BREAKING** for health-output readers.
4. **Host state through the primitive registry.** New UI primitives cover the host mobile flag, the action-list menu state and the extension-UI slot components. Both plugins reach every host component and host-stateful module through the registry, so a runtime bundle never carries its own copy. The SDK preset already refuses to bundle the stateful modules.
5. **Core cleanup.** Remove the flows and subagents names listed in design.md › Context from core production code. Allowlisted registry rows, catalog data and the `flow-event-wiring.ts` module name stay. Delete `architect_prompt_response` everywhere it appears (protocol, tier map, MCP denylist, generated bus verbs) and the `Architect*` / `FlowRecentTool` / `FlowDetailEntry` types from `shared`; flows-plugin defines its own.
6. **No repo dependency.** Tests stop importing either plugin; behaviour tests move into the plugin packages. A CI job deletes both packages, regenerates the plugin registry, and builds and tests the rest.
7. **Runtime-delivery proof.** Both plugins ship a prebuilt `clientBundle` and a `hostApi` range. A "removal tree" (a copy of the repo without the two packages) is the base for the removal CI job and for two E2E lanes: one runs the plugins as trusted runtime plugins installed from packed tarballs, the other runs with both absent.
8. **Relocation.** The packages and their capability specs move to `pi-flows` and `pi-dashboard-subagents`; each producer repo becomes one pi package carrying the extension and the dashboard plugin. **BREAKING (distribution):** a fresh dashboard install has no flows or subagents UI until the user installs the producer package.
9. **Trust stays default-deny.** Each plugin needs the operator to trust its server entry and pin its client bundle after install. Until then the dashboard behaves as if the plugin were absent. When a local operator updates an already-trusted plugin from the dashboard, the pin follows the update. A terminal `pi update` still needs a manual re-pin (the plugin shows `pin-mismatch`).

## Capabilities

### New Capabilities
- `plugin-tool-presentation`: plugin-supplied collapsed summary, icon and display-preference category for tool rows, with a generic fallback when the owning plugin is absent.
- `plugin-manifest-registries`: manifest-declared custom event groups, merged for loaded plugins only.
- `first-party-plugin-externalization`: the dashboard builds, tests and runs with the flows and subagents plugins absent, and accepts them as runtime-delivered `pi-package` plugins from their producer packages.

### Modified Capabilities
- `subagents-core-boundary`: core compares no tool name to the subagents plugin's tools and names no subagent health field; the producer-version requirement moves out.
- `chat-display-preferences`: the `toolCalls` category of a plugin tool comes from its claim.
- `custom-event-groups`: shipped groups include plugin-declared groups; core defaults drop the flows and subagents groups.
- `ws-frame-delivery-policy`: owner-deferred frames are counted per owning plugin.
- `plugin-runtime-client-loading`: the entry module carries `summary`; a dashboard-initiated update re-pins a trusted plugin, as the only trust-list writer besides the trust endpoints.
- `plugin-ui-primitive-registry`: new primitives for host layout and menu state and the extension-UI slots; both plugins reach host components and host-stateful modules only through the registry.
- `dashboard-plugin-loader`: manifest gains `eventGroups` and the `summary`/`icon`/`displayCategory` claim fields; `flows-plugin` leaves the required bundled set; plugin examples stop naming the two plugins.
- `dashboard-shell-slots`, `session-card-subcards`, `subagents-plugin-state`, `shared-timeline-view`, `message-severity-tokens`: wording that names the plugins' in-repo locations becomes location-neutral.
- **Relocated (REMOVED here, moved unchanged to the producer repo):** every requirement that constrains only the flows or subagents plugin code. That is 234 requirements across 43 capabilities. Whole capabilities: `background-subagent-display`, `flow-abort-race`, `flow-agent-card`, `flow-agent-detail`, `flow-authoring-renderers`, `flow-card-grid`, `flow-card-status`, `flow-controls`, `flow-graph-edges`, `flow-open-tool`, `flow-panel-collapse-persistence`, `flow-parent-questions`, `flow-pre-run-attach`, `flow-summary-view`, `flow-trigger`, `flows-dock-chip`, `flows-edit-mode-settings`, `flows-plugin`, `flows-running-status-pill` and every `subagent-*` capability. Split capabilities, which keep their core requirements: `agent-control-rendering`, `shared-timeline-view`, `agent-tool-rendering`, `agent-teams-subagents-contract`, `automation-flow-input-wiring`, `flow-card-launcher`, `flow-event-bridge`, `flow-plugin-e2e`, `flow-question-routing`, `flows-catalog`, `subagents-core-boundary`, `subagents-plugin-state`. Classification is recorded in design.md › D10.

## Impact

- **Core code:**
  - client: `lib/chat/tool-summary.ts`, `ToolCallStep.tsx`, `ChatView.tsx`, `ToolBurstGroup.tsx`, `CollapsedToolGroup.tsx`, the primitive registration;
  - shared: `{display-prefs,custom-event-groups,custom-event-groups-store,protocol,browser-protocol,ws-message-tiers,types,dashboard-plugin/ui-primitives,dashboard-plugin/host-api}.ts`;
  - server: `{server,pairing/browser-gateway,routes/system-routes,identity/ws-message-scope,browser-handlers/acp-guard,acp-bridge/server-requests,session/custom-event-group-resolver,plugin-policy-registry}.ts`, `routes/plugin-runtime-client-routes.ts`, the package-operation path (re-pin);
  - `dashboard-plugin-runtime`: claim fields, manifest schema, vite plugin, `host-api-surface.json`.
- **Other in-repo packages:** `mcp-server-plugin/src/server/tools.denylist.ts`, `bus-client/src/generated/verbs.ts` (regenerated), `automation-plugin` test, `client-utils` (unchanged API; registered as primitives), `blackhole-plugin` / `dashboard-plugin-runtime` tests that read plugin directories, `packages/kb/eval/golden.*.json`.
- **Build/lint/packaging:** root `vitest.config.ts` projects, `mockups/tsconfig.json`, `mockups/mock-site.config.ts`, `packages/client/package.json` deps, `pnpm-lock.yaml`, `packages/server/package.json#piDashboard.bundledPlugins`, `packages/electron/scripts/assert-bundled-plugins-complete.mjs`, `packages/shared/src/__tests__/bundled-plugins-complete.test.ts`, `knip.json`, `scripts/plugin-boundary-allowlist.json`, `scripts/theme-token-baseline.json`, `scripts/settings-kit-baseline.json`, `scripts/lint-ledger.mjs`, `scripts/i18n-lint.mjs`, `scripts/__tests__/*`, `docker/Dockerfile` (producer version ARGs), `docker/fixtures/sample-git/.pi/flows/**`, `docs/architecture.md`, `docs/security/websocket-and-bridge.md`.
- **E2E:** about 69 specs mention flows or subagents; they run in the runtime lane.
- **Other repos (phase 8):** `pi-flows` and `pi-dashboard-subagents` receive the plugin code, tests and owned capability specs; follow-up changes there own further work. The draft `subagent-multi-run-liveness` moves to `pi-dashboard-subagents`.
- **Users:** after relocation, flows and subagents UI needs `pi install` of the producer package plus a one-time trust grant.

## Discipline Skills

- `doubt-driven-review`: the R11 reversal, the new UI primitives, the event-group boot order, and the irreversible relocation step.
- `security-hardening`: trust gating of manifest-declared data and regex patterns from `pi-package` manifests.
- `observability-instrumentation`: owner-keyed delivery counter in the health output.
- `review-code`: before each phase commits.
