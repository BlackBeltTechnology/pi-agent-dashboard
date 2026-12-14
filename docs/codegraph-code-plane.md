# Code plane — CodeGraph federation

Federates external `codegraph` CLI (`@colbymchenry/codegraph`, pinned `1.6.7`) as the code plane.
Docs plane (`packages/kb`) untouched. See change: add-codegraph-code-plane, codegraph-project-config-wizard.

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

- `packages/codegraph-driver` — pure CLI adapter. No pi imports. No kb imports. Spawns binary, parses JSON, resolves binary. Also: `codegraph.json` I/O, presets, dry scan, locks, writer wait, self-heal, failure record.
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
- **Writer locks.** `codegraph.lock`, `rebuild.pid`, `writer.pid` in `<cwd>/<CODEGRAPH_DIR>/`. See Locks.
  - All stale → driver removes files → `codegraph unlock` only if own `codegraph.db` exists → retry once.
  - Live short-lived holder → waited on (background) or one attempt (foreground).
  - Live long-lived holder → never cleared, never waited on. Shown as `owned`.
- **Readiness.** `status --json` `index.state == "complete"` && `!rebuildInProgress`. Directory existence ≠ ready.
- **Gitignore.** `.codegraph/` persists in workspace mount. Extension never edits user `.gitignore`. Ships ignore where it owns file (Docker image, this repo). Else surfaces guidance.

## Project config (`codegraph.json`)

- Path: `<root>/codegraph.json` only. No dashboard copy. No local override layer.
- Edited keys: `exclude`, `include`, `deprioritize`. Arrays of non-empty strings. ≤1000 entries, ≤500 chars, no NUL.
- Merge-write: every other key kept verbatim (`extensions`, `webRoot`, `includeIgnored`, future keys).
- Only keys a save changes are validated. Untouched keys pass unvalidated.
- Read (`readConfig`): `O_NOFOLLOW`; symlink → `refused`/`symlink`. Non-file refused. >1 MiB refused.
- Write (`writeConfig(root, edit, {overwrite, within})`):
  - Path outside `within` → refused.
  - Existing file, no `overwrite: true` → `exists` (HTTP 409). File unchanged.
  - Atomic: temp file + `rename`. First write uses `link` (never clobbers a racing creator).
- Missing file: CodeGraph built-in skips + `.gitignore` apply. Indexing not blocked.

### Presets (`resolvePreset`, `codegraph-presets.ts`)

Marker order, first match wins:
1. `pnpm-workspace.yaml`, `package.json` `workspaces`, Cargo `[workspace]` line → `monorepo`.
2. `package.json` → `node-ts`.
3. `pyproject.toml`, `requirements.txt`, `setup.py` → `python`.
4. none → `empty`.

- Proposes only existing folders:
  - `exclude`: monorepo/node-ts `playwright-report/ test-results/ .nx/ .astro/ .expo/`; python `htmlcov/ .pytype/ .pyre/ cython_debug/`.
  - `deprioritize`: monorepo/node-ts/python `scripts/ tools/`.
- Never duplicates `CODEGRAPH_BUILTIN_SKIP_DIRS` / `CODEGRAPH_BUILTIN_DEPRIORITIZE_DIRS` (test-guarded).
- Nothing written until saved.

### Dry scan (`scanProject`, `codegraph-scan.ts`)

- Counts per top-level folder and per pattern folder. No index written.
- Approximate. Source: `git ls-files` (tracked + untracked not ignored).
- `include` (gitignore-style) matched against `git ls-files -o -i --exclude-standard`.
- `exclude` wins over `include`. Built-in skipped dirs never counted.
- Git via `spawn.ts` only. Rejects `..` and absolute patterns. Symlinks not followed.
- No git → bounded tree walk; `include` moot.
- Cap 100,000 counted files / 5 s → partial counts, `truncated: true`.
- Exact counts: `codegraph status` after index.

## Locks

- Files live in `<cwd>/<CODEGRAPH_DIR>/` only. Never an ancestor's.
- `CODEGRAPH_DIR` honoured only as single safe segment (not `.`, no `..`, `/`, `\`, absolute). Else `.codegraph`. Helper: `codegraphDirName()`, `codegraph-dir.ts`.
- `codegraph.lock`: plain pid. Always short-lived.
- `rebuild.pid`, `writer.pid`: JSON `{pid, mode, startedAt, ready?}`.
  - short-lived modes: `rebuild`, `cleanup`, `handover`.
  - long-lived modes: `daemon`, `direct`, `fallback`. Unknown mode → long-lived.
- Empty/garbled file → holder mid-acquire. Live while mtime < 10 s.
- `inspectLock(cwd)` → `none` | `live {pid, holder, file, mode}` | `stale {pid, files}`. Live long-lived wins over short-lived.
- Every CodeGraph lock/busy message matches `LOCK_RE` → `lock-held`.
- Background writers (`init`, `index`) on `lock-held` + live short-lived holder: `waitForWriter` (`writer-wait.ts`).
  - Backoff: 250 ms, ×2, cap 4 s.
  - Bound: `CODEGRAPH_LOCK_WAIT_MS` (non-negative int), default `30000`.
  - Each attempt enters per-cwd lane. Sleep runs outside lane.
  - Lock taken between check and spawn → keep looping inside bound.
  - Bound expired → `busy` (`code: busy`, holder pid). Records `busy-timeout`. Not a failure. Not latched.
- Live long-lived holder → immediate `busy` (`holder: long-lived`). No wait. Row: `owned by another CodeGraph process (pid N)`.
- Foreground (`reconcile`, explore `sync`): one attempt. Never waits. Serves existing index.
- Init choice: folder's own index initialized (status project path = folder) → `index`. Else → `init <cwd> --yes`. (`status` walks up to ancestor; bare `index` fails on uninitialized folder.)

## Self-heal

Trigger: `assessHeal()`, `heal.ts`. ALL must hold:
- No live lock of any kind.
- Own `<cwd>/<CODEGRAPH_DIR>/codegraph.db` exists (never ancestor's).
- Either:
  - `status` exit-nonzero, output matches `CORRUPTION_RE` (`malformed`, `file is not a database`, `SQLITE_CORRUPT|SQLITE_NOTADB`, `malformed database schema`, `no such table`).
  - `status` ok, `initialized: false`, own db size > 0.
- No `heal-attempt` since latest `success` in failure record.
- Never heals: timeout, spawn error, missing binary, interrupted-but-valid index (keeps `index`).

Steps (`runHeal`):
1. Append `failure` (op `status`) and `heal-attempt` (op `heal`). Before heal, so other processes count it.
2. Remove stale locks.
3. Move `codegraph.db`, `-wal`, `-shm` → `<name>.heal-bak`.
4. `init <cwd> --yes`.
5. Verify with `status` → `initialized`.
6. Verified → delete `.heal-bak`.
7. Failed → delete failed build's files, restore `.heal-bak`, return CLI stderr.

One automatic heal per failure run. Next `success` resets.

## Failure record

- File: `<cwd>/<CODEGRAPH_DIR>/failure-record.jsonl`.
- Created only when dir already exists. Else log only. Never creates dir.
- One JSON line per entry. Single `O_APPEND` write.
- Free text clipped: `stderr` tail 800 chars, `reason` 400.
- Types: `failure`, `success`, `heal-attempt`, `busy-timeout`.
- Fields: `type`, `at` (ISO), `cwd`, `op` (`init|index|sync|heal|status`), `code`, `exitCode`, `stderr`, `reason`, `pid`.
- `success`: after every successful build. Routine sync not logged. Sync that clears a live failure logged.
- Rotate: append would pass 65,536 B and file non-empty → rename to `failure-record.jsonl.1` (replaces older). Never rewrite in place. One `.1` kept.
- Read: `.1` then live file. Torn/foreign lines skipped.
- Current failure = latest `failure` newer than latest `success` and than `lastIndexed`. Same-ms tie → later line wins.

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

## Project init (`project-init` Step 6c)

- Runs only when: profile `coding`, interactive run, placement applies.
- Placement: repo root or dir outside any git repo. Skipped in subdir and linked worktree.
- Skipped in gap-fill (unattended) mode and for non-coding profiles.
- Listed in Step 3c preview. No separate question.
- Writes `./codegraph.json` via `PUT /api/codegraph/config?cwd=<encoded>` (no `overwrite`), preset from `GET config/preset`.
- Existing `codegraph.json` → never overwritten (409 `exists`).
- Then `POST /api/codegraph/init?cwd=<encoded>`.
- Never fails the scaffold.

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
  - Failure cause: operation, code, stderr tail (from failure record).
  - **Set-up hint**: control next to pill (pill root is a button). Shown when no `codegraph.json` and state not `denied|not-installed|loading|missing`. Opens `/folder/:encodedCwd/codegraph?setup=1`. Never holds the index.
  - **Wizard** (`CodegraphConfigWizard`): `Set up` or `Reconfigure`. Shows preset label, approximate counts, editable lists. No binary → blocker only, no wizard.
  - Wizard save: PUT (`overwrite: true` when file exists or earlier click wrote it) → `POST init`. Save during running job → one follow-up `init` queued.
  - PUT `rebuildMustWait: true` (long-lived holder) → panel says rebuild waits for that process.

Row state (`deriveRowState`, `row-state.ts`):

`denied > not-installed > loading > missing > indexing > busy > (rebuildInProgress → indexing) > owned > error > not-indexed > stale > fresh`

- Running job or `busy` hides stale error. `busy` outranks `rebuildInProgress`.
- Set-up hint (`showSetupHint`) last. Separate control.
- `busy` / `owned` / `error` action: Retry. Job `index` if initialized, else `init`.

## Routes (`/api/codegraph/*`)

- `GET config?cwd=` (observe) → 200 `{exists, exclude, include, deprioritize}` | 422 unusable file.
- `GET config/preset?cwd=` (observe) → 200 `{id, label, exclude, include, deprioritize}`.
- `POST config/scan?cwd=` (operate; body = lists) → 200 `{rows, total, truncated, source}` | 400 `invalid`.
- `PUT config?cwd=` (operate; body = lists + optional `overwrite`) → 200 `{saved, created, rebuildMustWait, lockHolder?}` | 400 | 403 | 409 `exists` | 422 | 500.
  - Writes file only. Never starts a job.
  - Marks config saved: next `POST init` while job runs queues one follow-up.
- `POST init?cwd=` (operate) → 202 `{status, jobId, kind, queued?}` | 409 `{error}`. Only route that starts a build.
- All routes: `cwd` in query, URL-encoded, same admission check.
- Tiers declared in `packages/shared/src/route-tiers.ts` (completeness test).

Binary verdict rendered once globally. Not per folder. `cwd` does not change host-global answer.

## Env knobs

| Var | Default | Effect |
|---|---|---|
| `CODEGRAPH_BIN` | unset | Rung-1 binary override. |
| `CODEGRAPH_SYNC_DEBOUNCE_MS` | `800` | Write-hook debounce. |
| `CODEGRAPH_QUERY_TIMEOUT_MS` | `10000` | Per-query spawn bound. |
| `CODEGRAPH_RECONCILE_BUDGET_MS` | `3000` | Pre-explore reconcile budget. Timeout → stale. |
| `CODEGRAPH_LOCK_WAIT_MS` | `30000` | Background writer lock-wait bound. Non-negative int. |
| `CODEGRAPH_DIR` | `.codegraph` | Data dir name. Single safe segment only, else `.codegraph`. Holds locks, db, failure record. |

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
