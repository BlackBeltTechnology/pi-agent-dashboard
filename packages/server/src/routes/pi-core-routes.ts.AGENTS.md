# pi-core-routes.ts — index

Pi CLI core package version check + update. Exports `registerPiCoreRoutes`, `PiCoreRouteDeps`. Endpoints: `GET /api/pi-core/versions` (refresh query), `POST /api/pi-core/update`. Broadcasts `pi_core_update_complete` via `onUpdateComplete` so other tabs refetch.

`POST /api/pi-core/update` waits in the package queue (exclusive job, no busy 409); `holdRequestSignal` lifts the socket timeout and drops the queued job on disconnect. Response shape unchanged. See change: rework-addons-browse-tab.
