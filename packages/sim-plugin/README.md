# pi-dashboard-sim-plugin

Dashboard surfaces for Self-Improvement Memory (`pi-dashboard-sim-extension`).

- **Folder page** `/folder/:encodedCwd/sim` — Project / Global toggle; Problems
  (list with hit rate, attempt timeline with model/project chips, predictions with
  effective outcome and source — automatic outcomes are labelled *local
  evidence*; mark, revert, approve, merge), Review (unlinked edit drafts → link or
  dismiss, withheld attempts → approve, pending evidence), Settings (extra project
  harness globs, `.pi/sim/config.json`).
- **Sidebar row** — `<n> problems · <m> pending · <k> unlinked`, hidden when the
  folder has no records or drafts.
- **Settings section** — global globs, delivery budget, window N, hourly
  auto-observe, web tool list (`<agent-dir>/sim/config.json`).
- **Observation job** — `runObservation` in a worker thread, hourly when
  auto-observe is on, or `POST /api/sim/observe`.

Routes: `GET /api/sim/problems|problems/:id|unlinked|config` (observe tier),
`POST /api/sim/events|unlinked/:id/link|observe`, `DELETE /api/sim/unlinked/:id`,
`PUT /api/sim/config` (operate tier). Every `cwd` is admitted like kb-plugin.
