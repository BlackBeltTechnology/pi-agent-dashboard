# Design

## Context

CodeGraph is zero-config and already honors `.gitignore`; `codegraph.json` (`exclude`/`include`/`deprioritize`) is its only project file. `codegraph-driver` is a pure CLI adapter (no pi imports) used by `codegraph-extension` and the `codegraph-plugin` server. `project-init` is a skill driven by `ask_user`, with stack detection and a Step 3c preview. See proposal.md for motivation.

## Goals / Non-Goals

**Goals:**
- One implementation of presets, dry scan, validate and write, used by both entry points.
- A new coding project ends `project-init` with a configured, indexed graph.

**Non-Goals:**
- Dashboard-side config, local overrides, or CodeGraph `deprioritize` tuning UI beyond a text list.
- Any change to `packages/kb`.

## Decisions

- **Helpers live in `codegraph-driver` (durable).** The skill cannot import TypeScript, so it reaches them through plugin routes (`GET /api/codegraph/config`, `GET /api/codegraph/config/preset`, `POST /api/codegraph/config/scan`, `PUT /api/codegraph/config`, all with `?cwd=` like the existing routes), tiered `observe`/`observe`/`operate`/`operate` in `packages/shared/src/route-tiers.ts`. `PUT` writes the file only; the index starts through the existing `POST /api/codegraph/init` job (so the job registry, status polling and error display work unchanged). The skill uses `pi-dashboard api ... --port` with the OpenSpec step's unreachable-dashboard fallback; 403 admission, a disabled plugin and 409 `exists` are notes, and 409 still starts the job. Rejected: duplicating logic in the skill text, a new package.
- **Config is the repo file only (durable).** Committed, reviewable. Writes read-merge-preserve every key; only the keys a save changes are validated, untouched keys pass through verbatim (CodeGraph tolerates bad entries and the wizard must not block on them); a symlinked file is refused and the replace is atomic. Rejected: dashboard-side store.
- **No init hold (durable).** An earlier draft held the first `init`. That needed a cross-process marker and a "coding project" notion the extension lacks, and broke headless sessions. Unconfigured projects index with defaults; the pill gets a separate "set up" control that opens `/folder/:cwd/codegraph?setup=1`.
- **Presets from marker files, inside the driver.** `detect-stack.ts` lives in `packages/extension` and has no monorepo notion. The driver resolves Monorepo / Node-TS / Python / empty from markers (Cargo `[workspace]` by line match). Presets are conservative: only conventional noise folders that exist (spec lists them), so `project-init` can write one without a review step.
- **Dry scan is approximate and safe.** `git ls-files` plus untracked-not-ignored, minus patterns, via `spawn.ts` (the only allowed spawner, see `no-direct-child-process.test.ts`); `include` is a gitignore-style pattern list, so it is matched against `git ls-files -o -i --exclude-standard`; built-in skipped directories are never counted and `exclude` wins. Patterns escaping the root are rejected, symlinks are not followed, the scan stops at 100,000 entries or 5 s and flags truncated counts. Rows are top-level folders plus folders named by a pattern. Exact numbers come from `status`.
- **Wizard save = PUT then `init` job.** `driver.init` inspects status and picks `init --yes` or `index`; a bare `index` exits 1 on an uninitialised folder. The installed `index` runs `CodeGraph.recreate` (a full rebuild that re-reads `codegraph.json`) but first stops the shared daemon and fails when a long-lived MCP writer owns the index; task 1.5 pins both with a test against the installed CLI. When a long-lived owner is live, save writes the config only and the panel says to rebuild after it stops. A save during an in-flight job queues exactly one follow-up job, because `startJob` otherwise coalesces onto the running one.
- **Locks (durable).** `inspectLock` reads `codegraph.lock` (plain pid) and the JSON `writer.pid` / `rebuild.pid` (`{pid, mode, ...}`) in the folder's own CodeGraph directory (`CODEGRAPH_DIR` only as a single safe segment, as CodeGraph validates it; the literal `.codegraph` in `indexActivity` and the extension's exclusions moves to one shared helper). Holder kind comes from `mode`: `rebuild`/`cleanup`/`handover` short-lived (note `index` writes both `rebuild.pid` and `writer.pid` mode `rebuild`), `daemon`/`direct`/`fallback` long-lived. `LOCK_RE` covers all CodeGraph lock messages. `codegraph unlock` walks up to ancestors and unlinks without a liveness check, so the driver removes stale lock files itself in the folder's own directory and calls `unlock` only for an initialized folder. Short-lived holders: background writers retry on `lock-held` with backoff (250 ms doubling to a 4 s cap) inside a bound (default 30 s), waiting outside the per-cwd lane so a foreground `sync` is not queued behind the wait. Long-lived holder: no wait, and the store polls it every 60 s. Foreground paths (`reconcile`, explore-triggered `sync`) make one attempt and never wait. Rejected: a global indexer service (new daemon).
- **Extension lifecycle changes.** `startInit` treats busy like `lock-held` (no failure count, no latch). `gate` routes a corruption signature from `status` to heal instead of returning an error. Both are tasks, not assumptions.
- **Self-heal (durable), narrow trigger.** All must hold: no live lock of any kind, `<cwd>/.codegraph/codegraph.db` present in that folder (the CLI walks up to ancestors, so an ancestor's index must not trigger it), and a `status` corruption signature. Timeouts, spawn errors and interrupted-but-valid indexes do not heal (the valid-interrupted case keeps today's `index` rebuild, existing `driver.test.ts`). Own-folder test: `status` walks up, so `init` and heal compare the reported project path to the folder; an uninitialized folder under an initialized ancestor gets `init --yes`, never `index`. Trigger also covers `status` reporting not initialized while the folder's own non-empty `codegraph.db` exists (not a SQLite file, schema missing), which otherwise makes `init` fail at the foreign-database check. Steps: move `db`, `-wal`, `-shm` aside, `init --yes`, verify `status`, delete the backup; on failure remove the failed build's files and restore. One automatic heal per failure, counted from the shared record, so the record lands before heal.
- **Failure record is a size-rotated JSONL file (rotate at 64 KB, keep one rotated file).** Extension and plugin are separate processes, so memory counters cannot be shared. One-line O_APPEND writes are atomic enough; rotation renames the file, never rewrites in place. It lives in `.codegraph/` (honouring `CODEGRAPH_DIR`), only when that directory already exists, so a failed `init` never creates a stray untracked directory. Writers also append `success` and `heal-attempt` entries; a failure shows only while newer than the latest success or `lastIndexed`, which also reconciles the plugin job registry's in-memory error with a build that succeeded in another process.
- **Row-state order is kept.** `denied` still outranks `not-installed` and `loading` outranks `missing`, as the tests pin; `busy` joins "running" and outranks `rebuildInProgress`, the store keeps polling a short-lived busy folder (slowly for a long-lived owner) and Retry stays usable. `buildStatus` also exposes `hasConfig` and the lock holder. The hint control sits next to the pill, never inside it (`SlotPill` is a button).
- **Docs.** `packages/docs-site/src/content/docs/openspec-packages/code-graph.mdx` already exists and is registered; it is updated, not duplicated (`docs-registry.test.ts` bijection).
- **Plugin load failure is diagnose-first.** The driver dependency is declared and the workspace symlink exists in the main checkout, so the cause of the logged `Cannot find package` is unconfirmed (worktree without install, packaged app, stale bundle). Group 6 reproduces it before changing anything.

## Seams under test

- `codegraph-driver` config API (presets, validate, merge-write, dry scan): catches pattern, preservation and path-escape bugs; misses real CodeGraph behaviour. Existing seam, extended.
- `codegraph-driver` writer wait and heal with fake lock, clock and spawn: catches retry-loop, bound and restore bugs; misses real SQLite corruption. Existing seam, extended.
- Plugin server routes: catches wiring, admission, tier and error mapping; misses UI. Existing seam.
- `project-init` skill text guard test (new, mirrors `project-init-openspec-skill-text.test.ts`; the existing test slices Step 6b to `## Step 7`, so that slice ends at `## Step 6c` in the same change): catches step removal, order change and mode guards; misses runtime behaviour.
- `codegraph-extension` lifecycle with a fake driver: catches busy-vs-failure, corruption routing to heal and non-waiting reconcile.
- `row-state` derivation: catches precedence between not-installed, failed, busy and hint. Existing seam.
- Rendered Code graph panel through Playwright (new: the wizard, hint, busy and save-during-job behaviour only exist in the rendered, polled UI): catches wiring between routes, store polling and DOM; misses CodeGraph internals.
- Driver failure record and CodeGraph directory helper (new: both are driver-internal modules shared by two processes, so a direct seam is the only way to test rotation, atomic appends and `CODEGRAPH_DIR` validation): catches rotation and race bugs; misses panel display.
- Plugin manifest/load test (existing `manifest.test.ts` family) for driver resolution, and the fake-codegraph contract in `fake-codegraph.ts` for installed-CLI behaviour (real-CLI check is task 1.5).

## Risks / Trade-offs


- [Preset too aggressive, hides real code] → dry-scan counts shown before save; user edits the lists.
- [Indexing a large new project slows init] → run as a background job through the writer queue; init reports start, not completion.
- [Users never see the hint] → the pill hint and project-init cover new projects; existing ones keep working with defaults.
- [Excluding whole extensions drops CI/compose files] → presets exclude only noise folders by default; this repo's own `codegraph.json` follows the same rule.
- [Lock wait blocks the per-cwd lane] → short bound, then "busy" with retry.
- [Heal races another process] → heal only with no live lock, inside the lane.

## Migration Plan

No data migration. Repos without `codegraph.json` behave as before. Rollback: remove the skill step; delete `codegraph.json` and re-run `index`.
