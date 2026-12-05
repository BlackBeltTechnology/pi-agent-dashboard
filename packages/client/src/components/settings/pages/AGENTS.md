# DOX — packages/client/src/components/settings/pages

Files in this directory. One row per source file. See change: redesign-settings-ux-and-onboarding.

| File | Purpose |
|------|---------|
| `AddOnsPage.tsx` | Extend › Add-ons: packages, plugin activation list, pi extensions; fallback body + `PluginNotFoundNotice` for `/settings/plugins/<unknown>`. |
| `AgentInstructionsPage.tsx` | Workspace › Agent instructions: `InstructionsPage` (full-bleed split editor). |
| `AppearancePage.tsx` | Workspace › Appearance: language + PWA app name (`dashboardName`). |
| `ChatPage.tsx` | Workspace › Chat: editor large-file limit + `DisplayPrefsSection`. |
| `DefaultModelPage.tsx` | Models › Default model & roles: Default model + thinking level callout (moved off Sessions). |
| `DeveloperPage.tsx` | System › Developer: dev toggles, diagnostics, runtime pickers, tools. |
| `DevicesPage.tsx` | Security & access › Devices: `TrustedNetworksSection`, pair-device link, paired devices, users. |
| `FolderAccessPage.tsx` | Security & access › Folder access: access prompts, grants, pi trust mirror, agent path gate. |
| `LibraryPage.tsx` | Extend › Library: Skills/Agents/Prompts/Terminal themes tabs `/settings/library/<tab>`. |
| `ListenInterfaceField.tsx` | Listen-interface field (`hasGuardConfig`, `bindHostToMode`, `ListenInterfaceField`) for the Server page. |
| `ModelProxyPage.tsx` | Models › Model proxy: `ModelProxySection` (`modelProxy`). |
| `OpenSpecPage.tsx` | Extend › OpenSpec: polling knobs, profile, workflow schema. |
| `OtherDashboardsPage.tsx` | System › Other dashboards: `ServersTab`. |
| `PiPage.tsx` | System › pi: version advisory, runtime status row, pi `settings.json` editor. |
| `ProviderSection.tsx` | OAuth provider block of the sign-in section (`ProviderSection`, `TestState`). |
| `ProvidersPage.tsx` | Models › Providers: `ProviderAuthSection`. |
| `RemoteAccessPage.tsx` | Security & access › Remote access: tunnel (+ watchdog), Gateway page, sign-in providers, allowed users, redirect base. |
| `SecretsPage.tsx` | Security & access › Secrets: Vault + sudo credential. |
| `SecurityOverviewPage.tsx` | Security & access › Overview: paths that skip sign-in, allowed hostnames, Trusted Types. |
| `ServerPage.tsx` | System › Server: ports, idle shutdown, heaps, memory limits, Restart section (`settings-restart-button`, `settings-restart-pending-dot`). |
| `ServersTab.tsx` | Known-servers section body for Other dashboards. |
| `ServicesPage.tsx` | Extend › Services: list + Runtimes tab (`/settings/services/runtimes`). |
| `SessionCardsPage.tsx` | Workspace › Session cards: `CardSectionsSection`. |
| `SessionsPage.tsx` | Workspace › Sessions: strategy, list, lifecycle, heap, worktrees, retry, push, focus. |
| `SessionsToggles.tsx` | `WorktreeAutoInitToggle`, `AutoNameSessionsToggle` (buffered draft sources, page `sessions`). |
| `addon-pages.ts` | Pure: `computeAddonSettingsPages` (Add-on settings A–Z, promoted Models pages, fixtures hidden, `BUILT_IN_HOME_PLUGINS` = roles, skill-atlas), `isTestFixturePlugin`. |
| `lazy-parts.tsx` | Lazy chunks: `ServicesPages`, `VaultSection`, `RuntimeUpdatesSection`, `ElectronRuntimeUpdates`. |
| `page-components.ts` | Page id → component map (`SETTINGS_PAGE_COMPONENTS`). |
| `page-context.tsx` | Page API: `useSettingsPage()`, `useConfigPage()` (config non-null), `PageActions` (header action portal), `useSettingsInvalid(id, reason)` (block Save), `SettingsPageProvider`. |
| `page-parts.tsx` | Legacy section parts kept for moved content: `Section`, `GatedGroup`, `HeapMbField`, `StoreHeapCouplingWarning`. New pages use `../kit`. |
| `page-tabs.tsx` | `PageTabs` route-backed tablist (Library, Services). |
| `registry.ts` | Page registry: `SETTINGS_GROUPS`, `SETTINGS_PAGES` (id, group, label, icon, ≤ 90 char sentence, `needsConfig`, `fullBleed`), `SETTINGS_PAGE_ALIASES`, `resolveSettingsRoute`, `settingsPath`, last page memory (`readLastSettingsPage`/`writeLastSettingsPage`, localStorage `dashboard:settings-last-page`, fault-safe), `LIBRARY_TABS`, `SERVICES_RUNTIMES_TAB`. Pure. |
