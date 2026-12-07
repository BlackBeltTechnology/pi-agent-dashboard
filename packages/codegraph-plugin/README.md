# @blackbelt-technology/pi-dashboard-codegraph-plugin

Dashboard plugin for the CodeGraph **code plane**. It talks to the CodeGraph CLI only through
`@blackbelt-technology/pi-dashboard-codegraph-driver` and has no dependency on the knowledge-base packages.

Two surfaces with strictly separated scope:

- **Global** `settings-section` → `/settings/plugins/codegraph` — the binary resolution ladder
  (`CODEGRAPH_BIN` → system `PATH` → npm global prefix → none), resolved path + version, **Re-probe** and
  **Install CodeGraph**. No per-worktree index state.
- **Per folder** — `sidebar-folder-section` / `worktree-card-section` pill and the
  `/folder/:encodedCwd/codegraph` dialog: per-worktree index freshness, Initialize / Sync now /
  Force reindex, and a one-line binary outcome with `Manage in Settings →`. No ladder, no install action.
  With no binary the index section is replaced by a blocker and the folder's own actions are disabled.

Server routes (`src/server/codegraph-routes.ts`):

| Route | Scope | Purpose |
|---|---|---|
| `GET /api/codegraph/binary` | global | resolved binary (path, rung, version) or `unavailable` + install hint |
| `POST /api/codegraph/binary/install` | global | `npm install -g` via the driver, then re-probe |
| `GET /api/codegraph/status?cwd=` | folder | per-worktree index status + job state |
| `POST /api/codegraph/init?cwd=` | folder | background init job (202) |
| `POST /api/codegraph/sync?cwd=` | folder | incremental sync job (202) |
| `POST /api/codegraph/index?cwd=` | folder | force-reindex job (202) |

`cwd` is admitted against the host-provided `host.knownFolderCwds` service before any spawn.

See change: `add-codegraph-code-plane`.
