

Wires `packageManagerWrapper.setQueueListener` → `package_queue_state` broadcast and `setDrainedListener` → `package_queue_drained`; `package_reload_settled` typed (`PackageReloadSettledMessage`); `package_operation_complete` carries `cancelled`/`code`, no `sessionsReloaded`; `PiCoreUpdater` gets `launchSource`; runtime-update `exclusive` passes a label. See change: rework-addons-browse-tab (4.2).
Package queue: no auto drain reload; `setReloadSessions` (fan-out) + `setRespawnSessions` (pi-core `respawnForRuntimeSwap`) only run via `answerReload`; `PiCoreUpdater` no longer gets `onAllComplete`. See change: addons-queue-strip-and-result-banners.

Alias seam wiring: `createAliasProviderRegistry({onFirstRegister: piDefaultRemirror.seed})`, host-sets `model.aliases` facade; per-plugin deps `registerAliasProvider` + `providersFile: gateProvidersFile(packageName, createProvidersFileService())`. Early `seed()` kept (no provider ⇒ unchanged). See change: extract-roles-from-core (tasks 2.3, 2.7).

Installs the alias facade for core consumers: `setModelAliases(aliasProviders.facade)` next to publishing `model.aliases`. See change: extract-roles-from-core (P4).

P5: early `piDefaultRemirror.seed()` removed; `createAliasProviderRegistry({onFirstRegister: seedOnFirstAtProvider(piDefaultRemirror)})` seeds on the first `@` provider only. See change: extract-roles-from-core (D4, task 5.2).

**Reload fan-out (fix-reload-during-run):** `reloadConnectedSessions(trigger)` uses `classifyReload` → `{reloadedSessions, deferredSessions}` fire-and-forget; pi-core `setRespawnSessions` dispatches `kind:"swap"` per registry session (respawned + deferred ids → skip set); extension guard `reload(sid, onTerminal)`; plugin `sendToSession` + REST prompt route `/reload` text via `routeReloadPrompt`; triggers `resources`, `radius-mcp`, `pi-core`, `package`. See change: fix-reload-during-run.

`@fastify/static` 11 serves no dotfiles (the miss goes to the not-found handler: SPA shell in production); a dotted folder above the client build is fine. See change: upgrade-server-libs.
