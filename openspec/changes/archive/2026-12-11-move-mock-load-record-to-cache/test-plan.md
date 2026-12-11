# Test Plan — move-mock-load-record-to-cache

Stage: design   Generated: 2026-12-10

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | mockup-site-load-budget: Load record (Passing check) | EP | L1 | automated | Open mock `2026-12-01-a` under `openspec/changes/foo/mockups/2026-12-01-a/` containing only `mock.tsx` | `mock-check 2026-12-01-a` passes within budget | Exits 0; `<root>/node_modules/.vite-mock-site/<rootId>/load/2026-12-01-a.json` exists as a regular file with `pass: true` and matching `hash`; `readdirSync(mockDir)` equals `["mock.tsx"]` (no `load.json` or temp files inside `mockDir`) |
| E2 | mockup-site-load-budget: Moved mock keeps its record | state-transition | L1 | automated | Unchanged mock `2026-12-01-a` in `mockups/2026-12-01-a` with a passing cached record under `<root>/node_modules/.vite-mock-site/<rootId>/load/2026-12-01-a.json` | `moveMockDir` moves it to `openspec/changes/foo/mockups/2026-12-01-a` within the same checkout, then `mock-decide accept 2026-12-01-a` runs | `mock-decide accept` exits 0 and writes `decision.json` with `status: "accepted"` without re-running `mock-check` |
| E3 | mockup-site-load-budget: What the load record hash covers | EP | L1 | automated | Mock `2026-12-01-a` containing `mock.tsx` and a data file `load.json`, with a passing cached record | Edit `mockDir/load.json`, then run `mock-decide accept 2026-12-01-a` | Exits 1 with a one-line message naming `mock-check 2026-12-01-a` (stale hash); no `decision.json` written |
| E4 | design.md D1: Per-root isolation across symlinked `node_modules` | decision-table | L1 | automated | Two fixture roots `rootA` and `rootB` whose `node_modules` both symlink to the same shared `node_modules`, both owning mock id `2026-12-01-a` with distinct `mock.tsx` bodies | `writeLoadRecord` for `rootA` then `rootB`; call `loadRecordProblem` on both; tear down `rootA` via `rmFixtureRoot(rootA)` | Both `loadRecordProblem` calls return `null` before teardown; after `rmFixtureRoot(rootA)`, `rootA`'s `<rootId>` dir is removed while `loadRecordProblem(rootB, ...)` still returns `null` |
| E5 | design.md D2: Bare project without `node_modules/` | BVA | L1 | automated | Temp project root with no `node_modules/` directory and mock `2026-12-01-a` | `writeLoadRecord(root, "2026-12-01-a", mockDir, passing)` | Creates `<root>/node_modules/.vite-mock-site/<rootId>/load/2026-12-01-a.json` and `loadRecordProblem(root, "2026-12-01-a", mockDir)` returns `null` |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | mockup-site-load-budget: Load record (valid `<id>`) | EP+BVA | L1 | automated | Invalid mock ids `"../escape"`, `"2026-12-01-a/nested"`, `"not-a-date-slug"` | Call `loadRecordPath`, `writeLoadRecord`, and `loadRecordProblem` | `loadRecordPath` and `writeLoadRecord` throw naming invalid mock id and write nothing; `loadRecordProblem` returns a non-null problem string without throwing |
| X2 | mockup-site-load-budget: Load record (symlink refused on write) | fault-injection | L1 | automated | Each of `.vite-mock-site`, `<rootId>`, `load`, and `<id>.json` under `<root>/node_modules/` is a symlink to an external dir/file | Call `writeLoadRecord(root, "2026-12-01-a", mockDir, passing)` | Throws refusing symlink for all 4 positions; external target is untouched |
| X3 | mockup-live-component-site: Agent decision CLI (symlink refused on accept) | fault-injection | L1 | automated | Each of `.vite-mock-site`, `<rootId>`, `load`, and `<id>.json` under `<root>/node_modules/` is a symlink resolving to a valid passing record | Run `mock-decide accept 2026-12-01-a` | Exits 1 with a one-line message naming `mock-check 2026-12-01-a`; no `decision.json` written; external target untouched |
| X4 | mockup-live-component-site: Agent decision CLI (`ENOTDIR` ancestor) | fault-injection | L1 | automated | `<root>/node_modules/.vite-mock-site` (and separately `<rootId>` and `load`) is a regular file instead of a directory | Run `mock-decide accept 2026-12-01-a` | Exits 1 cleanly with a one-line message naming `mock-check 2026-12-01-a` (no uncaught `ENOTDIR` exception); no `decision.json` written |
| X5 | mockup-live-component-site: Agent decision CLI (legacy `<mockDir>/load.json` ignored) | fault-injection | L1 | automated | Mock `2026-12-01-a` has only a passing `<mockDir>/load.json` and no cached record under `node_modules/.vite-mock-site/<rootId>/load/` | Run `mock-decide accept 2026-12-01-a` | Exits 1 with a one-line message naming `mock-check 2026-12-01-a`; no `decision.json` written |

---

## Coverage summary

- Requirements covered: 3/3 (Load record, What the load record hash covers, Agent decision CLI)
- Scenarios by class: edge 5 · perf 0 · frontend 0 · error 5
- Scenarios by level: L1 10 · L2 0 · L3 0
- Scenarios by disposition: automated 10 · manual-only 0

## New infra needed

- none
