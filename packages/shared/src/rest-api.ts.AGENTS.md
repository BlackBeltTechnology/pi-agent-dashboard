

`PackageOperationResponse` = `{operationId, position, deduped?}`; new `PackageMoveResponse`, `PackageResetResponse` (kept shapes + `operationId`/`position`), `PackageQueueResponse` (`GET /api/packages/queue`), `PackageQueueCancelCode`. See change: rework-addons-browse-tab (4.1).

Pi runtime: `PiInstallEntry` gains `id`, `addedPath`, `removable`, `tooOld`, `missing`; new `AddPiInstallRequest {path}` / `AddPiInstallResponse {added, state}`; `PiConsumerState.storedOverride` (stale pin path, else null); `SetPiRuntimeRequest` values may be a registry id or a path (folder / either entry / `~/`). See change: pi-runtime-install-registry.
`PackageQueueResponse` + `run`/`reloadOffer`; `PackageQueueReloadRequest{endId,reload}`. See change: addons-queue-strip-and-result-banners.

`PI_MIRROR_SKIP_UNRESOLVED_ALIAS` = `"unresolved-role"`: the ONE core copy of the persisted `PiMirrorSkip` wire value ("unresolved alias"); `PiMirrorSkip` = `"no-provider-separator" | typeof PI_MIRROR_SKIP_UNRESOLVED_ALIAS`. Boundary-gate `roleVocabRows` keep row. See change: extract-roles-from-core (D6, D7).
- `PackagePart`, `PackageMetaResponse` (`description?`/`version?`/`license?`/`repository?: {url, directory?}`/`homepage?`/`bugs?`/`skills?`/`parts?`), `PackageMetaApiResponse` — wire type of `GET /api/packages/meta`; server `PackageMeta` aliases it. See change: addons-package-details-dialog.

**Reload counts (fix-reload-during-run):** pi-settings / legacy-credentials / pi-retry responses add optional `deferredSessions`. See change: fix-reload-during-run.
