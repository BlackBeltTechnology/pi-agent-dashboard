# package-manager-wrapper.ts — index

Thin serialized adapter around pi's `DefaultPackageManager`. Exports `PackageManagerWrapper`, `OperationRequest`, `OperationResult`, `MoveRequest`, `ProgressEvent`, `translatePathSource`, `ModuleResolutionError`, `AlreadyAtDestinationError`, `InvalidMoveRequestError`, `UnsupportedSourceForDestinationError`, `PackageOperationBusyError`, `PackageEntry`. Wraps spawns in `SafePackageManager` (OS-aware adapter, registry-resolved executors) to fix Windows cmd flashes. Busy-lock single-flight; `run`/`move`/`listInstalled`/`checkUpdates`/`runExclusive`; per-cwd cached PM; session reload on success.


## reset-override-to-npm

Adds `reset(ResetRequest{source,publishedSource,scope,cwd?})` \u2192 `resetId`, and `InvalidResetRequestError`. `executeReset` mirrors `executeMove`: install `publishedSource` FIRST, then remove local `source` (same scope); install-fail leaves local intact + reports failure; remove-fail after install \u2192 `partialSuccess`. Emits one complete event `action:"reset"`, `moveId=resetId`. `PackageAction` union += `"reset"`. See change: reset-override-to-npm.

`createSafePackageManagerClass` exported (test seam). `spawnCaptureCommand` env overlay normalizes both sides' PATH key → caller PATH in any casing wins. See change: fix-windows-path-env-key-casing.

`loadPiPackageManager` resolves earendil only; on `ModuleResolutionError` the message leads with "pi-coding-agent is not installed" + `npm i -g @earendil-works/pi-coding-agent` hint (instance + `.resolution` kept). See change: drop-mariozechner-pi-fork.

## add-package-health-cleanup

Adds public `invalidateAllPackageManagers()` — clears `pmCache` + `pmPending`. Call after out-of-band `settings.json` rewrite so a later install/remove cannot write a stale `packages[]` back. See change: add-package-health-cleanup.

Adds `setLoadRequester(fn(operationId))`; private `complete(result)` emits `onComplete` THEN (success only, incl. move/reset partial success) calls the requester, not awaited — `package_operation_complete` never delayed. server.ts wires it to `PackageProviderLoader.requestRun({trigger:"package_operation",operationIds:[id]})`. See change: package-registered-provider-loading.

## rework-addons-browse-tab (server queue + drain reload)

Busy lock replaced by FIFO `PackageJobQueue` inside the wrapper: `run`/`move`/`reset` enqueue and return `{operationId, position, deduped?}` (dedupe on action+source+scope+cwd(+move dest)); `runExclusive(fn, {label, source?, key?, signal?})` is an exclusive job (never cancellable; only `key` joins, ref-counted; abort while queued drops the caller, last caller removes the job). `cancel(id)` → `{ok}` / `running` / `not_cancellable` / `not_found`; cancelled queued package job completes `{success:false, cancelled:true}`. `queueState()` → `{running, queued[]}`; `setQueueListener` fires on enqueue/start/finish/cancel. No `PackageOperationBusyError` thrown (class kept, deprecated). Move preflight runs at job start (`code:"already_at_destination"`). Logs `[package-queue] <event> id=… kind=… source=… position=…` for enqueue/start/finish/cancel/dedupe.
Reload: successful package job sets `reloadPending`; queue idle → ONE non-blocking `reloadSessions(skip)` (never awaited by queue; `setDrainedListener` gets the summary). `noteRespawned(ids)` records pi-core-swap respawns; cleared by a later successful package job; drain skips the rest. `executeOperation/Move/Reset` no longer reload. See change: rework-addons-browse-tab.
Runs (supersedes auto reload above): counted jobs = package jobs + `runExclusive(...,{counted:"pi-core",outcome})`. Run starts on first counted enqueue, continues/re-opens on later ones (withdraws offer), ends 1 s after no counted job (unref timer). Tracks total/succeeded/succeededActions/failed(newest 50)/failedCount; cancel + dropWaiter lower total; move/reset `partialSuccess` = failed. `queueState()` adds `run` + `reloadOffer`. No automatic reload: `reloadPending`/`maybeDrain` removed. Run end with success opens `reloadOffer{endId,packages,piCore}`; failure-only stays ended; all-cancelled closes. `answerReload(endId,reload)` → `{ok,dispatched}` | `{ok:false,code:stale|no_offer}`; copies `respawnedBySwap` at answer, `setRespawnSessions` respawn first, then `setReloadSessions` fan-out; `setDrainedListener` gets `{reloaded,deferred,failed,respawned}`. Logs `reload offer opened|withdrawn`, `run closed`. See change: addons-queue-strip-and-result-banners.

## fresh-settings-for-writes (fix-plugin-bridge-entry-loss)

`createFreshPackageManager(cwd)` used by `executeOperation` + `executeMove`: drops the cached instance first. pi replaces whole `packages[]` from its loaded snapshot; cached one erased bridge entries added since (#1362). Read-only `listInstalled`/`checkUpdates` keep the cache.
