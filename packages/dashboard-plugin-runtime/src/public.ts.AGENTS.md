# public.ts — index

Versioned PUBLIC host API (import-mapped in Phase 5; snapshot `host-api-surface.json`). Re-exports plugin-facing hooks/components/types per module + `PLUGIN_HOST_API_VERSION`, `satisfiesHostApi`. Removal = major bump, addition = minor (`scripts/host-api-surface.mjs`). Classification: every name a non-test plugin file imported from the root, plus the design-D6 list (settings kit, `usePlugin*`/`useSession*`, folder-menu + folder-project hooks, `openPluginTabRoute`, `sendPluginAction`, `registerPromptComponent`, `bumpSlotClaimsVersion`, `SlotPill`, `RoleRef`, `copyText`, `oauthFlowClient`, ui-primitive registry/context, `lazyClaim`). Unused-but-unsure names default to `host.ts` (promoting later is a minor bump, demoting a major). See change: decouple-plugins-from-core.

Phase 3A adds the TYPES `SessionEventReducerSlice` and `ToolRowFinalizer` (from `session-event-reducers.ts`) plus the `tool-renderer` claim fields `expandWhileRunning`/`resultPending` and `ToolRendererContext.send` to the snapshot; refreshed at 1.0.0 WITHOUT a version bump (1.0.0 unreleased, same as Phase 2B). See change: decouple-plugins-from-core (tasks 4.1, 4.2, 4.5).

Host API 1.1.0 adds `ComposerDockRow` + `ComposerDockRowProps` (public) and the `composer-dock-process-group` slot props / `ProcessGroupSummary` (sdk types); snapshot regenerated. See change: add-composer-dock (tasks 1.1, 1.2).

Exports the navigation chokepoints (`SafeLink`, `openExternalUrl`, `assignLocation`, `useSafeNavigation`, `classifyNavigationTarget`, `showLinkBlockedNotice`, `setLinkBlockedNoticeText` + types) — host API 1.2.0. See change: harden-client-sinks.

Host API 2.2.0 adds `PILL_STATES`, `PillState`, `StatusGlyphEntry` (`status-pill.ts`) and `StatusPillView`, `StatusPillViewProps` (`status-pill-view.tsx`). Claim fields `expandWhenComplete` + `startedAt` prop are additive. See change: add-agent-control-renderer (D2, D3, D4, D10).

Adds `useShellToast`, `ShellToast`, `ShellToastInput`, `SettingsHelpTip`, `SettingsOverflowMenu`, `SettingsOverflowMenuItem`. Host API 2.11.0. See change: redesign-kb-folder-page-and-stale-resolver.

Host API 3.2.0: plugin registration promoted from `./host` — `registerAliasProvider` / `unregisterAliasProvider` + `AliasEntry` / `BrowserAliasProvider` / `ProviderAliasAnswer`; `registerHomeVerbHandler` / `unregisterHomeVerbHandler` + `HomeVerbHandler` / `HomeVerbValidation` / `HomeVerbContext`. See change: extract-roles-from-core (P3).

Host API 3.3.0: `useClientEnvironment` + `ClientEnvironment` (shell environment detection for plugins). See change: add-electron-local-agent-browser.

Host API 3.5.0: `AppBarChip` + its types, core slot `app-bar-status`. See change: add-app-bar-status-slot.

Exports `trustedWorkerUrl`. See change: add-dictation-plugin.
