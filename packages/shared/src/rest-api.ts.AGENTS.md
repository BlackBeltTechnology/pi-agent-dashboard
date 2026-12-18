

`PackageOperationResponse` = `{operationId, position, deduped?}`; new `PackageMoveResponse`, `PackageResetResponse` (kept shapes + `operationId`/`position`), `PackageQueueResponse` (`GET /api/packages/queue`), `PackageQueueCancelCode`. See change: rework-addons-browse-tab (4.1).

Pi runtime: `PiInstallEntry` gains `id`, `addedPath`, `removable`, `tooOld`, `missing`; new `AddPiInstallRequest {path}` / `AddPiInstallResponse {added, state}`; `PiConsumerState.storedOverride` (stale pin path, else null); `SetPiRuntimeRequest` values may be a registry id or a path (folder / either entry / `~/`). See change: pi-runtime-install-registry.
`PackageQueueResponse` + `run`/`reloadOffer`; `PackageQueueReloadRequest{endId,reload}`. See change: addons-queue-strip-and-result-banners.

**Reload counts (fix-reload-during-run):** pi-settings / legacy-credentials / pi-retry responses add optional `deferredSessions`. See change: fix-reload-during-run.
