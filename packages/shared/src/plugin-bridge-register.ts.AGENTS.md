# plugin-bridge-register.ts — index

Dual-write contract. `registerPluginBridge` writes BOTH `dashboardPluginBridges["dashboard-<id>"]` AND `packages[]` + `_dashboardManagedPackages` ownership map. pi-coding-agent reads only `packages[]`; legacy key kept for forward compat. New exports: `ensurePackageEntry`, `removePackageEntry`, `reconcilePluginBridgePackages` (one-shot at server start, replays manifests + drops dangling managed entries, atomic write), `classifyBridgeSource(settings, id)` (returns load source for `/api/health`), `listManagedPackageOwnership(settings)`. Env `PI_DASHBOARD_DISABLE_PLUGIN_BRIDGE_PACKAGES_WRITE=1` skips `packages[]` write (legacy key still written). See change: fix-pi-flows-end-to-end.

Adds `syncPluginBridges(plugins{pluginId,bridgePath,enabled}, opts)`: deregisters disabled bridges, registers enabled ones. Server boot passes `resolvePluginEnabled(cfg, manifest.defaultEnabled)`. See change: add-plugin-bridge-contributions.

Path mismatch: `registerPluginBridge` takes over (booting server owns the key; one server per HOME), even when the old path is on disk. Never returns `conflict`. Escape hatch leaves `packages[]` + ownership untouched; next normal boot swaps the stale owned entry.

`reconcilePluginBridgePackages` skips a bridge whose file is missing: warns, summary action `"missing"`, no write.

## missing-bridges (warn-missing-plugin-bridges)

`findMissingPluginBridges(settings)`: managed bridge, file exists, absent from `packages[]` → `{pluginId,path}[]`; `[]` under `PI_DASHBOARD_DISABLE_PLUGIN_BRIDGE_PACKAGES_WRITE=1`. `restoreMissingPluginBridges(settings)` → new settings + `restored`; pure, caller writes. Writers use `updatePiSettingsSync`; unreadable settings.json = nothing written, `registerPluginBridge` returns `{type:"unreadable"}`. See change: preserve-settings-file-identity.
