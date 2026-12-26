

Added `GET /api/packages/queue` (observe) and `DELETE /api/packages/queue/:id` (operate). See change: rework-addons-browse-tab (4.4).

Bundled-plugin `/api/plugins/<id>/…` tiers live in each plugin manifest (`package.json#pi-dashboard-plugin.routeTiers`), registered by the plugin loader; core table keeps only plugin-management routes (`/api/plugins`, `:id/trust`, `:id/toggle`, `runtime-clients`). `registerPluginRouteTiers` also accepts the plugin root `/api/plugins/<id>`. See change: plugin-declared-route-tiers.
`POST /api/packages/queue/reload` tier `operate`. See change: addons-queue-strip-and-result-banners.

- `GET /api/packages/meta` → `observe` (next to `/api/packages/readme`). See change: addons-package-details-dialog.

`POST /api/sim/agent`, `POST /api/sim/agent/:job/ignore` tier `operate`. See change: redesign-sim-page-and-agent-checks.
