# DOX — packages/client/src/components/resource

Files in this directory. One row per source file. See change: fold-oversized-agents-directories.

| File | Purpose |
|------|---------|
| `ScopedResourceGrid.tsx` | Single wiring for both resource entry points. Exports `ScopedResourceGrid`, `RESOURCE_PAGE_TYPE`, `ResourcePageId`, `isResourcePage`. Reads the scope PRESET off the matched route (`/folder/:cwd/settings/:page` → local+global with filter; else global with `◇ global` pill) and owns the `/pi-resource` file-view navigation, so `SettingsPanel` and `DirectorySettings` no longer hand-assemble the same props or keep rival page→type maps. Caller still owns the `usePiResources` fetch (folder nav counts share it). NOTE: two `ResourceType` unions exist in the repo — use `ResourceCardGrid`'s (`resources-api.ts` omits `agent`). See change: add-route-backed-overlay-dialogs. Optional `cwd` prop forwarded to `ResourceGridPanel` (folder surface only). See change: add-skill-atlas-screen. |
| `__tests__/ResourceTrustDialogPreselected.test.tsx` | #F4: pre-selected trust, lasting-effect text, Esc sends nothing. See change: mirror-dashboard-trust-to-pi. |
| `resource-tree.tsx` | Activation primitives reused by `ResourceCard`. Exports `ActivationToggle` (`role=switch`) +… → see `resource-tree.tsx.AGENTS.md` |
| `ResourceCard.tsx` | `ResourceCard` (grid card) + `ResourceRow` (Settings › Library list row: icon · name ⓘ package · description · switch, `data-testid="resource-row"`). See change: redesign-settings-ux-and-onboarding. |
| `ResourceCardGrid.tsx` | `layout="list"` renders one card of `ResourceRow`s (`resource-list`) with a full-width search and no scope/provenance chips — Settings › Library only; `grid` (default) is unchanged. See change: redesign-settings-ux-and-onboarding. |
| `ResourceGridPanel.tsx` | Loading/error/refresh chrome + `ResourceReloadBanner` around `ResourceCardGrid`. Exports `ResourceGridPanel`. → see `ResourceGridPanel.tsx.AGENTS.md` |
| `ResourceTrustDialog.tsx` | Project-trust dialog for a folder-scope toggle. Exports `ResourceTrustDialog`. → see `ResourceTrustDialog.tsx.AGENTS.md` |
