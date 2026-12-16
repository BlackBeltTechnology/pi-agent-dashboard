# tool-routes.ts — index

REST routes: `GET /api/tools`, `GET /api/tools/:name`, `POST /api/tools/rescan`, `PUT/DELETE /api/tools/:name`, `POST /api/tools/diagnostics` (text/plain export). `GET /api/tools` rows carry `installHints` (`ToolListEntry[]`). See change: register-bash-and-tool-install-help.

`PUT /api/tools/pi|pi-coding-agent` validates lane-aware (`pi` → spawn, `pi-coding-agent` → module): a pi package folder or wrong-lane entry is persisted as that tool's own entry. See change: pi-runtime-install-registry.
