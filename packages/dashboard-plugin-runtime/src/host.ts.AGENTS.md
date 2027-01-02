# host.ts — index

HOST-ONLY surface (`./host`): every `*Slot` consumer except `AutomationActionEditorSlot`, `createSlotRegistry` + registry selectors, providers, `publish*`/`clear*` stores, `setSender`, `intentStore`/`IntentRenderer`, `SlotErrorBoundary`, `use*ClaimsVersion`, `useSlotRegistry(OrNull)`, `PluginContextProvider`, `CurrentPluginLayer`, `getPluginConfig` (one-shot read for the WS handler), `initPluginConfigs`, `applyPluginConfigUpdate`, graph fns, `claimsToRouteDescriptors`, `EmbeddedAppShellProvider`/return-pill helpers. Consumed by `packages/client` and plugin TESTS; plugin prod code may not import it. 123 names (final counts: public 87 incl. version pair, host 123 incl. `getPluginConfig`, sdk 24). See change: decouple-plugins-from-core.

Phase 3A adds the session reducer registry (`registerSessionEventReducer`, `registerToolRowFinalizer`, `unregisterSessionReducers`, `findSessionEventReducer`, `findToolRowFinalizer`, `setSessionReducerEnabledSet`) plus `findFinalizerForEventType` (finalizer of the plugin owning an event type) and `listToolRowFinalizers` (every enabled finalizer, for `onTurnSettled`). `EMPTY_SUBAGENTS` removed. See change: move-subagents-to-plugin (9.1, 9.2). `__resetSessionReducersForTests` lives in `./test-support` (the `__reset*` rule). The root re-exports the new names as `@deprecated` like every host name. See change: decouple-plugins-from-core (tasks 4.2, 4.5).

`ComposerDockProcessGroupSlot` added to the host-only slot consumers (composer dock Processes lane). Not public API. See change: add-composer-dock (task 3.2).
- Exports `useDeclaredCardSections`, `useDeclaredToolCallCategories`, `PluginCardSectionSlot`, `DeclaredCardSection`, `DeclaredToolCallCategory`. See change: externalize-flows-and-subagents (phase 7).

Adds `FolderSettingsPageProvider`, `resolveSaveLabel`, `FolderSettingsPageSlot`, `FolderSettingsPageBadgeSlot`, `useFolderSettingsPages`, `resolveFolderMenuHomePages`, `useResolvedFolderMenuItems`, `ResolvedFolderMenuItem`. See change: redesign-kb-folder-page-and-stale-resolver.

Also exports the browser alias registry (`alias-registry.ts`: `registerAliasProvider`, `listAliases`, `resolveAlias`, `subscribeAliasRegistry`, hooks, `markClientPluginsLoaded`, …) and the home-verb handler registry (`home-verb-registry.ts`). Plugin-facing promotion to `public.ts` waits for the host-API minor bump when the first plugin provides (P3). See change: extract-roles-from-core.

P3: keeps only the host reads of the alias registry (`resolveAlias`, `listAliases`, hooks, `markClientPluginsLoaded`, …) and `getHomeVerbHandler`; plugin registration names moved to `public.ts` (host API 3.2.0). See change: extract-roles-from-core.

Exports `setAliasProviderEnabledSet`, `setHomeVerbEnabledSet` (root `index.ts` mirrors them). See change: extract-roles-from-core (P4).

Exports `AppBarStatusSlot`, `HEADER_ICON_BTN`, `HEADER_ICON_SIZE`. See change: add-app-bar-status-slot.

Exports `ComposerToolbarActionSlot`, `ComposerToolbarHost`, `ComposerKeyDispatch`, `registerWorkerUrlPolicy`. See change: add-dictation-plugin.
