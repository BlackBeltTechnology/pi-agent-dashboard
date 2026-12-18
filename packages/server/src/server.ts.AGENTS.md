

Wires `packageManagerWrapper.setQueueListener` → `package_queue_state` broadcast and `setDrainedListener` → `package_queue_drained`; `package_reload_settled` typed (`PackageReloadSettledMessage`); `package_operation_complete` carries `cancelled`/`code`, no `sessionsReloaded`; `PiCoreUpdater` gets `launchSource`; runtime-update `exclusive` passes a label. See change: rework-addons-browse-tab (4.2).
Package queue: no auto drain reload; `setReloadSessions` (fan-out) + `setRespawnSessions` (pi-core `respawnForRuntimeSwap`) only run via `answerReload`; `PiCoreUpdater` no longer gets `onAllComplete`. See change: addons-queue-strip-and-result-banners.

**Reload fan-out (fix-reload-during-run):** `reloadConnectedSessions(trigger)` uses `classifyReload` → `{reloadedSessions, deferredSessions}` fire-and-forget; pi-core `setRespawnSessions` dispatches `kind:"swap"` per registry session (respawned + deferred ids → skip set); extension guard `reload(sid, onTerminal)`; plugin `sendToSession` + REST prompt route `/reload` text via `routeReloadPrompt`; triggers `resources`, `radius-mcp`, `pi-core`, `package`. See change: fix-reload-during-run.
