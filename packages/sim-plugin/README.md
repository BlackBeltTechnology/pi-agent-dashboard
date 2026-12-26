# pi-dashboard-sim-plugin

Dashboard surfaces for Self-Improvement Memory (`pi-dashboard-sim-extension`).

- **Folder page** `/folder/:encodedCwd/sim`, "Agent fixes" — one list grouped by
  next step: *Needs you* (a sharing decision, a fix that didn't work, edits
  without a note), *Did these work?*, *Finished*. An item shows problem, cause,
  change and each prediction; the user answers worked / helped a bit / didn't
  work / can't tell, shares a web-derived note or keeps it from agents, combines
  problems, or marks a change as undone. Page settings: read later sessions now,
  extra project harness globs (`.pi/sim/config.json`).
- **Agent sessions** — "Ask an agent to check" starts a session limited to one
  command prediction; it suggests a result and the user decides. "Let an agent fix
  it" starts a retry whose first record joins the same problem. One agent per
  problem and checkout; a note whose content was not recorded on this computer is
  confirmed first. Project scope only. Check sessions get a tool allowlist but keep
  `bash`: they are *told* not to change files, nothing enforces it.
- **Sidebar row** — "Agent fixes": how many items need the user, else the number of
  fixes; hidden when the folder has no records or drafts.
- **Settings section** — global globs, delivery budget, window N, hourly
  auto-observe, web tool list (`<agent-dir>/sim/config.json`).
- **Observation job** — `runObservation` in a worker thread, hourly when
  auto-observe is on, or `POST /api/sim/observe`.

Routes: `GET /api/sim/problems|problems/:id|unlinked|config` (observe tier),
`POST /api/sim/events|agent|agent/:job/ignore|unlinked/:id/link|observe`, `DELETE /api/sim/unlinked/:id`,
`PUT /api/sim/config` (operate tier). Every `cwd` is admitted like kb-plugin.

The manifest `priority` is 100 because the host lets only plugins up to 100 start sessions.
