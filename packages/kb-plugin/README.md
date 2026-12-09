# @blackbelt-technology/pi-dashboard-kb-plugin

Dashboard plugin (Layer 3) that surfaces the per-folder markdown knowledge base.

- **Sidebar KB row** (`sidebar-folder-section`) — chunk count + one state-varying action (folder-menu item, `homePage: true`), five states: `populated` / `not-indexed` / `indexing` / `stale` / `error`. The worktree session card (`worktree-card-section`) adds a sibling `kb-stale-resolve` button that opens the resolve confirm; while a resolver runs it spins and opens the session.
- **Knowledge base page** (`folder-settings-page`, Folder settings › Add-on settings › Knowledge base, `/folder/:encodedCwd/settings/addon/kb`) — Settings file (bootstrap), Index + Stale rows (**Resolve…**), Sources, Files and storage (`include` / `exclude` one glob per line, `dbPath`), Try a search. Edits go through the host Save bar. The former overlay route `/folder/:encodedCwd/kb` stays one release as a replace-redirect (`KbSettingsClaim`).

Server routes (`src/server/kb-routes.ts`), mounted on the shared Fastify instance:

| Route | Purpose |
|---|---|
| `GET /api/kb/stats?cwd=` | `{ files, chunks, indexed, staleCount, indexing, jobStatus, lastError?, progress?, resolver? }` via `store.counts()`. `staleCount` = the cached triage count while valid, else the last good value, else the drifted-record count. `resolver {running, sessionId?}` only while a stale-row resolver runs. No filesystem writes. |
| `POST /api/kb/reindex?cwd=` | Non-blocking: registers the walk, returns `202 { status:"running", jobId }`; the row polls `/stats` for completion + `jobStatus:"error"`. See change: `fix-kb-index-feedback`. |
| `GET /api/kb/config?cwd=` | `{ config, origin, projectPath }` via `loadConfig` |
| `PUT /api/kb/config?cwd=` | validate + atomic write of the path fields; preserves other config. Optional `trustRefs` grants trust to saved remote sources in the same write; response may carry `untrustedRefs`. |
| `GET /api/kb/sources?cwd=` | Per-source status: kind, indexed `files`, `trusted`, `outside`, last outcome/revision/error. Never creates the db. See change: `improve-kb-settings-sources-and-search`. |
| `GET /api/kb/search?cwd=&q=&limit=&docType=` | Read-only test search over the SAVED index (no reindex, no verdicts). `q` 1–512 chars, `limit` 1–50, `docType` doc\|agents\|source-md. |
| `POST /api/kb/source-trust?cwd=` | Grant trust to ONE saved remote source by exact `ref` (404/409/400/500). |
| `GET /api/kb/stale-summary?cwd=` | Counts-only triage on a worker thread (10 s deadline → `504`): `{ stale, withDiff, noBaseline, agentsFiles, fastModel, subagentsInstalled, subagentLimit, running }`. Observe tier. See change: `redesign-kb-folder-page-and-stale-resolver`. |
| `POST /api/kb/resolve-stale?cwd=` | Spawns ONE visible session running the bundled `dox-resolve-stale` skill: `200 { status:"started", reservation, name }`, `409 { running }`, `422` nothing checkable, `412` no `@fast` role / subagents extension missing. Operate tier; hold origin `kb:resolve`. |

Reindex + config writes run in the **dashboard-server process** — no pi session required — so a session-less worktree is both indexable and configurable. Imports the Layer-1 engine (`@blackbelt-technology/pi-dashboard-kb`); independent of the Layer-2 session extension.

**Skill** `skills/dox-resolve-stale/` (shipped in `files`, passed per spawn via `scope.skills`): triage → judge each stale row with parallel read-only `@fast` subagents → `kb dox resolve` transaction. Commits nothing; `kb-resolve.mjs` holds the deterministic bookkeeping (`triage | plan | collect | resolve`).

`cwd` is validated against the host-provided `host.knownFolderCwds` service (session cwds ∪ pinned dirs) before any store open or disk write.

See change: `add-kb-folder-slot`.
