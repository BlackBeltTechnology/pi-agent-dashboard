

## rework-addons-browse-tab

Rewritten as a MIRROR of the server queue. Server owns order, dedupe and cancel; client drops FIFO, dedupe, 409 retry, dispatch by kind.
- Frames win: `package_queue_state` is authoritative for running + queued; the 202 only records `operationId` (never downgrades). `enqueue` marks (action, source) `queued` before the POST.
- `coreUpdate(names[])` = ONE POST `/api/pi-core/update`; the POST response is terminal. A dropped POST is "unknown": no error, dispatches `pi-core-event` `pi_core_refresh_needed` (usePiCoreVersions re-reads). `pi_core_update_complete` stays ignored.
- `trackPost(source, action, post, idOf)` marks queued around move / reset-to-npm POSTs.
- `cancel(source, action?)` resolves the queued job id from the mirror, then `DELETE /api/packages/queue/:id`.
- `resync()` on window `pi-ws-open` (`useWebSocket` onopen): empty server state settles stale rows to idle; pending pi-core rows live until their POST settles.
- Drain notice from `package_queue_drained` + `package_reload_settled` (`getDrainNotice()`, auto-hides). Pi-core job source `pi-core:a,b` fans out per package.
- `sessionsReloaded` no longer read. See change: rework-addons-browse-tab.

Drain notice REMOVED (`getDrainNotice`, `package_queue_drained` / `package_reload_settled` handling). `package_queue_state` + `GET /api/packages/queue` now carry `run` (RunSummary) and `reloadOffer`; `getView()` returns them. `answerRun(reload)` POSTs `/api/packages/queue/reload` with the current `endId`; on `409` it re-reads state and pushes the info banner "This question is no longer open." only when the run is gone. See change: addons-queue-strip-and-result-banners.
