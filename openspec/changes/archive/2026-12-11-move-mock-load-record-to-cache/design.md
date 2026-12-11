# Design

## Context

See `proposal.md` — Why.

All other ephemeral mock-site artifacts already live under `<projectRoot>/node_modules/.vite-mock-site/` (`GENERATED_ROOT_DIR` in `packages/mockup-loop/src/mock-site/root-id.mjs:11`, re-exported as `GENERATED_DIR` in `packages/mockup-loop/src/mock-site/env.mjs:31`):
- Per-root Vite optimizer cache, start lock, and `site-<port>.json` proof files: `cacheDirOf(root)` = `<projectRoot>/node_modules/.vite-mock-site/<rootId>/` (`packages/mockup-loop/src/mock-site/root-id.mjs:26`).
- Scripted-pane thumbnails: `node_modules/.vite-mock-site/thumbs/` (`packages/mockup-loop/src/mock-site/thumbs.mjs:18`).
- Recorded loop videos: `node_modules/.vite-mock-site/videos/` (`packages/mockup-loop/src/mock-site/headless.mjs:99`).

In tests, `makeFixture()` and `makeServableFixture()` (`packages/mockup-loop/src/__tests__/mock-site-fixture.ts:11`) symlink `<fixtureRoot>/node_modules` → `<repoRoot>/node_modules`, and `rmFixtureRoot()` (`packages/mockup-loop/src/__tests__/mock-site-fake-launcher.ts:147-150`) removes `cacheDirOf(root)` on teardown.

`packages/mockup-loop/src/mock-site/load-record.mjs` was the only writer that placed an ephemeral gitignored file (`load.json`) inside the mock directory (`openspec/changes/<change>/mockups/<id>/load.json`).

## Goals / Non-Goals

**Goals:**
- Ensure `mock-check` never writes any file inside `openspec/changes/` or `mockups/`.
- Keep per-root isolation when `node_modules` is symlinked (tests and shared-`node_modules` setups).
- Keep the existing `mock-decide accept` load-budget gate, content hashing, atomic write, symlink refusal, and same-project moved-mock invariance intact.
- Require zero per-project `.gitignore` rules for load records.

**Non-Goals:**
- Changing `openspec` CLI change enumeration or `computeSchemaStatus` (`packages/server/src/openspec/workflow-schema-status.ts:242`) to ignore ghost directories — leaving ghost directories behind would still confuse `openspec list` and `git status --ignored`.
- Migrating existing `<mockDir>/load.json` files automatically at runtime (already-accepted mocks keep their committed `decision.json`; re-opened mocks re-run `mock-check`).
- Carrying load records across separate git checkouts/worktrees (the old `load.json` was gitignored and never travelled across checkouts either).

## Decisions

### D1. Store load records at `<projectRoot>/node_modules/.vite-mock-site/<rootId>/load/<id>.json`
- **Rationale**: Scoping under `cacheDirOf(root)` (`packages/mockup-loop/src/mock-site/root-id.mjs:26`) isolates every project root, worktree, and test fixture even when `<root>/node_modules` is symlinked to a shared `node_modules`. `rmFixtureRoot()` already deletes `cacheDirOf(root)` (and `mock-site-server.test.ts` teardowns at lines 61–62 and 142–143 will be updated from raw `fs.rmSync(root, ...)` to `rmFixtureRoot(root)`), so tests never leak files into the repo's `node_modules/`. `node_modules/` is already gitignored in Node/Vite projects (the same assumption already made by `env.mjs`, `root-id.mjs`, `thumbs.mjs`, and `headless.mjs:videoPath`), so no file is ever left inside `openspec/changes/<change>/` when a change is archived and merged. Because `mock.id` is unique across coexisting mock roots of a project (`packages/mockup-loop/src/mock-site/discover.mjs:55`), moving a mock from `mockups/<id>/` to `openspec/changes/<change>/mockups/<id>/` within the same checkout preserves `rootId`, `<id>`, and `hashMockDir(mock.dir)`, so the cached record continues to match without moving or rewriting anything.
- **Alternatives considered**:
  - Unscoped `<projectRoot>/node_modules/.vite-mock-site/load/<id>.json`: leaks across symlinked `node_modules` in test fixtures (`mock-site-fixture.ts:11`) and races between concurrent fixtures reusing the same mock id.
  - `.pi/mock-site-load/<id>.json`: requires a new `.gitignore` entry in every adopting project and splits mock-site caches across two locations.
  - Cleanup hook in `ship-it`/`ship-change` post-merge: only runs on automated pipeline pulls, not manual `git pull` or teammate checkouts.

### D2. `load-record.mjs` API and symmetric symlink safety
- Export `loadDir(root)` (`path.join(cacheDirOf(root), "load")`) and `loadRecordPath(root, id)` (validates `MOCK_ID_RE.test(id)` from `packages/mockup-loop/src/mock-site/refs.mjs` and throws on invalid ids so path traversal is impossible).
- Share a helper `assertNoCacheSymlinks(root, file)` that checks `fs.lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink()` on every segment at or below `.vite-mock-site`:
  1. `path.join(path.resolve(root), GENERATED_ROOT_DIR)` (`.vite-mock-site`)
  2. `cacheDirOf(root)` (`<rootId>`)
  3. `loadDir(root)` (`load`)
  4. `file` (`<id>.json`)
  Note: `<root>/node_modules` itself is intentionally NOT refused if it is a symlink, because test fixtures (`mock-site-fixture.ts:11`) symlink `node_modules`.
- Update `writeLoadRecord(root, id, mockDir, r)`:
  - Validates `id`, calls `assertNoCacheSymlinks(root, file)`, creates `loadDir(root)` via `fs.mkdirSync(..., { recursive: true })`, re-checks `assertNoCacheSymlinks(root, file)`, writes atomically via `.<id>.json.tmp-<pid>-<seq>` (`flag: "wx"`) + `renameSync`, and cleans up the temp file in `finally`.
- Update `loadRecordProblem(root, id, mockDir)`:
  - Validates `id` (returns a problem string if invalid), checks `assertNoCacheSymlinks(root, file)` (returns a problem string if any segment is a symlink, and catches `lstatSync` errors such as `ENOTDIR` when an ancestor is a regular file so `mock-decide accept` never crashes with an uncaught exception), checks `lstatSync(file)` is a regular file, parses JSON, checks `rec?.pass === true`, and compares `rec.hash === hashMockDir(mockDir).hash`.
- Both production callers (`packages/mockup-loop/src/mock-site/headless.mjs:239` and `packages/mockup-loop/src/mock-site/cli.mjs:86`) already have `root`, `mock.id`, and `mock.dir`.

### D3. Clean break from `<mockDir>/load.json` and `.gitignore`
- Drop `rel === "load.json"` from `hashMockDir`'s `skip` predicate (keep only `decision.json` and `.*.tmp-*`) so no real mock file named `load.json` is permanently excluded from hashing.
- `loadRecordProblem` does **not** fall back to `<mockDir>/load.json`, keeping one source of truth.
- Remove `**/mockups/**/load.json` from `.gitignore` so no future tool can silently hide untracked files inside `openspec/changes/<change>/mockups/`.

## Risks / Trade-offs

- [Teammates or other checkouts with leftover `<mockDir>/load.json` files see them as untracked after `.gitignore` drops `**/mockups/**/load.json`] → Desirable: it surfaces existing ghost directories so they are deleted instead of silently triggering `Workflow schema: N change not pinned`. Clean all 5 leftover files in this checkout during apply (`add-provider-completion-test`, `add-bag-mode-plugin`, `dashboard-grant-pipeline-trust`, `add-context-manager-skill-search`, `package-registered-provider-loading`).
- [Moving an unaccepted mock across two separate checkouts/worktrees does not carry its cached load record] → Same behaviour as before (the old `load.json` was gitignored); run `mock-check <id>` in the target checkout before `mock-decide accept`.
- [Stale `<id>.json` files remain in `node_modules/.vite-mock-site/<rootId>/load/` after a mock is deleted or archived] → Each file is ~1 KB and shares the same build-cache lifecycle as `thumbs/` and `videos/` (cleared when `node_modules` or `.vite-mock-site` is removed). `MOCK_ID_RE` (`yyyy-mm-dd-slug`) + `hashMockDir(mockDir)` prevents accidental collision across distinct mocks.
- [A temp/bare project without `node_modules/` yet] → `writeLoadRecord` calls `fs.mkdirSync(loadDir(root), { recursive: true })`, matching `thumbs.mjs` and `videoPath`.
