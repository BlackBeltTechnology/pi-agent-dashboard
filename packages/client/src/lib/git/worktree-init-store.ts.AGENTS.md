# worktree-init-store.ts — index

cwd-keyed client run store (`useSyncExternalStore`). Single source for the friendly feedback surfaces (folder-row chip, session-card sub-state, concurrent stack). `initStore` API: `startRun`/`markDone`/`markFailed`/`dismiss`/`seed(activeRuns)`/`getRun`/`getAllSnapshot`/`subscribe`. Fed by optimistic startRun, `subscribeInitByCwd` ws stream, boot `seed`. done flashes `DONE_FLASH_MS`(2s) then auto-collapses; failed sticky (no timer). Hooks `useInitRun(cwd)` + `useAllInitRuns()`. See change: friendlier-worktree-init.

A listed running run that fails (event, request result, reconnect snapshot) raises ONE error toast in `setFailed`. `resetForServerSwitch` drops all runs; `startRun`/`generation()` give the generation that `markFailed`/`reconcile` check. `runFolderName(cwd)` = last path segment. See change: centralize-notification-center (D7).
