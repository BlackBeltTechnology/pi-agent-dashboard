# DOX — packages/dashboard-plugin-runtime/src

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `__tests__/alias-provider-seam.test.ts` | Server alias seam: A13/B1 (one provider per prefix, refusal log names both, same-plugin reload), B2… → see `alias-provider-seam.test.ts.AGENTS.md` |
| `__tests__/alias-registry.test.tsx` | Browser alias registry: registry halves of A15 / C5 / C8 (no provider → `[]` + tab hidden… → see `alias-registry.test.tsx.AGENTS.md` |
| `__tests__/app-bar-chip.test.tsx` | `AppBarChip` contract: name, tooltip, hidden dot/count, recipe, ref + ARIA (#E6). See change: add-app-bar-status-slot. |
| `__tests__/app-bar-status-slot.test.tsx` | `AppBarStatusSlot`: order, empty output, registry claims only, plugin context, error isolation (#E3, #E4, #X1). See change: add-app-bar-status-slot. |
| `__tests__/app-mount.budget.test.ts` | Budget lane. #P4 `/plugin-assets` p95 ≤ 10 ms over 200 warm requests (10 plugins × 50 files). Spec `plugin-runtime-client-loading`. See change: migrate-budget-assertions |
| `__tests__/ComposerDockRow.test.tsx` | Row primitive: 32 px, truncation + tooltip, enforced action target classes, elapsed advances, no timer… → see `__tests__/ComposerDockRow.test.tsx.AGENTS.md` |
| `__tests__/helpers/plugin-assets-harness.ts` | `mkPlugin(repo,id,files)` plugin fixture writer; `bootAssets(repo,trust,withRegistry)` boots `/plugin-assets`… → see `__tests__/helpers/plugin-assets-harness.ts.AGENTS.md` |
| `__tests__/home-verb-registry.test.ts` | Task 6.5 hardening: a plugin handler for a core home verb (`HOME_FRAME_VERBS` minus `applyRolePreset`) is… → see `__tests__/home-verb-registry.test.ts.AGENTS.md` |
| `__tests__/folder-menu-home-page.test.ts` | `homePage` bound to the contributing plugin's own folder page; spoofed payload id ignored (#E34). See change: redesign-kb-folder-page-and-stale-resolver. |
| `__tests__/folder-settings-page-claims.test.ts` | Registry generation (label/description/icon/badge) + hash edits for `folder-settings-page`. See change: redesign-kb-folder-page-and-stale-resolver. |
| `__tests__/manifest-validator-app-bar-status.test.ts` | Validator rejects `predicate`/`shouldRender` on `app-bar-status` (#E2). See change: add-app-bar-status-slot. |
| `__tests__/manifest-validator-folder-settings-page.test.ts` | `folder-settings-page` claim validation: label, one-per-plugin, icon/description/badge (#E29). See change: redesign-kb-folder-page-and-stale-resolver. |
| `__tests__/manifest-replay-entry-types.test.ts` | Manifest `replayEntryTypes`: declared/hidden sets, lenient malformed values, core-reserved `dashboard.*` rejected (#E32). See change: update-flows-plugin, add-btw-side-thread. |
| `__tests__/manifest-validator-emits.test.ts` | Manifest `emits` validation rows SE22/SE23/SE43. See change: harden-git-terminal-plugin-boundaries (D16). |
| `__tests__/providers-file-service.test.ts` | `providersFile.update`: B31 (non-owned key change / new key refused, bytes unchanged; `providers`… → see `providers-file-service.test.ts.AGENTS.md` |
| `__tests__/RoleRef.c14-parity.test.tsx` | test-plan #C14 (task 1.15), verify-only: shared `RoleRef` for `@fast` → C14 properties + `assertGolden` vs… → see `__tests__/RoleRef.c14-parity.test.tsx.AGENTS.md` |
| `__tests__/settings-draft-save-label.test.ts` | `saveLabel` on the single dirty source; `addon/<id>` page filing (#E32). See change: redesign-kb-folder-page-and-stale-resolver. |
| `__tests__/settings-overflow-menu.test.tsx` | Overflow menu keyboard, `SettingsGroup` header modes, help tip, item icon. See change: redesign-kb-folder-page-and-stale-resolver. |
| `__tests__/shell-toast-and-folder-page-slot.test.tsx` | `useShellToast` no-op/host; `folder-settings-page` slot consumers. See change: redesign-kb-folder-page-and-stale-resolver. |
| `__tests__/manifest-validator-tool-renderer-fields.test.ts` | `tool-renderer` claim fields `expandWhileRunning` (boolean) / `resultPending` (string): carried through,… → see `__tests__/manifest-validator-tool-renderer-fields.test.ts.AGENTS.md` |
| `__tests__/secure-context.test.ts` | Tests for `secure-context.ts` (E1–E7). See change: audit-plugin-bundles-non-secure-context. |
| `__tests__/session-event-reducers.test.ts` | Slice/finalizer registry: exact + prefix match, replace-per-plugin, enabled-set filter (inactive until set),… → see `__tests__/session-event-reducers.test.ts.AGENTS.md` |
| `__tests__/session-events-store.test.ts` | E16–E19: append + one notify, assistant `message_end` collapses superseded text snapshots (single + batch), empty batch keeps ref, clear after collapse. See change: bound-client-session-memory. |
| `__tests__/ui-primitive-model-selector-alias.test.tsx` | C33 (4.29): plugin-rendered `ui:model-selector` (real shell `ModelSelector`, test-only edge) follows a… → see `__tests__/ui-primitive-model-selector-alias.test.tsx.AGENTS.md` |
| `alias-registry.ts` | Browser alias registry (D3), module-level. `registerAliasProvider(pluginId… → see `alias-registry.ts.AGENTS.md` |
| `AppBarChip.tsx` | `AppBarChip` button for the `app-bar-status` slot + `AppBarChipProps`, `AppBarChipTone` (`neutral`/`active`/`attention`/`off`). Header icon-button recipe; `label` = accessible name + tooltip; dot and count `aria-hidden`; ref + native button props pass through. Public, host API 3.5.0. See change: add-app-bar-status-slot. |
| `dock-surface.ts` | Plugin dock-surface types (`DockSurfaceInput`, `DockSurfaceAction`, `DockSurfaceEnd`, `RequestDockSurface`,… → see `dock-surface.ts.AGENTS.md` |
| `header-icon-button.ts` | `HEADER_ICON_BTN` (28 px recipe), `HEADER_ICON_SIZE` (0.75 → 18 px), shared by the sidebar header and `AppBarChip`. Host-only export. See change: add-app-bar-status-slot. |
| `home-verb-registry.ts` | Home-frame verb handler registry (D10). `registerHomeVerbHandler(pluginId, {verb, tiers, validate… → see `home-verb-registry.ts.AGENTS.md` |
| `lazy-claim.tsx` | `lazyClaim(load, name)` — memoized `React.lazy` (keyed loader+name) bound by the generated registry for… → see `lazy-claim.tsx.AGENTS.md` |
| `ComposerDockRow.tsx` | Composer-dock Processes-lane row primitive. Exports `ComposerDockRow`, `ComposerDockRowProps` `{ icon, title,… → see `ComposerDockRow.tsx.AGENTS.md` |
| `RoleRef.tsx` | Shared `@role[:level]` display. Exports `RoleRef`, `RoleRefProps`, `RoleRefLabels`. → see `RoleRef.tsx.AGENTS.md` |
| `__tests__/ws-route-registry.test.ts` | Plugin WS route registry decision tables (test-plan #E1-#E3, spec plugin-ws-route): duplicate scope / nested… → see `__tests__/ws-route-registry.test.ts.AGENTS.md` |
| `dependency-graph.ts` | Pure plugin-activation dependency graph. Exports `GraphNode`, `Graph`, `buildGraph`, `transitiveDependents`,… → see `dependency-graph.ts.AGENTS.md` |
| `editor-pane-tab.tsx` | `editor-pane-tab` consumers + opener: `findEditorPaneTabClaim(registry,path)`, `useEditorPaneTabClaim`,… → see `editor-pane-tab.tsx.AGENTS.md` |
| `embedded-app-shell.tsx` | Root-exported, app-kit-free. `EmbeddedAppShell` `{fetch, wsUrl, encodeFolder, decodeFolder, returnTarget}` +… → see `embedded-app-shell.tsx.AGENTS.md` |
| `embedded-app.tsx` | `<EmbeddedApp app basePath folderParam? standaloneUrl? onBack pluginContext?>` via subpath `./embedded-app`… → see `embedded-app.tsx.AGENTS.md` |
| `index.ts` | Runtime barrel. Now also exports `getSessionEvents` (was internal) → see `index.ts.AGENTS.md` |
| `public.ts` | Versioned PUBLIC host API (import-mapped in Phase 5; snapshot `host-api-surface.json`). → see `public.ts.AGENTS.md` |
| `host.ts` | HOST-ONLY surface (`./host`): every `*Slot` consumer except `AutomationActionEditorSlot`,… → see… → see `host.ts.AGENTS.md` |
| `safe-navigation.tsx` | SDK navigation chokepoints over shared `classifyUrl`: `SafeLink` (blocked → inert `<span>`, external →… → see `safe-navigation.tsx.AGENTS.md` |
| `sdk.ts` | `./sdk`: bundled pure helpers. `encodeFolderPath`, `decodeFolderPath`, `folderRouteHref(cwd, suffix)`,… → see `sdk.ts.AGENTS.md` |
| `__tests__/runtime-surface-split.test.ts` | Checker-based export-set tests: public ∩ host = ∅, root = public ∪ host, `__reset*` only in test-support, deprecated diagnostic 6385 on root host re-exports, `./context` same module (#E23, #E24). |
| `__tests__/sdk.test.ts` | `./sdk` codec round-trip, `folderRouteHref`, no version exports, no react import (#E25 sdk half). |
| `__tests__/host-api-gate.test.ts` | Host API gate: `evaluateHostApi` decision table + discovery/status integration by source (#E28). → see `__tests__/host-api-gate.test.ts.AGENTS.md` |
| `__tests__/client-environment.test.tsx` | `useClientEnvironment`: outside provider / provider without host hook → browser + unknown locality; host hook result returned as-is. See change: add-electron-local-agent-browser. |
| `folder-menu-contributions.tsx` | Folder-actions-menu contribution registry — the sibling bridge from a pill-grid slot section to the folder… → see `folder-menu-contributions.tsx.AGENTS.md` |
| `intent-renderer.tsx` | Shell-side React component. Walks `IntentNode` tree, resolves `primitive` name via `useUiPrimitiveOrNull`,… → see `intent-renderer.tsx.AGENTS.md` |
| `intent-store.ts` | Client store for `plugin_intents` broadcasts. Exports `IntentKey`, `keyToString`, `IntentStoreEntry`,… → see `intent-store.ts.AGENTS.md` |
| `manifest-validator.ts` | Hand-rolled manifest validator. Throws `ManifestValidationError` with `pluginId` + `reason`. No Zod dep. → see `manifest-validator.ts.AGENTS.md` |
| `manifest-validator.ts` | Hand-rolled manifest validator. Throws `ManifestValidationError` with `pluginId` + `reason`. No Zod dep. → see `manifest-validator.ts.AGENTS.md` |
| `oauth-flow-client.ts` | `createOAuthFlowClient(fetch?)` / `oauthFlowClient` — `status(flowId)` / `input(flowId,value)` /… → see `oauth-flow-client.ts.AGENTS.md` |
| `plugin-action-bridge.ts` | Client→server `plugin_action` bridge. Exports `PluginActionMessage`, `setSender(sender)` (called by… → see `plugin-action-bridge.ts.AGENTS.md` |
| `plugin-context.tsx` | `PluginContextProvider`, `CurrentPluginLayer`, `useCurrentPluginId()` (plugin identity for registration APIs;… → see `plugin-context.tsx.AGENTS.md` |
| `prompt-component-registry.ts` | PromptBus component registry. Built-in types `generic-dialog` (inline) + `architect-prompt` (widget-bar). → see `prompt-component-registry.ts.AGENTS.md` |
| `secure-context.ts` | `randomUuid()` / `copyText()` — non-secure-context safe (v4 from `getRandomValues`; textarea+`execCommand`… → see `secure-context.ts.AGENTS.md` |
| `session-data-store.ts` | Per-session client-side data store. Exports `subscribeSessionDataKey(key, cb)` — all-sessions-for-a-key subscription. Reset cleanup teardown. See change: add-flows-subcard. |
| `session-event-reducers.ts` | Plugin contributions to the pure session event reducer: types `SessionEventReducerSlice` (`eventTypes`… → see `session-event-reducers.ts.AGENTS.md` |
| `session-events-store.ts` | Module-level per-session `DashboardEvent` side-channel store for plugins. → see `session-events-store.ts.AGENTS.md` |
| `settings-fields.tsx` | Shared settings field family for core + plugin settings. Exports `FieldShell`, `NumberField`, `SelectField`,… → see `settings-fields.tsx.AGENTS.md` |
| `settings-menu-parts.tsx` | Kit parts with keyboard/pointer behaviour. `SettingsHelpTip({label,children,align?})` ("?" tip:… → see `settings-menu-parts.tsx.AGENTS.md` |
| `slot-claims-invalidation.ts` | Slot-claims invalidation store (design D3) — the re-render nudge for gates whose signal arrives after first… → see `slot-claims-invalidation.ts.AGENTS.md` |
| `settings-draft-context.tsx` | Settings draft registry. `SettingsDraftProvider` + `useSettingsDraftSource({id,page,isDirty,commit,reset})`. → see `settings-draft-context.tsx.AGENTS.md` |
| `shell-sessions-context.tsx` | React context exposing shell's `ReadonlyMap<string,DashboardSession>` to plugin claims. → see `shell-sessions-context.tsx.AGENTS.md` |
| `slot-consumers.tsx` | One component per slot id: `SidebarFolderSectionSlot`, `SessionCardBadgeSlot`, `SessionCardActionBarSlot`,… → see `slot-consumers.tsx.AGENTS.md` |
| `SlotPill.tsx` | Shared single-concern directory-card slot pill. Exports `SlotPill`, `SlotPillProps`, `SlotAccent`,… → see `SlotPill.tsx.AGENTS.md` |
| `folder-project.ts` | Client folder-project cache. `useFolderProject`, `getFolderProject`, `invalidateFolderProject`,… → see `folder-project.ts.AGENTS.md` |
| `slot-error-boundary.tsx` | Per-claim React error boundary. Logs `[slot-error-boundary] Plugin "<id>" slot "<slot>" threw:` + renders nothing for failing claim without suppressing siblings. |
| `slot-registry.ts` | `createSlotRegistry()` — typed `Map<SlotId, ClaimEntry[]>` pre-sorted by `(priority, pluginId)`. → see `slot-registry.ts.AGENTS.md` |
| `status-pill.ts` | Pure data, no React. `PILL_STATES` (`running|success|error|info|warn|muted`), `PillState` = alias of… → see `status-pill.ts.AGENTS.md` |
| `status-pill-view.tsx` | `StatusPillView({entry,label,status,testId?,pulse?})` + `StatusPillViewProps`. → see `status-pill-view.tsx.AGENTS.md` |
| `ui-primitive-context.tsx` | React context provider + lookup hooks for UI primitives. Exports `UiPrimitiveProvider`,… → see `ui-primitive-context.tsx.AGENTS.md` |
| `ui-primitive-registry.ts` | Runtime data structure for UI primitives. Exports `UiPrimitiveRegistry` (opaque, private `_impls` map),… → see `ui-primitive-registry.ts.AGENTS.md` |
| `version-range-syntax.ts` | `isValidVersionRange(range)`. Dependency-free semver range syntax check (`||`, `^ ~ < > =`, x-ranges,… → see `version-range-syntax.ts.AGENTS.md` |
| `worker-url.ts` | `trustedWorkerUrl(url)` for plugin Web Workers; host fills it with `registerWorkerUrlPolicy` at boot; refuses without a policy. See change: add-dictation-plugin. |
