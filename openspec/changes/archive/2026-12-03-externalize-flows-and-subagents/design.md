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

**Remaining in-repo couplings** (found after phases 1–6; phase 7 removes them, D10):

| Id | Location | Coupling |
|---|---|---|
| C1 | `shared/src/route-tiers.ts:255-261,273,505,511,613` | tier rows for `/api/plugins/flows/*` and `/api/plugins/subagents/{limits,stop}` |
| C2 | `shared/src/card-sections.ts:22,67`; `client/src/lib/session/card-section-meta.ts:69-74`; `client/src/components/session/SessionCard.tsx:966` | `"flows"` in `CARD_SECTION_IDS`, the default focus profile and the section meta; `useCardSectionVisible(session,"flows")` |
| C3 | `shared/src/display-prefs.ts:122,257,276,295`; `client/src/components/chat/ChatViewMenu.tsx:280`; `client/src/components/settings/SettingsPanel.tsx:3340` | `ToolCallPrefs.agent`, its preset values and the `settings.toolAgent` toggle |
| C4 | `bus-client/src/client.ts:46,467,479` | `KNOWN_PLUGIN_HANDLERS` lists `"flows"` |
| C5 | `dashboard-plugin-runtime/src/prompt-component-registry.ts:35-38` | pre-registered `"architect-prompt"`; no renderer found in `packages/*/src` |
| C6 | `extension/src/ask-user-tool.ts:117-130` | pi-flows `allowCustom` alias in `rescueAllowOther`; `../pi-flows/extensions/flow-engine/tools/ask-user.ts` still names `allowCustom` |
| C7 | `roles-plugin/src/bridge/index.ts:17,22-24` | `AGENT_TOOL = "Agent"`; roles attaches its guideline to the subagents tool |
| C8 | `mcp-server-plugin/src/server/tools.denylist.ts:88,90` | `/api/plugins/flows/` and `/api/plugins/subagents/` denylist rows |
| C9 | `automation-plugin/src/client/AutomationBoard.tsx:1037-1045` | `if (kind === "flows.run")` card summary |
| C10 | `server/src/questions/question-snapshot.ts:148`, `questions/brief-prompt.ts:84-86`, `shared/src/question-types.ts:53`, `client/src/components/questions/QuestionDialog.tsx:234` | `workflowRun` prompt metadata; producer not yet confirmed |
| C11 | `extension/src/bridge-handlers/dispatch.ts:366-370` | stale comments naming `architect_prompt_response` and pi-flows routing |

## Goals / Non-Goals

**Goals:**
- All flows- and subagents-specific code lives only in `packages/flows-plugin` and `packages/subagents-plugin`. Core packages and other plugins reach them only through generic seams.
- Core builds, tests and runs with both packages absent (removal tree).
- Both plugins also load as trusted runtime `pi-package` plugins on the removal tree. This proves they use only the public plugin surface.
- A boundary gate keeps every removed coupling from returning.

**Non-Goals:**
- **Moving code to other repos.** Both plugins stay in this monorepo, stay build-time bundled (client dependencies and `bundledPlugins` stay), and keep their capability specs here. Nothing moves to `pi-flows` or `pi-dashboard-subagents`.
- **Renames:** `extension/src/flow-event-wiring.ts` (named by the staying `flow-event-bridge` requirement).
- **Other extractions:** context-mode (`ctx_*`), `canvas`, `ask_user`, `git`, `kb_search`, OpenSpec. Their `tool-summary.ts` rows stay.
- **Named slots:** renaming `session-card-flows` / `session-card-memory`. Phase 7 only moves the section id that gates them.
- **Trust:** any trust exemption for first-party `pi-package` plugins.
- **Other work:** the nine other stale active-change duplicates.

## Decisions

### D1 — Prove, then close the remaining couplings

```mermaid
graph LR
  P1[1 presentation seams] --> P5
  P2[2 event groups + counter] --> P5
  P3[3 UI primitives] --> P6
  P4[4 dead code] --> P5
  P5[5 removal tree: no repo dependency] --> P6[6 runtime + absent lanes]
  P6 --> P7[7 remaining in-repo couplings + boundary gate]
  P7 --> P8[8 integration check]
```

Phases 1–6 land with both plugins in `packages/` and bundled. Phase 6 runs them from a tree that does not contain them, which exposes any coupling that bypasses the public plugin surface. Phase 7 removes the couplings found after that (C1–C11) and extends the boundary gate. *Alternative:* a gate alone. Rejected: a gate cannot tell a generic seam from a hidden dependency; the absent and runtime lanes can.

### D2 — Reverse R11: presentation comes from the claim

R11 kept the `Agent` summary in core because the plugin always shipped with the dashboard. That couples core to one plugin, and the plugin can be disabled, untrusted or absent. Accepted costs, limited to the plugin being absent or untrusted:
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
- `client/package.json` keeps both dependencies and `bundledPlugins` keeps both entries. They are the bundling seams; the removal tree drops exactly them.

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

### D10 — Remaining couplings become plugin-declared seams (phase 7)

Each coupling moves behind a seam that names no plugin. The plugin supplies its own row; core and other plugins read every plugin's rows the same way. Pattern: the automation precedent (`automation.action.<source>` via `ctx.provide`, collected by `consumeAll`).

```mermaid
graph TB
  subgraph flows-plugin / subagents-plugin
    M[manifest: routeTiers, mcpDenylist, cardSections, toolCallCategories]
    P[ctx.provide automation.action.flows + summarize]
    B[bridge: ask_user alias, Agent guideline attach]
  end
  M --> RT[route-tier lookup]
  M --> MCP[mcp-server-plugin denylist + generator]
  M --> CS[card-section set, focus profile, section meta]
  M --> TC[toolCalls categories, View menu, Settings]
  P --> AU[automation board summary]
  H[server plugin_action handler registry] --> BC[bus-client handler set]
  R[roles bridge: guideline channel] --> B
```

| Id | Seam | Notes |
|---|---|---|
| C1 | manifest `routeTiers` | Own `/api/plugins/<id>/` prefix only, else rejected. Joins the lookup before the plugin's routes mount. Undeclared plugin routes keep the fail-closed default. The MCP generator reads the static table plus workspace manifests, so `generated-freshness.test.ts` stays independent of loaded plugins. Replaces the earlier non-goal; the frozen table stays for core routes. Run `security-hardening` + `doubt-driven-review`. |
| C2 | manifest `cardSections` (`id`, `label`, `slot`) | Shell gates the plugin's claims in `slot`. Stored values for an absent plugin's id are kept (open keyspace); section-id validation is unchanged. |
| C3 | manifest `toolCallCategories` (`id`, `label`, `default`) | `toolCalls` becomes core keys plus an open keyspace, like `customEventGroups`. Stored `toolCalls.agent` stays; an absent key resolves to the declared `default` (`true`, matching every current preset). `displayCategory` must name a core or own-declared category. |
| C4 | server handler registry | Bus-client keeps no id list; it uses the handler ids the server reports, and before that surfaces the gateway's `plugin_action_error`. Pick the report channel (connect handshake or an existing read) during 7.x after reading the gateway. |
| C5 | delete | No renderer for `architect-prompt` found; delete unless 7.x finds one, then flows registers it. |
| C6 | bridge argument alias | Flows bridge registers `allowCustom` → `allowOther`. Without the flows bridge, `allowCustom` is ignored (accepted, like D2). Drop instead if 7.x shows pi-flows calls never reach this tool. |
| C7 | roles guideline channel | Roles publishes the bullet without naming a tool; subagents bridge reads it and attaches it to `Agent`. |
| C8 | manifest `mcpDenylist` | Own prefix and non-empty reason required. |
| C9 | contribution `summarize(payload)` | Optional field on `automation.action.<source>`; computed server-side, rendered by the board; fallback is the kind. |
| C10 | investigate, then decide | If only pi-flows emits `workflowRun`, rename to a generic prompt-context field with read-compat for persisted questions; else record why it stays generic. |
| C11 | comment fix | No behaviour change. |

**Phase-7 choices recorded (7.1–7.5).**
- **C1/C8 registry.** `routeTiers` / `mcpDenylist` rows go into shared registries (`registerPluginRouteTiers`, `registerPluginMcpDenylist`) from `loadServerEntries`, only for a plugin about to run its server entry (an untrusted `pi-package`, a disabled or failed plugin contributes nothing), and before the entry mounts routes. The static core row always wins; a route in neither stays `operate`. The MCP generator and `isDenylisted` read the workspace manifests directly (`readWorkspaceDeclarations`), so output never depends on loaded plugins.
- **C2/C3 client seam.** The slot registry's plugin summary carries `cardSections` / `toolCallCategories` (bundled plugins from the generated manifest, runtime plugins from the runtime listing). Hooks `useDeclaredCardSections` / `useDeclaredToolCallCategories` drive the settings rows, the session-card subcards and the View/Settings tool-call toggles; the built-in focus profile hides every declared section through `setDeclaredCardSectionIds`.
- **C4 channel.** The server reports its `plugin_action` handler ids in `sessions_snapshot.pluginActionHandlers` (no extra connect frame: a second connect frame breaks the single-frame buffer-threshold tests) and re-broadcasts a `plugin_action_handlers` frame (state class) when a handler registers later. The bus-client throws `NoPluginHandlerError` outside that set; before it arrives the gateway's `plugin_action_error` surfaces through `onPluginError` and the refusal is remembered for that id. Chosen over a REST read because the bus-client already holds the socket and a new route would need tier, road and MCP-denylist rows.
- **`flows_control` (7.11b, supersedes the earlier known gap).** The tool left `tools.manifest.ts`; the flows manifest declares it in `mcpTools` (`name`, `description`, `method`, `path` under `/api/plugins/flows/`, `annotations`). The validator drops foreign-prefix, traversal, bad-name, bad-method and duplicate rows; `readWorkspaceDeclarations` returns them and the MCP generator appends them as permissive-body `rest` rows (tier from the plugin's `routeTiers`, undeclared → `operate`; a core-name collision or foreign prefix is skipped with a warning). Output stays independent of loaded plugins (workspace manifests only), so third-party plugins loaded at runtime contribute no MCP tool (accepted; they stay unreachable, fail closed). Name, shape and tier are unchanged; the row moves to the end of the table. The removal-tree CI job regenerates the table, so `flows_control` is absent without flows-plugin. `PLUGIN_HOST_API_VERSION` 2.7.0 → 2.8.0.

**Phase-7 choices recorded (7.6–7.12).**
- **C5.** No renderer or flows code registers `architect-prompt` (pi-flows 0.11+ asks through the parent mailbox); the entry is deleted. `isWidgetBarPrompt` keeps working for plugin-registered types; an unregistered type falls back to the inline dialog.
- **C6.** pi-flows registers its own `ask_user` with `allowCustom` and documents it, so models send `allowCustom` to the dashboard's `ask_user`. The alias moved into the flows bridge through the process-global seam `registerAskUserArgAlias` (shared `bridge-seams.ts`; target `allowOther` only). A process-global registry (not an event) makes registration order against the core bridge irrelevant. Without the flows bridge `allowCustom` is ignored and left on the args (spec: "ignored"; the test-plan's "deleted in all three" holds only with an alias registered).
- **C7.** Channel `dashboard:delegation-guidance`: the subagents bridge emits a probe `{ guidelines: [] }` before a run that selects `Agent`; the roles bridge answers with its bullet; the subagents bridge appends the deduped bullets to `Agent`'s guidelines. The bullet reads "When delegating to a subagent…" (no tool name in roles).
- **C9.** `summarize(payload)` is optional on the action registration; `/list` attaches the result as `actionSummary` to single-action automations (computed server-side per request); the board shows `actionSummary`, `N actions` for a fan-out, else the kind. A throwing `summarize` returns `undefined` and logs one warning naming the source per registry build.
- **C10 decision: stays, generic.** `metadata.workflowRun` has no producer in this repo or in `../pi-flows` (no emitter; only the server snapshot/brief code, shared type and dialog consume it). It is optional, producer-agnostic prompt metadata any prompt producer may set, and names no flows identifier, so nothing flows-specific lives outside the plugins. No rename, no read-compat, no #E36 test.
- **C11.** Stale `dispatch.ts` comments rewritten; no behaviour change.
- **Boundary gate (7.12).** A sibling `scripts/check-flows-boundary.mjs` (+ `flows-boundary-allowlist.json`) scans `packages/<pkg>/src` for every package except the two plugins; wired into `npm test`, `check:flows-boundary`, ship-it 4.4 and the removal-tree CI job. Plugin ids are matched as any quoted literal in code (comment lines excepted), the other shapes on every line. Unscanned by design: `packages/extension/.pi/skills/pi-dashboard/scripts/dashboard-bus.ts` (a bundled CLI skill whose `flow` verb sends `plugin_action` to `"flows"`); reported as a remaining gap.

**Boundary gate.** Extend `scripts/check-plugin-boundary.mjs` (or `check-subagent-boundary.mjs` plus a flows sibling) to fail on: `"flows"` / `"subagents"` as table, list, switch or comparison literals; `/api/plugins/flows|subagents` paths; `"flows.run"` and `"architect-prompt"`; `toolCalls.agent` or an `agent` key in a core `toolCalls` default. Scope: production sources of every package except the two plugins. Allowlist rows need a reason; catalog data (recommended extensions) is the default allowed class. Planted-violation tests per shape.

**Host API.** C1–C3 add manifest fields and C9 adds a contribution field → `PLUGIN_HOST_API_VERSION` minor bump and `host-api-surface.json` regenerated in the same commit; both plugins' `hostApi` follow.

### D11 — Runtime-path trust stays default-deny; dashboard updates follow the pin (user decision)

Trust applies to the optional runtime delivery path only: a plugin installed as a `pi-package`. The bundled path is unchanged and needs no grant. A `pi-package` plugin is refused (`server-untrusted` / `untrusted`) until a local operator grants server trust and pins the client hash. When a caller that passes the trust endpoints' locality check (`isLocallyTrusted`) and holds the package-write capability (`packages.write`, the class of `POST /api/packages/*`) updates an already-pinned plugin through the dashboard's package operations, the trust writer replaces the pin with the new hash on completion. An update from a terminal or a remote caller leaves `pin-mismatch` for the operator to resolve. The E2E harness grants trust through the trust endpoints.

### D12 — Runtime plugin utilities sit in a lower cascade layer (user decision during ship-it)

The runtime lane showed the D17 template (`decouple-plugins-from-core`) is unsafe: `@import "tailwindcss/utilities.css"` is unlayered, unlayered rules beat every layered rule, so a plugin's `.hidden` overrode the host's `hidden md:flex` sidebar. Two Tailwind builds cannot share variant ordering. Fix: the SDK preset imports utilities with `layer(plugin-utilities)`, and `client/src/index.css` declares `@layer plugin-utilities, theme, base, components, utilities;` first. A plugin can no longer override a host element. Residual risk: on a plugin element, a variant class only the plugin defines cannot override a base class the host also defines; accepted, covered by the runtime-lane E2E. Host contract change → `PLUGIN_HOST_API_VERSION` minor bump; both plugins require it. *Alternatives:* subtree-scoped CSS (every claim mount and portal needs a wrapper) and per-plugin Tailwind prefixes (rewrite every class). Rejected as larger for the same host guarantee.

### D13 — A late reducer slice re-folds loaded sessions

The runtime lane showed that a runtime plugin's `sessionEventReducer` / `toolRowFinalizers` register after an async `import()`, while a cold load may already have reduced the session replay (`plugin-seams.md`: "already-reduced state never replayed"). The build-time path never hit this. Fix: `RUNTIME_PLUGINS_REGISTERED_EVENT` carries `reducerIds`; when non-empty, `App.tsx` runs the existing chat refresh (`refreshChat`: drop persisted entry, reset, `lastSeq: 0`) for every subscribed session. One extra replay per subscribed session, once per page load and only for plugins with reducers. *Alternative:* hold replay processing until runtime entries load. Rejected: couples first paint to plugin import latency and to failing imports.

### D14 — A plugin projects its custom entry body before display truncation

`subagents:run` entries carry the whole run timeline under `details`. The reducer builds custom rows with `truncateOutputForDisplay(extractCustomEntryBody(content))`: pretty JSON, tail-kept to 200 lines, so the head (`status`, `result`) is dropped and `SubagentRunCard` fails `JSON.parse` and dumps raw JSON (the hand-off in archived `fix-background-subagent-ux-regressions` D3). Fix: a declarative client-entry export `customEntryProjectors: { customType, project }[]`, mirroring `sessionEventReducer` / `toolRowFinalizers` (registry carries it, shell registers via `./host`, filtered by the enabled set, type public, registration host-only). Both custom arms call `project(raw)` before extract + truncate, so live and replay match. A throw uses the raw content and warns once per (plugin, type). The projector counts toward `reducerIds` (D13): built rows must rebuild. The subagents plugin keeps `id, agentId, run, cwd, status`, caps `result` at 4000 chars, drops `details`. Core names no plugin type. Host contract addition → `PLUGIN_HOST_API_VERSION` 2.9.0. *Alternative:* raise the core truncation ceiling. Rejected: still lossy, and core would keep knowing payload shapes.

## Risks / Trade-offs

- **[Absent-plugin degradation (D2, C6)]** → accepted and documented: generic summaries, `Agent` in `generic`, `allowCustom` ignored without the flows bridge.
- **[Persisted prefs (C2, C3)]** Stored `flows` section values and `toolCalls.agent` must keep working → open keyspaces, never pruned; tests cover load, PATCH and absent-plugin saves.
- **[Plugin-declared auth data (C1, C8)]** A manifest could try to loosen tiers or hide routes it does not own → own-prefix rule, fail-closed default for undeclared plugin routes, `security-hardening` review.
- **[MCP freshness (C1, C8)]** Generated MCP output could start depending on loaded plugins → the generator reads workspace manifests, never runtime state.
- **[Terminal updates hide the plugin UI until re-pin]** (runtime path only) → the `pin-mismatch` notice offers "Trust this version". Dashboard-initiated updates re-pin (D11).
- **[Primitive growth]** Six new primitive keys become API commitments → recorded by the surface snapshot gate, plus a minor `PLUGIN_HOST_API_VERSION` bump.
- **[Gate false positives]** UI text and role names that say "Agent" or "flows" → the gate matches code shapes (tables, comparisons, paths), not words; reasoned allowlist rows.

## Migration Plan

1. Phases 1–5 are each revertible by `git revert`. The only persisted-data effect is that new installs no longer seed the flows and subagents groups.
2. Phase 6 adds the removal tree and two E2E lanes. Default builds are unchanged.
3. Phase 7 is revertible per task. Its persisted-data effects are additive: stored `toolCalls.agent` and `flows` section values are read as plugin-declared keys, never rewritten. No irreversible step remains in this change.
