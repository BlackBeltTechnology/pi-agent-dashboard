# Proposal

## Why

The Add-ons › Browse tab does not work for finding and installing packages. QA on an isolated Docker dashboard (2026-12-15) found:

- the npm search input sits 4,751 px down a 17,112 px page, below 38 large recommended cards;
- both inputs look disabled;
- Enter in the install-from-URL box clears the field and installs nothing;
- install states differ between card families, and the "Install" label wraps to "Insta / ll".

Behind the page, the installer reloads every pi session after each single operation. "Install all missing (38)" means 38 reloads, and the next install waits behind each reload. The queue lives in one browser tab, so other tabs, the CLI and MCP tools get `409 busy`. A session that is mid-turn refuses its reload and is never retried, so it keeps running old code.

## What Changes

- **Browse tab layout (variant A, accepted):**
  - A search box at the top that stays pinned while scrolling. It searches recommended **and** npm packages in one list, with recommended matches first.
  - Type chips under the search box.
  - "Recommended for this dashboard" shows 6 one-line rows, missing strongly-suggested first, with "Show all N" for the rest.
  - "Popular on npm" below it.
  - Install from a package name or git URL moves into a folded section at the bottom.
  - The tab label stays "Browse" (internal id `discover`).
  - The folder Pi Resources › Packages tab gets the same layout, through the one shared `PackageBrowser`.
- **One install control for every row:** Install → Queued (with Cancel) → Installing… → ✓ Installed · Manage, or Failed with the reason and Retry. The control never wraps.
- **Install from URL:** the field is a form. Enter or "Install…" opens the confirm dialog, and the field keeps its text until the user confirms.
- **Server-side package queue:** one FIFO queue for all tabs, the CLI and MCP tools.
  - Package jobs (install, remove, update, move, reset-to-npm) queue and answer `202` at once.
  - pi-core update, settings cleanup, the global add-on toggle and Electron runtime staging **wait** for the queue and keep their own response shapes and reload rules (pi-core keeps its immediate runtime swap).
  - Adding the same package job twice (same action, source, scope, folder) is a no-op; a repeated pi-core update joins the running one.
  - A queued package job can be cancelled before it starts.
  - Every browser receives the queue state over WebSocket.
  - **BREAKING (REST):** nothing answers `409 PackageOperationBusy` any more. Package endpoints answer `202` with a queue position added (`moveId`/`phases`/`publishedSource` kept). The other callers wait, with the server's idle socket timeout lifted, and then answer as before; a caller that disconnects while still queued is removed.
- **One reload per drained queue:**
  - After package jobs, sessions reload once, when the queue empties.
  - Idle sessions reload at once, in parallel; a busy session reloads when its turn ends, with no refusal message; sessions a pi-core update respawned after the last package change are skipped.
  - Browsers get a `package_queue_drained` message with the counts.
  - **BREAKING (WS):** `package_operation_complete` no longer carries `sessionsReloaded`.
- The client queue (`package-queue.ts`) becomes a mirror of server state. `usePackageOperations` keeps its API, adds `cancel`, and `coreUpdate` takes several names so "Update all" is one pi-core job (one runtime swap). Move, Reset-to-npm and "Reset to published version" queue instead of being disabled (`locked` removed).
- **pi updates itself:**
  - the pi core row runs pi's own `pi update` (exact pi.dev release, no npm postinstall warnings, honours `PI_SELF_UPDATE_COMMAND`);
  - it falls back to today's `npm install -g <pkg>@latest` when pi reports it cannot update this install or cannot reach pi.dev;
  - success needs the installed version to equal the release pi targeted, never just the exit code or pi's "Updated" line;
  - a user-configured pi update command is never overridden by npm;
  - the pi row's "latest" comes from the same pi release feed;
  - the dashboard package and managed installs stay on npm.
- `/settings/addons` redirects to the Add-ons page.
- Mockup: mockups/2026-12-15-addons-browse (in this change)

### Non-goals

- Browse layout variants B (store rail) and C (catalog table): not chosen.
- Renaming the tab to "Discover": declined.
- Keeping the queue across a server restart: queued jobs are lost on restart, as today's browser queue is lost on tab close.
- Making pi-core, add-on toggle, cleanup or runtime staging cancellable queue jobs with new response shapes (scope option B): declined; they only wait.
- Switching extension installs to the `pi install` / `pi update <source>` CLI: they already use pi's in-process package manager, and the CLI would lose progress and typed errors.

## Capabilities

### New Capabilities
- `package-operation-queue`: the server-side FIFO queue for package-manager jobs (package jobs, plus other callers that wait for it): enqueue, dedupe, cancel, queue-state broadcast, and one session reload when package jobs drain, with busy sessions reloaded after their turn.

### Modified Capabilities
- `package-browse`: Browse tab layout (pinned search over recommended and npm, compact recommended, folded install-from-URL) and the single install control with its states.
- `package-install`:
  - the client queue requirements (FIFO, dedupe, 409 retry, banner queue depth, cross-kind order, Move/Reset disabled while busy) become a mirror of the server queue; queued rows can be cancelled;
  - URL install opens the confirm dialog on Enter and keeps the field until confirmed;
  - endpoints queue instead of answering 409.
- `session-reload-on-package-change`: reload once when the queue empties instead of after every operation; busy sessions reload when their turn ends.
- `addons-feature-catalog`: the Browse (`discover`) tab content changes; switching a feature on or off waits for the queue (holding no other lock meanwhile) instead of answering 409.
- `package-management`: move and reset run as queue jobs; their 202 gains `operationId` and `position` (`moveId`/`phases`/`publishedSource` kept); already-at-destination is reported by the job's completion (as today); their reload is the queue's drain reload.
- `pi-core-version-ui`: "Reset to published version" queues instead of being locked; Core rows read the server-queue mirror; "Update All" is one pi-core job.
- `pi-api-feature-detection`: the audited record now says the pi-core updater runs `pi update` (honouring `selfUpdateCommand` / `PI_SELF_UPDATE_COMMAND`) with npm fallback.
- `dashboard-plugin-loader`: plugin-requirement installs ride on the shared package queue messages (`package_queue_state` added to the allowed set).
- `headless-reload`: the package drain reload defers busy sessions with no refusal message, and emits one terminal `/reload` feedback when the deferred reload lands or times out.
- `addons-hub`: recommended entries on Browse are shown as compact rows (installed ones are still not repeated).
- `pi-core-version-check`: pi updates via `pi update` first, with npm fallback, judged by the installed version; the pi row reads its latest version from the pi release feed; a core update waits for the package queue instead of answering 409.

## Impact

- Server:
  - `packages/server/src/package/package-manager-wrapper.ts` (busy lock → queue, single drain reload);
  - `routes/package-routes.ts`, `pi-core-routes.ts`, `package-health-routes.ts`, `addons-routes.ts`, `runtime-routes.ts` (queue instead of 409);
  - new queue routes (`GET /api/packages/queue`, `DELETE /api/packages/queue/:id`);
  - `pi/pi-core-updater.ts` (waits for the queue; pi row via `pi update` + npm fallback), `pi/pi-core-checker.ts` (pi release feed for the pi row);
  - `server.ts` (reload wiring with retry once idle, reusing the `extension-reload.ts` pattern), `rpc-keeper/dispatch-reload.ts` (`quietRefusal` option, export `isReloadBusy`), `access/hold-request.ts` (reused for held requests).
- Shared: `browser-protocol.ts` (`package_queue_state`, `package_queue_drained`, `package_reload_settled`; `package_operation_complete` drops `sessionsReloaded` and gains `cancelled`; `pi_core_update_complete` unchanged), `rest-api.ts`, `route-tiers.ts`.
- Client:
  - `lib/package/package-queue.ts`, `hooks/usePackageOperations.ts`, `lib/nav/move-tracker.ts`;
  - `components/packages/{PackageBrowser,AddonsDiscoverTab,RecommendedExtensions,PackageCard,PackageRow,UnifiedPackagesSection}.tsx`;
  - `DirectorySettings/PackagesPage.tsx`;
  - `settings/pages/registry.ts` (`addons` alias).
- MCP: `packages/mcp-server-plugin` tools manifest (new queue tools, 202 shape).
- Tests:
  - about 8 client queue tests are rewritten (`package-queue*.test.ts`, `unified-packages-section-*queue*`, `usePackageOperations-pi-core`);
  - 409 and per-operation reload assertions in `package-routes`, `package-manager-wrapper(-move/-reset)`, `pi-core-updater`, `pi-core-routes`, `package-health-routes` and `addons-routes` tests are updated;
  - E2E/QA callers that already expect 202 (`qa/tests/49-51`, `tests/e2e/plugins-tab-live`, `package-providers-install`, `plugin-lane-runtime`) stay compatible.
- Docs:
  - `docs/security/http-route-inventory.md` (new routes);
  - `docs/architecture.md` (package queue section);
  - Docs: packages/docs-site/src/content/docs/openspec-packages/addons-discover.mdx
  - Docs: packages/docs-site/src/content/docs/openspec-packages/packages.mdx
  - Docs: screens

## Discipline Skills

- `doubt-driven-review`: the REST and WS contract change (409 removed, `sessionsReloaded` moved) and moving the lock into a queue, before they stand.
- `security-hardening`: the new queue routes (cancel acts on a job id; route tiers and local trust).
- `observability-instrumentation`: new queue routes and a background drain-reload job; log enqueue, start, finish, cancel and drain counts.
- `systematic-debugging`: if a bug surfaces mid-implementation.
