# Code plane — CodeGraph federation

Federates external `codegraph` CLI (`@colbymchenry/codegraph`, pinned `1.6.7`) as the code plane.
Docs plane (`packages/kb`) untouched. See change: add-codegraph-code-plane.

## Two planes

```mermaid
flowchart LR
    subgraph Docs["Docs plane (kb)"]
        KBX["kb-extension<br/>kb_search · kb_get · kb_neighbors"]
        KBC["packages/kb<br/>markdown FTS5 · node:sqlite"]
        KBP["kb-plugin<br/>dashboard UI · /api/kb/*"]
        KBX --> KBC
        KBP --> KBC
    end
    subgraph Code["Code plane (codegraph)"]
        CGX["codegraph-extension<br/>tool: codegraph_explore"]
        CGD["codegraph-driver<br/>pure CLI adapter"]
        CGP["codegraph-plugin<br/>dashboard UI · /api/codegraph/*"]
        CGX --> CGD
        CGP --> CGD
    end
    CGD -->|"spawn argv-only"| BIN["codegraph binary"]
    BIN --> CGDB[(".codegraph/codegraph.db")]
    KBC --> KBDB[("kb SQLite DB")]
    Agent(["agent"]) -->|"docs: where / how"| KBX
    Agent -->|"code: who calls / blast radius"| CGX
```

| Plane | Answers | Store | Tool | Executes source |
|---|---|---|---|---|
| Docs | where documented, how Y works | kb SQLite (FTS5) | `kb_search` | never |
| Code | where symbol X, who calls it, blast radius | `<cwd>/.codegraph/codegraph.db` | `codegraph_explore` | tree-sitter parse (CodeGraph) |

No cross-plane linking. No shared schema. No cross-DB JOIN (D6).

## Packages

- `packages/codegraph-driver` — pure CLI adapter. No pi imports. No kb imports. Spawns binary, parses JSON, resolves binary.
- `packages/codegraph-extension` — pi extension. Registers `codegraph_explore`. Owns lazy lifecycle + debounced sync hook.
- `packages/codegraph-plugin` — dashboard plugin. Server routes `/api/codegraph/*`. Settings + folder UI.
- Driver is the single spawn/parse seam shared by extension and plugin.

## Driver surface

- `presence(cwd)` → `{ binaryResolved, indexed }`.
  - `binaryResolved`: host-global. Full ladder verdict incl. version probe.
  - `indexed`: per-worktree. **Ready**, not present. Derived from `status`, never `.codegraph/` existence.
- `resolveBinary(cwd)` → resolved path + version, or `{ unavailable, installHint }`. Shares impl with `presence`.
- `init(cwd)` → `codegraph init <cwd>`. Long timeout. No per-query bound.
- `sync(cwd)` → `codegraph sync <cwd>`. Incremental.
- `status(cwd)` → `codegraph status <cwd> --json`. Only JSON parsed.
- `explore(cwd, query)` → `codegraph explore -- <query>`. Plain text. No `--json`.
- `index(cwd, { force })` → `codegraph index <cwd> [--force]`. Full reindex.
- `install()` → `npm install -g @colbymchenry/codegraph@1.6.7`. Then `codegraph telemetry off`.

## Spawn contract

- Argv-vector only. Never a shell string.
- `--` before user text. Stops query starting `-`/`--` parsing as flag.
- Query length bounded. NUL rejected.
- Env on every spawn: `CODEGRAPH_NO_DAEMON=1`, `CODEGRAPH_TELEMETRY=0`.
- Per-query timeout: `CODEGRAPH_QUERY_TIMEOUT_MS` (default `10000`). `init` exempt (own long bound).
- Binary path validated before spawn.

## Binary ladder

Resolved by `resolveBinary(cwd)`, first hit wins. Every candidate version-probed.

1. `CODEGRAPH_BIN` env override.
2. System `PATH` (`which`-style probe). Docker, dev, manual.
3. npm global prefix (`npm install -g @colbymchenry/codegraph@1.6.7`). Also user prefix `~/.pi/dashboard/codegraph` when packaged Electron.
4. None → `{ unavailable, installHint }`. Tool serves built-in-tools guidance.

- No Electron bundling. Prebuilts ~300 MB unpacked per arch (spike 6.1). Rejected.
- Electron rung 3 reuses bundled node/npm. Installs to user prefix. Never signed bundle.
- Plain non-Electron install needs system npm on PATH. Else rung 4.
- No integrity pin beyond version.

## Lifecycle (per worktree, no daemon)

Pull model. Mirrors kb. Writes serialized per cwd.

- **Cold start.** First `codegraph_explore` with no ready index → returns built-in-tools guidance immediately. Schedules `init` as background job. One in flight per cwd.
- **Init failure.** Retried once after 5 min cooldown. Then latched. Surfaced in UI.
- **Write hook.** `codegraph-extension` `tool_result` hook. Agent source writes only. Debounced `sync`.
  - Debounce: `CODEGRAPH_SYNC_DEBOUNCE_MS` (default `800`).
  - Excluded paths: `.codegraph/`, `.git/`, `node_modules/`, `dist/`, `build/`, `out/`, `coverage/`, `.next/`, `.turbo/`, `.cache/`, `__pycache__/`, `*.md`.
  - `.codegraph/` exclusion load-bearing. `sync` writes db inside cwd → self-retrigger loop without it.
- **Reconcile before explore.** Hook sees agent writes only. IDE edits and `git checkout` invisible. Status `pendingTotal > 0` → `sync`, bounded by `CODEGRAPH_RECONCILE_BUDGET_MS` (default `3000`). Timeout → serve stale index.
- **Per-cwd writer queue.** One writer per project. `init`, `sync`, reconcile, `index` all go through queue.
- **Writer lock.** `<cwd>/.codegraph/codegraph.lock` holds pid.
  - Dead pid → `codegraph unlock` → retry once.
  - Live pid → never cleared. Surfaces as failure.
- **Readiness.** `status --json` `index.state == "complete"` && `!rebuildInProgress`. Directory existence ≠ ready.
- **Gitignore.** `.codegraph/` persists in workspace mount. Extension never edits user `.gitignore`. Ships ignore where it owns file (Docker image, this repo). Else surfaces guidance.

## Failure vs absence

- Absence: no binary on ladder → `{ unavailable, installHint }`. Tool = guidance, no error.
- Failure: binary ran and exited non-zero (bad query, writer lock held, corrupt index) → typed error result.
- Never collapse the two. Collapsing hides real failure behind "not installed".
- Neither throws into agent context.

## Discovery

Root `AGENTS.md` routing rows (amended for this change):

- Code structure, who calls X, blast radius → `codegraph_explore`.
- Documented location, how does Y work → `kb_search`.

No classifier. Two tools. Guidance steers agent.

## Docker

- Opt-in: `ARG CODEGRAPH_ENABLED=0` in `docker/Dockerfile` base stage.
- Enabled: `npm install -g @colbymchenry/codegraph@1.6.7`. Then `codegraph telemetry off`.
- Default image lean. Air-gap friendly. No runtime network dep.
- `.codegraph/` persists in workspace mount. No extra `VOLUME`.
- Env/flags documented in `docker/README.md`.

## Dashboard UI

Plugin: `codegraph-plugin`. Two surfaces, split by scope.

- **Global settings** — `/settings/plugins/codegraph` (`settings-section`).
  - Ladder rungs, resolved path, version.
  - **Install** action → `driver.install`.
- **Folder** — `/folder/:encodedCwd/codegraph`.
  - Freshness, force-reindex (`index --force`).
  - One-line binary outcome + `Manage in Settings →`.
  - Blocker row when no binary.

Binary verdict rendered once globally. Not per folder. `cwd` does not change host-global answer.

## Env knobs

| Var | Default | Effect |
|---|---|---|
| `CODEGRAPH_BIN` | unset | Rung-1 binary override. |
| `CODEGRAPH_SYNC_DEBOUNCE_MS` | `800` | Write-hook debounce. |
| `CODEGRAPH_QUERY_TIMEOUT_MS` | `10000` | Per-query spawn bound. |
| `CODEGRAPH_RECONCILE_BUDGET_MS` | `3000` | Pre-explore reconcile budget. Timeout → stale. |

Forced on every spawn: `CODEGRAPH_NO_DAEMON=1`, `CODEGRAPH_TELEMETRY=0`.

## Non-goals

- Absorbing tree-sitter into `packages/kb`. Superseded `add-kb-code-symbol-index`.
- CodeGraph FS watcher / daemon. Disabled.
- Unified `kb_explore` fan-out. Deferred.
- Code→doc footer / cross-plane edges. Dropped (D6).
- Electron binary bundle. Rejected (spike 6.1).

## Rollback

- Additive. Remove three packages or disable `codegraph-extension`. kb unaffected.
- No kb data migration.
