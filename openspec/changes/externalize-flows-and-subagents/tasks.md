# Tasks

## 1. Claim-supplied tool presentation (D2, D3)

- [x] 1.1 Write failing tests. A claim `summary`/`icon` drives the collapsed row and the tool-group line. A throwing `summary` falls back to generic with one warning naming plugin id + tool. `Agent` with no claim shows the generic summary. `summary` on a non-`tool-renderer` claim is rejected. Verify the new tests fail.
- [x] 1.2 Add `summary` (export name of an entry-module function), `icon` and `displayCategory` to the `tool-renderer` claim in `dashboard-plugin-runtime`: types, `manifest-validator.ts`, vite-plugin claim-function emission, and runtime-loader pickup. Bump `PLUGIN_HOST_API_VERSION` minor and regenerate `host-api-surface.json` in the same commit. Verify the validator, emission, loader and surface-snapshot tests pass.
- [x] 1.3 Make `client/src/lib/chat/tool-summary.ts` resolve core table → claim → generic. Delete the `Agent` summary (`:42`) and icon (`:78`), and the stale `tool-summary.ts` row in `scripts/subagent-boundary-allowlist.json`. Verify the 1.1 tests pass and the subagents boundary check reports no stale row.
- [x] 1.4 Give `toolCallPrefKey` (`shared/src/display-prefs.ts`) an optional `claimCategory` argument and delete its `"Agent"` branch. Make `ChatView.tsx`, `ToolBurstGroup.tsx` and `CollapsedToolGroup.tsx` pass the enabled claim's category. Verify the chat-display-preferences scenarios (claim category, no plugin, `write` → `edit`, `ask_user` unhidable) pass as tests.
- [x] 1.5 Make the "result not received" badge text (`ToolCallStep.tsx:365-369`) neutral in core, and drop `chat.tool.subagentResultNotReceived` from every locale catalog. Verify the badge tests (testid `tool-recovered-badge`) and `i18n-lint` pass.
- [x] 1.6 Have the subagents plugin claim `Agent` with `summary`, `icon` and `displayCategory: "agent"`, and the flows plugin add summaries and icons for its claimed tools. Verify the plugin tests pass and the collapsed rows are unchanged with the plugins enabled.
- [ ] 1.7 Update the `AGENTS.md` rows for the touched files, and document the claim fields in `docs/` via DocScribe. Verify `kb_search "tool-renderer summary claim"` finds the new text.
- [x] 1.8 Test (test-plan #E1), level L1, harness exemplar `packages/client/src/lib/__tests__/tool-summary.test.ts`. Triple: enabled subagents claim for `Agent` with summary + robot icon, args `{subagent_type:"Explore",description:"Fix auth bug"}` · collapsed summary resolved · summary `Explore: Fix auth bug` and the claim icon. Verify the test passes.
- [x] 1.9 Test (test-plan #E2), level L1, harness exemplar `packages/client/src/lib/__tests__/tool-summary.test.ts`. Triple: no claim for `Agent` · collapsed summary resolved · summary `Agent`, generic wrench icon, no `Agent` key in `toolSummaries`/`toolIcons`. Verify the test passes.
- [x] 1.10 Test (test-plan #E3), level L1, harness exemplar `packages/client/src/lib/__tests__/tool-summary.test.ts`. Triple: claim `summary` throws · row collapsed twice · generic summary both times and exactly one `console.warn` naming `subagents` and `Agent`. Verify the test passes.
- [x] 1.11 Test (test-plan #E4), level L1, harness exemplar `packages/client/src/lib/__tests__/tool-summary.test.ts`. Triple: subagents claim registered, plugin disabled · collapsed summary resolved · summary `Agent`. Verify the test passes.
- [x] 1.12 Test (test-plan #E5), level L1, harness exemplar `packages/shared/src/__tests__/display-prefs.test.ts`. Triple: (`ask_user`,`generic`), (`read`,`agent`), (`write`,none), (`Agent`,`agent`), (`Agent`,none), (`my_tool`,`bash`) · `toolCallPrefKey` · `null`, `read`, `edit`, `agent`, `generic`, `bash`. Verify the test passes.
- [x] 1.13 Test (test-plan #E6), level L1, harness exemplar `packages/dashboard-plugin-runtime/src/__tests__/manifest-validator-tool-renderer-fields.test.ts`. Triple: `session-card-badge`+`summary`; `tool-renderer`+`displayCategory:"foo"`; valid trio · validation · first two rejected naming the field, third accepted. Verify the test passes.
- [x] 1.14 Test (test-plan #E20), level L1, harness exemplar `packages/dashboard-plugin-runtime/src/__tests__/manifest-validator-tool-renderer-fields.test.ts`. Triple: claim `summary:"nonExistent"` with no export · plugin load · plugin failed with a validation error naming `summary`. Verify the test passes.
- [x] 1.15 Test (test-plan #E21), level L1, harness exemplar `packages/client/src/lib/plugins/__tests__/runtime-plugin-loader.test.tsx`. Triple: runtime entry exporting `agentSummary`, claim `summary:"agentSummary"` · runtime registration · registered claim summary is the export and the collapsed row uses it. Verify the test passes.

## 2. Event groups and delivery counter (D4, D5)

- [x] 2.1 Write failing tests:
  - a loaded plugin's `eventGroups` merge via `seenShippedIds`;
  - an untrusted `pi-package` contributes nothing and writes nothing;
  - a plugin trusted mid-process contributes from the next start;
  - collision: first-loaded wins, with a warning;
  - an invalid or over-long pattern is skipped and the plugin still loads;
  - an upgrade with the plugin absent keeps the existing groups.

  Verify the tests fail.
- [x] 2.2 Add `eventGroups` to the manifest schema, bump `PLUGIN_HOST_API_VERSION` minor and regenerate `host-api-surface.json`. Let `CustomEventGroupsStore` take plugin groups next to `SHIPPED_CUSTOM_EVENT_GROUPS`. Call `store.mergePluginGroups()` after `loadServerEntries` (`server/src/server.ts:4982`) and before `listen`, through the existing reload path. Make the preferences store read `customEventGroupDefaults` through a getter. Add a boot-order test asserting no event is stamped before the merge. Remove the `subagents`, `flows` and `diagnostics` groups from `shared/src/custom-event-groups.ts` and declare them in the two manifests. Run the `security-hardening` skill on the merge path. Verify the 2.1 tests and the existing custom-event-groups suite pass.
- [x] 2.3 Add `deferOwnerOf` to `PluginPolicyRegistry`, and replace `deferredSubagentFrames` with `deferredFramesByOwner` in `server/src/pairing/browser-gateway.ts` (top-level and `serverToBrowser`) and `server/src/routes/system-routes.ts`. Update `health-shape.test.ts`, `browser-gateway-dropped-frames.test.ts` and `browser-gateway-critical-frames.test.ts`. Verify the ws-frame-delivery-policy health scenarios pass as tests and those suites pass.
- [x] 2.4 Remove the flows and subagents event-group rows from `scripts/plugin-boundary-allowlist.json` and `scripts/subagent-boundary-allowlist.json`. Verify both boundary checks pass and report no stale row.
- [ ] 2.5 Update the `AGENTS.md` rows. Via DocScribe, document `eventGroups` and the health field in `docs/`, and update the `deferredSubagentFrames` paragraph of `docs/architecture.md`. Verify `kb_search "manifest eventGroups"` finds them and `grep -r deferredSubagentFrames docs` returns nothing.
- [x] 2.6 Test (test-plan #E7), level L1, harness exemplar `packages/shared/src/__tests__/custom-event-groups.test.ts`. Triple: patterns of length 255/256/257 and `(` · plugin groups merged · 255 and 256 merged; 257 and `(` skipped with a warning naming plugin + group; plugin loaded. Verify the test passes.
- [x] 2.7 Test (test-plan #E8), level L1, harness exemplar `packages/shared/src/__tests__/custom-event-groups.test.ts`. Triple: (100,`b`) vs (100,`a`) declaring `x`; (50,`z`) vs (100,`a`) · merge · `a` then `z` win, one warning naming both ids each. Verify the test passes.
- [x] 2.8 Test (test-plan #E9), level L1, harness exemplar `packages/shared/src/__tests__/custom-event-groups.test.ts`. Triple: file lacking `subagents` in `seenShippedIds` plus one user group; user later deletes `subagents` · two starts with the plugin loaded · appended after the user group and recorded, then not re-added. Verify the test passes.
- [x] 2.9 Test (test-plan #E10), level L1, harness exemplar `packages/shared/src/__tests__/custom-event-groups.test.ts`. Triple: file with `subagents`/`flows`/`diagnostics` · start with neither plugin · those groups byte-identical. Verify the test passes.
- [x] 2.10 Test (test-plan #E11), level L1, harness exemplar `packages/shared/src/__tests__/custom-event-groups.test.ts`. Triple: no file; (a) no plugins (b) subagents loaded · first start · (a) none of the three groups (b) `subagents` visible, `diagnostics` hidden, `subagent-admission-refused` resolves to `diagnostics`. Verify the test passes.
- [x] 2.11 Test (test-plan #E12), level L1, harness exemplar `packages/server/src/__tests__/custom-event-group-annotation.test.ts`. Triple: subagents `pi-package` without server trust · server start · `custom-event-groups.json` byte-identical and `seenShippedIds` lacks `subagents`/`diagnostics`. Verify the test passes.
- [x] 2.12 Test (test-plan #E13), level L1, harness exemplar `packages/server/src/__tests__/boot-state.test.ts`. Triple: boot with the subagents plugin loaded, instrumented store + ingest · boot to `listen` · `mergePluginGroups` once before `listen`, zero events stamped before it, pref defaults include plugin groups. Verify the test passes.
- [x] 2.13 Test (test-plan #E14), level L1, harness exemplar `packages/server/src/__tests__/health-shape.test.ts`. Triple: 3 deferred `subagents`-owned end frames on a saturated socket · `/api/health` before/after · `{}` before; `subagents: 3` in both locations after; no `deferredSubagentFrames`; `serverToBrowser.total` unchanged. Verify the test passes.

## 3. UI primitives for host state (D6)

- [x] 3.1 Write failing tests. A runtime-loaded fixture plugin built with the SDK preset:
  - renders `ui:action-list` inside an open host menu, where `ui:use-action-list-menu` reports it open and activating an item closes the menu;
  - sees `ui:use-is-mobile` return `true` in a phone viewport;
  - renders `ui:gate-slot` from the host module.

  Verify the tests fail.
- [x] 3.2 Add the `ui:use-is-mobile`, `ui:use-action-list-menu`, `ui:gate-slot`, `ui:breadcrumb-slot`, `ui:agent-metric-slot` and `ui:aggregate-gate-state` keys and contracts to `shared/src/dashboard-plugin/ui-primitives.ts`, and register them at dashboard startup. Bump `PLUGIN_HOST_API_VERSION` minor and regenerate `host-api-surface.json`. Run `doubt-driven-review` on the new primitives first. Verify the 3.1 tests and the surface-snapshot gate pass.
- [x] 3.3 Switch both plugins to primitives: `ActionList`, `AgentCardShell`, `Dialog`, `StatusPill`, `MinimalChatView`, `useMobile`, `ActionListMenuContext` and the extension-UI slots. Keep direct `client-utils` imports only for stateless helpers, and document the remaining dependency in each `package.json`. Verify the plugin suites pass and an SDK build of each plugin passes the singleton guard.
- [ ] 3.4 Update the `AGENTS.md` rows, and the primitive list in `docs/` via DocScribe. Verify the doc list matches `UI_PRIMITIVE_KEYS`.
- [x] 3.5 Test (test-plan #E18), level L1, harness exemplar `packages/client/src/__tests__/main-primitive-registrations.test.ts`. Triple: dashboard startup registrations · registry read · six new keys registered; `ui:use-is-mobile` returns the host `MobileProvider` value. Verify the test passes.
- [x] 3.6 Test (test-plan #E19), level L1, harness exemplar `packages/dashboard-plugin-runtime/src/__tests__/vite-plugin.test.ts`. Triple: fixture importing `client-utils/useMobile`; both real plugins after 3.3 · SDK preset build · fixture fails naming `useMobile`, both plugins build. Verify the test passes.
- [x] 3.7 Test (test-plan #F4), level L3, harness exemplar `tests/e2e/runtime-plugin-app.spec.ts`. Triple: runtime-delivered trusted flows plugin · open the session-card action menu and activate a flows item · list renders in menu mode, host menu closed after activation. Verify the test passes.
- [x] 3.8 Test (test-plan #F5), level L3, harness exemplar `tests/e2e/runtime-plugin-app.spec.ts`. Triple: runtime-delivered trusted flows plugin, viewport 390×844 · open the flow dashboard · mobile layout testid present, desktop testid absent. Verify the test passes.

## 4. Dead flows protocol (D8)

- [x] 4.1 Delete `architect_prompt_response` from:
  - `shared/src/protocol.ts`, `shared/src/browser-protocol.ts`, `shared/src/ws-message-tiers.ts`;
  - `server/src/pairing/browser-gateway.ts`, `server/src/identity/ws-message-scope.ts`, `server/src/browser-handlers/acp-guard.ts`, `server/src/acp-bridge/server-requests.ts`;
  - `mcp-server-plugin/src/server/tools.denylist.ts:151`.

  Then run the bus-client `codegen`, and update `server/src/__tests__/acp-pi-only-guards.test.ts`. Verify type-check passes, and so do the ws-message-tiers bijection test, the mcp generated-freshness test and the bus-client and server suites.
- [x] 4.2 Delete the `Architect*` types, `FlowRecentTool` and `FlowDetailEntry` from `shared/src/types.ts`, and define the latter two in `flows-plugin/src/types.ts`. Verify type-check and `no-flow-references-in-shell.test.ts` pass.
- [x] 4.3 Extend the subagents boundary check to flag tool-name comparisons or tool-name tables keyed `Agent`/`AgentControl`, and the identifier `deferredSubagentFrames`, and add a planted-violation test. Verify the check passes on the tree and fails on the planted violation.
- [ ] 4.4 Update the `AGENTS.md` rows for every file touched in 4.1–4.3, and remove `architect_prompt_response` from `docs/security/websocket-and-bridge.md` via DocScribe. Verify `grep -r architect_prompt_response docs packages --include=*.md` returns nothing outside archived changes.
- [x] 4.5 Test (test-plan #E15), level L1, harness exemplar `scripts/__tests__/check-subagent-boundary.test.mjs`. Triple: planted `toolName === "Agent"` in `packages/shared/src/x.ts`; UI label in `AgentSelect.tsx`; catalog row · subagents boundary check · planted line fails with file:line, the others pass. Verify the test passes.
- [x] 4.6 Test (test-plan #E16), level L1, harness exemplar `packages/server/src/identity/__tests__/ws-message-tiers.test.ts`. Triple: tree after 4.1 · tier bijection, bus-client verb freshness, mcp generated-freshness · all pass, `architect_prompt_response` absent from both unions and the tier map. Verify the test passes.
- [x] 4.7 Test (test-plan #X6), level L1, harness exemplar `scripts/__tests__/check-plugin-boundary.test.mjs`. Triple: both allowlists after 2.4/5.6 · both boundary checks · pass, no row targets either plugin, no STALE warning. Verify the test passes.

## 5. No repo dependency (D7)

- [x] 5.1 Add a fixture-plugin test-support module (reducer slice, finalizer, owned event type, tool claim) and a fixture plugin directory, and document both in their directory `AGENTS.md`. Verify the fixture smoke test passes.
- [x] 5.2 Move `event-reducer.subagent-stream.test.ts` and `subagents-stop-emit.test.ts` into `packages/subagents-plugin`. Repoint both `subagents-reducer-slice.ts` setup files and the remaining core tests at the fixture. Verify the client, server and subagents-plugin suites pass.
- [x] 5.3 Move `automation-plugin/src/__tests__/flows-run-finalizes-on-forwarded-completion.test.ts` into `packages/flows-plugin`, keeping an automation-side fixture test. Repoint `plugin-settings-consistency.test.tsx` at the fixture. Verify the automation, flows-plugin and client suites pass.
- [x] 5.4 Repoint the path-edge tests at the fixture plugin directory, or make them skip absent packages:
  - `blackhole-plugin/.../manifest-discoverability.test.ts`
  - `dashboard-plugin-runtime/.../manifest-replay-entry-types.test.ts`
  - `client/.../mdi-chunk-size.test.ts`
  - `server/.../plugin-event-seam.test.ts`
  - `server/.../plugin-lane-handler-verdicts.test.ts`
  - `client/.../i18n-dock-completeness.test.ts`

  Then re-point the 13 `packages/kb/eval/golden.*.json` rows. Verify each suite passes, and `tsx packages/kb/eval/run-fixtures.ts` reports no missing-path row.
- [x] 5.5 Make the root `vitest.config.ts` projects and the `mockups` path aliases (`mockups/tsconfig.json`, `mockups/mock-site.config.ts`) tolerate absent plugin packages, by deriving them from existing directories. Verify `npm test` and `npm run test:e2e:mock-site` (type-check step) pass in the removal tree.
- [x] 5.6 Delete the 5 `integration-keep` rows for both plugins from `scripts/plugin-boundary-allowlist.json`. Verify `npm run check:plugin-boundary` passes.
- [x] 5.7 Add `scripts/make-removal-tree.mjs`. In a temp copy it removes both packages, drops their `client/package.json` dependencies and `bundledPlugins` entries, regenerates the plugin registry, and refreshes `pnpm-lock.yaml` (`pnpm install --lockfile-only`). Add a CI job that runs `pnpm install`, type-check, build, the completeness gates and the unit suites in that tree. Document the script in `scripts/AGENTS.md`. Verify the job passes.
- [ ] 5.8 Test (test-plan #X1), level ci, harness exemplar `.github/workflows/ci.yml`. Triple: packages removed by `make-removal-tree.mjs` · CI job: frozen install, type-check, build, completeness gates, unit suites · every step exits 0. Verify the test passes.

## 6. Runtime-delivery proof (D9, D11)

- [x] 6.1 Give both manifests `clientBundle`, `clientStyles` (if needed) and `hostApi` (caret of the current `PLUGIN_HOST_API_VERSION`), built with the SDK preset. Verify `npm pack` of each contains `dist/client/` and the SDK singleton guard passes.
- [ ] 6.2 Harness runtime lane. Follow the trust setup in the existing runtime-plugin E2E specs under `tests/e2e/`. Build the harness from the removal tree, install both plugin tarballs as `pi-package` plugins, and grant server trust plus client pins through the trust endpoints. Verify the flows and subagents E2E specs pass in this lane, with `source: "pi-package"` reported for both. OPEN: runtime lane (both pinned) fails `subagent-live-timeline` F3 reload test and `subagent-windowed-replay-carry` #F4 (pass on default harness); `background-subagents` #F13 fails on both (pre-existing).
- [x] 6.3 Add the absent-plugin smoke spec: open a transcript with `Agent`/`flow_*` activity; the generic rows settle; there is no error card and no console error. Verify it passes in the removal-tree harness with neither plugin installed.
- [x] 6.4 Add E2E checks:
  - untrusted state: refusal reason shown, rows generic, no groups written;
  - trust activation without a page reload: claims render;
  - groups apply after the next restart.

  Verify they pass.
- [x] 6.5 Write failing tests, then implement the dashboard-initiated re-pin. A local `operate` update of a pinned plugin re-pins and keeps server trust. A terminal update, a remote caller and a never-pinned plugin do not re-pin. Run `security-hardening` on the trust-writer path. Verify the plugin-runtime-client-loading re-pin scenarios pass as tests.
- [ ] 6.6 Document the operator steps (install, trust, pin, update, re-pin) and the absent-plugin behaviour in `docs/` and `README.md`, with docs via DocScribe, and update the `AGENTS.md` rows for the touched files. Verify the steps reproduce on a clean removal-tree harness.
- [x] 6.7 Test (test-plan #E17), level L1, harness exemplar `packages/server/src/__tests__/plugin-trust-store.test.ts`. Triple: pinned + server-trusted plugin; callers local+`packages.write` / terminal / remote / local never-pinned · update completes · re-pin with `server:true` kept, one `plugins_changed`, 12-hex log / `pin-mismatch` / `pin-mismatch` / no pin; in case 1 every other `auth` key byte-identical and no entry added. Verify the test passes.
- [ ] 6.8 Test (test-plan #F1), level L3, harness exemplar `tests/e2e/runtime-plugin-app.spec.ts`. Triple: removal-tree harness, both tarballs installed and trusted · flows + subagents E2E specs · all pass, both `source: "pi-package"` and `client.delivery: "runtime"`. Verify the test passes. OPEN: runtime lane (both pinned) fails `subagent-live-timeline` F3 reload test and `subagent-windowed-replay-carry` #F4 (pass on default harness); `background-subagents` #F13 fails on both (pre-existing).
- [x] 6.9 Test (test-plan #F2), level L3, harness exemplar `tests/e2e/runtime-plugin-app.spec.ts`. Triple: subagents installed, not trusted, session runs `Agent` · page load + call · generic row `Agent`, refusal reason shown, `custom-event-groups.json` unchanged. Verify the test passes. Green via `scripts/e2e-plugin-lane.sh runtime plugin-lane-runtime` (both plugins pinned).
- [x] 6.10 Test (test-plan #F3), level L3, harness exemplar `tests/e2e/runtime-plugin-app.spec.ts`. Triple: untrusted subagents, open session · grant server trust + pin · claims render after `plugins_changed` with no navigation; groups only after a server restart. Verify the test passes.
- [x] 6.11 Test (test-plan #F6), level L3, harness exemplar `tests/e2e/flows-plugin-toggle-hidden.spec.ts`. Triple: removal-tree harness, no plugins, transcript with `Agent`/`AgentControl`/`flow_run`/`flow_write` + events · open session · rows settle, 0 error cards, 0 console errors, 0 failed requests, no FLOWS subcard. Verify the test passes.
- [x] 6.12 Test (test-plan #F7), level L3, harness exemplar `tests/e2e/flows-plugin-toggle-hidden.spec.ts`. Triple: same harness, `flow-event` entries, matching user group visible then hidden · open + toggle · generic fallback entries when visible, none when hidden. Verify the test passes.
- [x] 6.13 Test (test-plan #F8), level L3, harness exemplar `tests/e2e/runtime-plugin-app.spec.ts`. Triple: trusted runtime subagents plugin, v+1 tarball · update from the package view as local operator · still admitted, no `pin-mismatch`, claims render. Verify the test passes. Green via `scripts/e2e-plugin-lane.sh runtime plugin-lane-runtime` (both plugins pinned).
- [x] 6.14 Test (test-plan #X2), level L3, harness exemplar `tests/e2e/runtime-plugin-app.spec.ts`. Triple: trusted runtime plugin replaced on disk by v+1 outside the dashboard · status read / refresh · `pin-mismatch`, "Trust this version" offered, `Agent` rows generic. Verify the test passes. Green via `scripts/e2e-plugin-lane.sh runtime plugin-lane-runtime` (both plugins pinned).

- [x] 6.16 (D12) Write failing tests, then layer runtime plugin CSS: `clientStylesTemplate` imports utilities with `layer(plugin-utilities)`; `client/src/index.css` declares `@layer plugin-utilities, theme, base, components, utilities;` first; bump `PLUGIN_HOST_API_VERSION` minor and both plugins' `hostApi`. Verify the preset test (test-plan #E22), the host layer-order test (#E23) and the runtime-lane sidebar check (#F9) pass.
- [ ] 6.17 (D13) Write a failing test, then re-fold on late reducers: the runtime loader's registered event carries `reducerIds` (plugins whose entry exports `sessionEventReducer`/`toolRowFinalizers`); `App.tsx` runs `handleRefreshChat` for every subscribed session when it is non-empty. Verify test-plan #E24 passes, and #F1's `subagent-live-timeline` reload and `subagent-windowed-replay-carry` #F4 pass in the runtime lane.
- [ ] 6.15 Manual check (test-plan: manual-only, #M1): follow the operator docs on a clean machine (install, trust, pin, update) and confirm the steps are complete.

## 7. Relocation (D10)

- [ ] 7.1 Go/no-go: confirm the runtime lane has been green on two consecutive CI runs, then run `doubt-driven-review` on the relocation plan. Verify by recording both results in `design.md` › Migration Plan.
- [ ] 7.2 `git subtree split` `packages/flows-plugin` into `../pi-flows/dashboard-plugin/`, and `packages/subagents-plugin` into `../pi-dashboard-subagents/dashboard-plugin/`. Put the manifest in each producer's root `package.json`, with every entry path prefixed `./dashboard-plugin/`, ids `flows` / `subagents` unchanged, and subagents' self-referential `requires` entry dropped. Add `files`, and keep the bridge out of `pi.extensions`. Verify each producer's tests pass against the published host packages, and that a packed producer installed as a `pi-package` is discovered with its client admitted after trust.
- [ ] 7.3 Compare every REMOVED and MODIFIED requirement in this change's deltas with its live spec text, and fail on drift. Then copy those requirements into `<producer>/openspec/specs/<capability>/spec.md`, and move the `subagent-multi-run-liveness` draft. Verify `openspec validate --specs` passes in both producer repos, and `openspec validate externalize-flows-and-subagents --strict` passes here.
- [ ] 7.4 Remove both packages and every reference listed in design.md › Context:
  - `client/package.json`, `pnpm-lock.yaml`;
  - `bundledPlugins`, `knip.json`;
  - the baselines and lint scripts, `scripts/__tests__/*`;
  - `docker/Dockerfile`, `docker/fixtures/sample-git/.pi/flows/**`.

  Bake the published producers into the docker image through `ARG PI_FLOWS_VERSION` and a new `ARG PI_DASHBOARD_SUBAGENTS_VERSION` (documented in `docker/.env.example`). Verify the full unit suite, the build and both E2E lanes pass on the real tree.
- [ ] 7.5 Update the recommended-extensions catalog entries, and add the What's New and CHANGELOG `[Unreleased]` entries marking the distribution change as BREAKING. Verify both render in the Add-ons hub.
- [ ] 7.6 Update the `AGENTS.md` rows and `docs/architecture.md` via DocScribe to say flows and subagents ship from their producers. Verify `kb_search "flows-plugin"` returns no in-repo package path.
- [ ] 7.7 Test (test-plan #X3), level ci, harness exemplar `.github/workflows/ci.yml`. Triple: a live requirement named by a REMOVED delta edited after planning · 7.3 drift check · exits non-zero naming capability + requirement. Verify the test passes.
- [ ] 7.8 Test (test-plan #X4), level L3, harness exemplar `tests/e2e/runtime-plugin-app.spec.ts`. Triple: packed producer with root manifest and `./dashboard-plugin/` paths · `pi install` + trust · discovered as `pi-package`, client admitted, a claim renders. Verify the test passes.
- [ ] 7.9 Test (test-plan #X5), level electron, harness exemplar `packages/electron/scripts/assert-bundled-plugins-complete.mjs`. Triple: tree after 7.4 · `npm run electron:bundle-server` · `resources/plugins/` holds neither plugin, completeness gate passes. Verify the test passes.

## 8. Integration check

- [ ] 8.1 Run `review-code` on the full diff and the `code-quality` changed-files pass. Verify there are no new Biome errors.
- [ ] 8.2 Run the full `npm test`, `npm run build` and both E2E lanes on one commit. Verify all are green.

## Workflow follow-up

- Archive the change after review; producer-repo follow-up changes own further plugin work.
