# Design

## Context

See proposal.md › Why. This section records the evidence the design rests on (checked 2026-12-01 on `develop`, corrected after three adversarial review cycles).

**Already in place (reused, not rebuilt):**
- **Boundary gates:** the import gate with its ratcheting allowlist (`plugin-core-boundary`), the flow-literal gate, and the subagents contract gate with its own allowlist (`scripts/subagent-boundary-allowlist.json`).
- **UI primitive registry** (`plugin-ui-primitive-registry`): plugins reach host components through `useUiPrimitive`, and the SDK preset refuses to bundle the host-stateful `client-utils` modules `useMobile`, `LayerPortal`, `escape-stack` and `ActionListMenuContext` (`dashboard-plugin-runtime/src/vite-plugin/client-preset.ts:80-89`).
- **Runtime client delivery:** the import map plus `/host/*` shims, `clientBundle`/`hostApi`, trust with a content-hash pin, and runtime reducer slices and finalizers (`client/src/lib/plugins/runtime-plugin-loader.ts:258`).
- **Owner seams** from `move-subagents-to-plugin`. They are wired for every loaded plugin (`server/src/server.ts:4515`).

**Name residue in core production code:**

| Id | Location | Residue |
|---|---|---|
| S1 | `client/src/lib/chat/tool-summary.ts:42,78` | `Agent` summary and icon |
| S2 | `shared/src/display-prefs.ts:451` | `toolName === "Agent"` → `agent`. Pure function; callers `ChatView.tsx`, `ToolBurstGroup.tsx`, `CollapsedToolGroup.tsx` |
| S3 | `client/src/components/chat/ToolCallStep.tsx:365-369` | subagent-worded "result not received" badge text |
| S4 | `server/src/pairing/browser-gateway.ts:282,338,1130,1523,3010`, `server/src/routes/system-routes.ts:1452`, `docs/architecture.md:713` | `deferredSubagentFrames`, top-level and under `serverToBrowser`. Asserted by `health-shape.test.ts:148-150`, `browser-gateway-dropped-frames.test.ts:668-674,812-871` and `browser-gateway-critical-frames.test.ts:817`. The defer site only has the string key from `deferKeyOfEvent` (`plugin-policy-registry.ts:107,255-262`). |
| S5 | `shared/src/custom-event-groups.ts:58,65` | `subagents`, `diagnostics` patterns |
| F2 | `shared/src/custom-event-groups.ts:59` | `^pi-flows-help$` |
| F3 | `shared/src/protocol.ts:1532`, `browser-protocol.ts:2209`, `ws-message-tiers.ts:50`; server `browser-gateway.ts:2537`, `identity/ws-message-scope.ts:34`, `browser-handlers/acp-guard.ts:21`, `acp-bridge/server-requests.ts:112`; `mcp-server-plugin/src/server/tools.denylist.ts:151`; generated `bus-client/src/generated/verbs.ts:16,115`; `docs/security/websocket-and-bridge.md` | dead `architect_prompt_response` (bridge routing removed, `extension/src/bridge-handlers/dispatch.ts:359`) |
| F4 | `shared/src/types.ts` ~1604-1690 | `Architect*` types plus `FlowRecentTool`/`FlowDetailEntry`. Users: `ArchitectState` in the same file, and `flows-plugin/src/types.ts:12` |

**Repo coupling:**
- **Import edges:**
  - `client/package.json:44,56` lists both plugins as dependencies (the bundling edge).
  - The committed `client/src/generated/plugin-registry.tsx` deep-imports both.
  - Two settings tests and the automation flows test import `flows-plugin`. Six files import `subagents-plugin`, including both `subagents-reducer-slice.ts` setup files, `i18n-dock-completeness.test.ts`, `event-reducer.subagent-stream.test.ts` and `subagents-stop-emit.test.ts`.
- **Path edges** (read the package directory without importing it):
  - `blackhole-plugin/src/__tests__/manifest-discoverability.test.ts:24`
  - `dashboard-plugin-runtime/src/__tests__/manifest-replay-entry-types.test.ts:23`
  - `client/src/__tests__/mdi-chunk-size.test.ts:315`
  - `server/src/__tests__/plugin-event-seam.test.ts:260`
  - `server/src/__tests__/plugin-lane-handler-verdicts.test.ts:30,34`
  - `client/src/__tests__/i18n-dock-completeness.test.ts:80`
  - 13 rows in `packages/kb/eval/golden.*.json`
  - root `vitest.config.ts:99,105` (`test.projects` entries)
  - `mockups/tsconfig.json:17`, `mockups/mock-site.config.ts:26`
- **Lists and baselines:**
  - `server/package.json#piDashboard.bundledPlugins`
  - `knip.json`
  - `scripts/plugin-boundary-allowlist.json` (5 `integration-keep` rows plus the flows literal rows)
  - `scripts/subagent-boundary-allowlist.json` (a `tool-summary.ts` row)
  - `scripts/theme-token-baseline.json` (35), `scripts/settings-kit-baseline.json` (38)
  - `scripts/lint-ledger.mjs`, `scripts/i18n-lint.mjs`
  - `docker/Dockerfile:120-131` (bakes pi-flows via `ARG PI_FLOWS_VERSION`; no subagents ARG), `docker/fixtures/sample-git/.pi/flows/**`
  - `scripts/subagent-boundary-allowlist.json` also has a `custom-event-groups.ts` row (`^subagents:`)
- **Completeness gates** that compare the bundled set to the filesystem: `electron/scripts/assert-bundled-plugins-complete.mjs`, `shared/src/__tests__/bundled-plugins-complete.test.ts`.

**Discovery:** the workspace source (`<repo>/packages`) always outranks `pi-package` (`dashboard-plugin-runtime/src/server/loader.ts:125-134,302`), and the docker harness copies `./packages` into `/app`. A runtime-delivery test therefore needs a tree without the two packages.

**Runtime-delivery blockers:**
- Neither manifest has `clientBundle` or `hostApi`.
- The plugins import `client-utils` directly. flows imports `useMobile`, `ActionList`, `ActionListMenuContext`, `useZoomPan`, `minimal-chat` and `extension-ui/{GateSlot,BreadcrumbSlot,AgentMetricSlot}`. subagents imports `minimal-chat`, `agent-card-utils`, `StatusPill`, `Dialog` and `AgentCardShell`.
- A runtime bundle would carry its own copy of `useMobile` and `ActionListMenuContext` (the SDK guard refuses this), and duplicated components.

**Producer repos:** `../pi-flows` (0.14.0) and `../pi-dashboard-subagents` (0.8.1) are pi packages with their own `openspec/`. The subagents producer source names `get_subagent_result`/`steer_subagent` only in a scope comment (`extensions/agent.ts:12-13`). Neither is registered.

## Goals / Non-Goals

**Goals:**
- Core production code compares or keys no tool name of either plugin and holds none of their event groups, types or health fields. No package depends on either plugin.
- Both plugins work as trusted runtime plugins on a tree without their source before they leave the monorepo.
- Every spec requirement that constrains only plugin code leaves with the code; core requirements stay.

**Non-Goals:**
- **Manifest-declared route tiers.** The `/api/plugins/{flows,subagents}/*` rows stay in `shared/src/route-tiers.ts` as allowlisted registry data (inert when the plugin is absent). `routeTier()` is a frozen table that the MCP codegen also reads with no plugins loaded (`mcp-server-plugin/.../generated-freshness.test.ts:38-40`, `tools.manifest.ts:98`). Making it plugin-fed needs mutable auth state and a design for the MCP side, so it is its own change.
- **Renames:** `workflowRun` question metadata (persisted and read by the client) and `extension/src/flow-event-wiring.ts` (named by the staying `flow-event-bridge` requirement).
- **Other extractions:** context-mode (`ctx_*`), `canvas`, `ask_user`, `git`, `kb_search`, OpenSpec. Their `tool-summary.ts` rows stay.
- **Named slots:** replacing `session-card-flows` / `session-card-memory`.
- **Trust:** any trust exemption for first-party `pi-package` plugins.
- **Other work:** the nine other stale active-change duplicates, and producer-repo work beyond receiving the moved code and specs.

## Decisions

### D1 — Prove before move

```mermaid
graph LR
  P1[1 presentation seams] --> P5
  P2[2 event groups + counter] --> P5
  P3[3 UI primitives] --> P6
  P4[4 dead code] --> P5
  P5[5 no repo dependency] --> P6[6 removal tree: runtime + absent lanes]
  P6 --> P7[7 relocation]
```

Phases 1–6 land with both plugins in `packages/`. Phase 6 runs them from a tree that does not contain them. Phase 7 moves code and specs. *Alternative:* move first. Rejected: failures would span three repos with no working baseline.

### D2 — Reverse R11: presentation comes from the claim

R11 kept the `Agent` summary in core because the plugin always shipped with the dashboard; that premise is gone. Accepted costs, limited to the plugin being absent or untrusted:
- `Agent` rows get the generic summary.
- Legacy `get_subagent_result` / `steer_subagent` rows get the generic summary.
- `toolCalls.agent = false` stops hiding `Agent` rows; they follow `generic`.
- On a fresh install without the plugin, `subagent-admission-refused` rows resolve to `other` (visible) instead of the hidden `diagnostics` group.

*Alternatives:*
- A core tool-name table (rejected: it is the coupling).
- Manifest summary templates (rejected: they would need a template language).

### D3 — Claim fields `summary`, `icon`, `displayCategory`; resolution is client-side

- `summary` is a manifest string naming a sync function exported from the client entry module, like `predicate`/`shouldRender`/`resultPending`. Bundled builds emit it through the vite-plugin claim-function path.
- `icon` (MDI path data) and `displayCategory` (a `toolCalls` key) are manifest data. All three are rejected outside `tool-renderer` claims (`dashboard-plugin-loader` delta).
- `toolCallPrefKey` stays pure, with an optional `claimCategory` argument. The client call sites pass the enabled claim's category.
- Order: `ask_user` (never hidable) → core table → claim → generic.

### D4 — Manifest `eventGroups`, restart-to-apply

- `CustomEventGroupsStore`, its resolver memo and the pref defaults are built once per process (`server/src/server.ts:745-768`), and group ids are stamped at ingest (`server/src/event-wiring.ts:2922-2937`). This design keeps that contract.
- The store is constructed early (`server/src/server.ts:749-775`). The pi gateway listeners start before plugin entries load (`startGatewayListeners`, #794 rendezvous), so a bridge reconnecting in the boot window can have events stamped before the merge; those keep a core or `other` group (accepted, cosmetic — user decision during ship-it). Plugin server entries load at `:4982`. Between those two points, a new `store.mergePluginGroups(groups)` adds the `eventGroups` of every plugin whose server entry loaded and runs the existing reload path. That invalidates the resolver cache, and the preferences store reads `customEventGroupDefaults` through a getter instead of the value captured at `:768`. `CustomEventGroupsStore` takes plugin groups as a parameter next to the module constant `SHIPPED_CUSTOM_EVENT_GROUPS` (`custom-event-groups-store.ts:177,193`).
- A plugin trusted mid-process contributes from the next server start. Events ingested before then keep their stamped group. The client's module cache (`client/src/lib/state/custom-event-groups.ts`) refreshes on reconnect after a restart.
- A boot-order test asserts that the merge runs before HTTP `listen` and that, with no bridge connected, no event is stamped before it.
- Patterns are capped at 256 characters and must compile. Group ids stay `subagents` / `flows` / `diagnostics`, so existing files carry over.

### D5 — `deferredFramesByOwner`

`PluginPolicyRegistry` gains `deferOwnerOf(event, sessionId): string | undefined`, returning the plugin id whose delivery policy produced the defer key; today `ownerOf` is private. The defer site increments `byOwner[owner]` in both health locations. Counters live for the process lifetime. **BREAKING** for health readers (the dashboard health view and `health-shape.test.ts`).

### D6 — Host components and host state through the UI primitive registry

- Follow the established seam. The SDK guard's own remedy points plugins to `useUiPrimitive`.
- New primitives:
  - `ui:use-is-mobile` (hook);
  - `ui:use-action-list-menu` (hook returning the enclosing host menu state);
  - `ui:gate-slot`, `ui:breadcrumb-slot`, `ui:agent-metric-slot` (components);
  - `ui:aggregate-gate-state` (helper).

  All are registered at startup from the host's own `client-utils` instances. Adding keys is non-breaking (`plugin-ui-primitive-registry` › "Frozen primitive key set").
- Both plugins switch their component imports to existing primitives: `ActionList` → `ui:action-list`, `AgentCardShell` → `ui:agent-card`, `Dialog` → `ui:dialog`, `StatusPill` → `ui:status-pill`, `MinimalChatView` → `ui:chat-view`. They also switch to the new primitives above.
- They may keep direct `client-utils` imports only for stateless helpers (`useZoomPan`, `currentSentence`, `agent-card-utils`), which are bundled copies with no host state.
- No import-map change.
- *Alternatives:*
  - Shim `client-utils` subpaths in the import map. Rejected: it contradicts the registry contract, and `ActionList` imports its context relatively.
  - Re-export from `public.ts`. Rejected: `client-utils` depends on the runtime, which would create a package cycle.

### D7 — No repo dependency

- **Behaviour tests move** into the plugin packages: the subagents reducer and stop tests, and the automation flows test. Automation keeps a fixture-based test.
- **Core tests** that need a slice or finalizer register a fixture plugin.
- **Path-edge tests** switch to a fixture plugin directory (manifest discoverability, replay entry types, plugin event seam, lane verdicts), or exclude absent packages (`mdi-chunk-size`, `i18n-dock-completeness`). The kb eval golden rows are re-pointed at a stable in-repo path.
- **Gate rows:** the 5 `integration-keep` rows, the flows event-group literal rows and the stale `subagent-boundary-allowlist.json` row are deleted.
- `client/package.json` keeps both dependencies until phase 7.

### D8 — Dead flows protocol

- `architect_prompt_response` is deleted from every F3 location. The bus-client verbs are regenerated, and the tier-bijection and MCP freshness gates are run.
- The `Architect*`, `FlowRecentTool` and `FlowDetailEntry` types are deleted from `shared`; `flows-plugin/src/types.ts` defines the last two itself.
- Accepted consequence: a browser tab cached from before the architect UI was removed, if it still sends `architect_prompt_response`, now gets the generic unhandled-message log and the fail-closed `operate` tier instead of the silent `control` no-op (`browser-gateway.ts:2537-2540`). Current clients never send it.

### D9 — The removal tree is the test base

- `scripts/make-removal-tree.mjs` copies the repo to a temp dir without `packages/{flows,subagents}-plugin`. It then:
  - drops their `client/package.json` dependencies, `bundledPlugins` entries, root `vitest.config.ts` projects and `mockups` path aliases;
  - regenerates the plugin registry;
  - refreshes `pnpm-lock.yaml` (`pnpm install --lockfile-only`), so the tree's `--frozen-lockfile` installs succeed.
- The phase-5 CI job and both phase-6 E2E lanes build from it. Because no workspace copy exists there, nothing shadows the `pi-package` install.
- The completeness gates and discovery stay unchanged: in the removal tree, filesystem and lists agree.
- The runtime lane first runs `npm pack` on both plugins in the full tree (with `clientBundle` and `hostApi` added in phase 6), then installs the tarballs as `pi-package` plugins in the removal-tree harness.

### D10 — Relocation keeps history, specs and ids

- **Code:** `git subtree split` each package into the producer repo under `dashboard-plugin/`. The loader reads the manifest from the pi-package root (`dashboard-plugin-runtime/src/server/loader.ts:210-217`). So the producer's root `package.json` carries the `pi-dashboard-plugin` manifest, with every entry path (`client`, `clientBundle`, `server`, `bridge`, `configSchema`, claim `module`s) prefixed `./dashboard-plugin/`, plus `files`. `clientBundle` stays a dedicated `dashboard-plugin/dist/client/` directory. The bridge entry is not listed in `pi.extensions`. The manifest ids stay `flows` / `subagents`, so `config.plugins.<id>` and enablement carry over. Subagents' self-referential `requires.piExtensions` entry is dropped, because the plugin now ships inside its producer.
- **Dependencies:** the published `dashboard-plugin-runtime`, `pi-dashboard-shared` and `pi-dashboard-client-utils` (0.11.0, public), with a caret on the dashboard minor that matches `hostApi`.
- **Specs:** each requirement was classified as move, stay or stay-modify by the code it constrains (`relocation-map.json` in this change: 352 rows, covering every requirement of the flow and subagent capabilities plus every other requirement that mentions either plugin. 234 move, 107 stay, 11 stay-modify. This change's own core-behaviour deltas are not relocation rows and are not in the map).
  - The moved requirements are REMOVED deltas here, and are copied unchanged into `<producer>/openspec/specs/<capability>/spec.md` by task 7.3.
  - stay-modify requirements get location-neutral wording (MODIFIED deltas).
  - Requirements that constrain core code stay, including `flow-event-bridge` "Event rename maps exported for forwarding", `flow-question-routing`'s `PromptAdapter` requirements, `flow-agent-provider-propagation`, `flow-server-state`, the harness requirements of `flow-plugin-e2e`, and `agent-tool-rendering`'s generic-renderer, claim-mechanism and reducer requirements.
  - The `subagent-multi-run-liveness` draft moves to `pi-dashboard-subagents/openspec/changes/`.
- **Host API:** each phase that changes the recorded surface (claim fields, manifest fields, primitive keys) bumps `PLUGIN_HOST_API_VERSION` minor and regenerates `host-api-surface.json` in the same commit. The producers' `hostApi` caret targets the final version.
- **This repo:** remove both packages and every reference listed in Context. The docker image bakes both producer packages through `ARG PI_FLOWS_VERSION` and a new `ARG PI_DASHBOARD_SUBAGENTS_VERSION`, as it bakes pi-flows today.

### D11 — Trust stays default-deny; dashboard updates follow the pin (user decision)

After install, each plugin is refused (`server-untrusted` / `untrusted`) until a local operator grants server trust and pins the client hash. When a caller that passes the trust endpoints' locality check (`isLocallyTrusted`) and holds the package-write capability (`packages.write`, the class of `POST /api/packages/*`) updates an already-pinned plugin through the dashboard's package operations, the trust writer replaces the pin with the new hash on completion. An update from a terminal or a remote caller leaves `pin-mismatch` for the operator to resolve. The E2E harness grants trust through the trust endpoints.

### D12 — Runtime plugin utilities sit in a lower cascade layer (user decision during ship-it)

The runtime lane showed the D17 template (`decouple-plugins-from-core`) is unsafe: `@import "tailwindcss/utilities.css"` is unlayered, unlayered rules beat every layered rule, so a plugin's `.hidden` overrode the host's `hidden md:flex` sidebar. Two Tailwind builds cannot share variant ordering. Fix: the SDK preset imports utilities with `layer(plugin-utilities)`, and `client/src/index.css` declares `@layer plugin-utilities, theme, base, components, utilities;` first. A plugin can no longer override a host element. Residual risk: on a plugin element, a variant class only the plugin defines cannot override a base class the host also defines; accepted, covered by the runtime-lane E2E. Host contract change → `PLUGIN_HOST_API_VERSION` minor bump; both plugins require it. *Alternatives:* subtree-scoped CSS (every claim mount and portal needs a wrapper) and per-plugin Tailwind prefixes (rewrite every class). Rejected as larger for the same host guarantee.

### D13 — A late reducer slice re-folds loaded sessions

The runtime lane showed that a runtime plugin's `sessionEventReducer` / `toolRowFinalizers` register after an async `import()`, while a cold load may already have reduced the session replay (`plugin-seams.md`: "already-reduced state never replayed"). The build-time path never hit this. Fix: `RUNTIME_PLUGINS_REGISTERED_EVENT` carries `reducerIds`; when non-empty, `App.tsx` runs the existing chat refresh (`refreshChat`: drop persisted entry, reset, `lastSeq: 0`) for every subscribed session. One extra replay per subscribed session, once per page load and only for plugins with reducers. *Alternative:* hold replay processing until runtime entries load. Rejected: couples first paint to plugin import latency and to failing imports.

## Risks / Trade-offs

- **[Upgrade removes the flows and subagents UI]** → release notes, plus a recommended-extensions and What's New prompt to `pi install` both producers. The absent lane proves the dashboard works meanwhile.
- **[Terminal updates hide the plugin UI until re-pin]** → the `pin-mismatch` notice offers "Trust this version". Dashboard-initiated updates re-pin (D11).
- **[Version skew]** The producers import `pi-dashboard-shared` internals that no surface gate covers → a caret on the dashboard minor, and producer CI against the `hostApi` floor and ceiling.
- **[Primitive growth]** Six new primitive keys become API commitments → recorded by the surface snapshot gate, plus a minor `PLUGIN_HOST_API_VERSION` bump.
- **[Absent-plugin degradation (D2)]** → accepted and documented.
- **[Spec drift between planning and phase 7]** → task 7.3 compares every REMOVED and MODIFIED requirement in this change's deltas with the live spec text, and fails on drift.
- **[Double bridge load]** → a manifest test in each producer repo.

## Migration Plan

1. Phases 1–5 are each revertible by `git revert`. The only persisted-data effect is that new installs no longer seed the flows and subagents groups.
2. Phase 6 adds the removal tree and two E2E lanes. Default builds are unchanged.
3. Phase 7 is the irreversible ship point. It lands only after the runtime lane is green on two consecutive CI runs and both producer packages are published with the plugin. Rollback: restore the packages from the subtree split, and restore the dependencies, `bundledPlugins` and the specs from git history.
