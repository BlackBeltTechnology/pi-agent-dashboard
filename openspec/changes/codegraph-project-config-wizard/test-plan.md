# Test Plan — codegraph-project-config-wizard

Stage: design   Generated: 2026-12-12

Levels from the resolved pipeline config: L1 = `packages/*/**/__tests__/*.test.ts` (vitest), L3 = `tests/e2e/*.spec.ts`. No `.test.tsx` glob exists in L1, so client logic is tested as pure `.test.ts`; rendered behaviour goes to L3.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | project-config: config is repo-root file | EP | L1 | automated | `codegraph.json` with `extensions: {".lua":"lua"}`, `webRoot: "web"`, `exclude: []` | save `exclude: ["spike/"]` | written file has `extensions` and `webRoot` unchanged and `exclude == ["spike/"]` |
| E2 | project-config: validated and written safely | BVA | L1 | automated | `exclude: [""]`, `exclude: ["a"]`, `exclude: "a"` | validate each | first and third rejected naming `exclude`, second accepted |
| E3 | project-config: validated and written safely | EP | L1 | automated | existing file with `webRoot: "/abs"` (tolerated by CodeGraph), save changes only `exclude` | save | save succeeds, `webRoot` stays `"/abs"` |
| E4 | project-config: validated and written safely | EP | L1 | automated | root `/proj`, target resolving to `/other` | write | refused, no file at `/other` |
| E5 | project-config: validated and written safely | decision-table | L1 | automated | file exists × `overwrite` absent / true | write | absent → 409 `exists`, file unchanged; true → file replaced atomically (rename, no partial file observable) |
| E6 | project-config: read refuses symlink | EP | L1 | automated | `codegraph.json` is a symlink to `/etc/hosts` | read for merge | refused, nothing written |
| E7 | project-config: presets | decision-table | L1 | automated | markers: `pnpm-workspace.yaml`; `package.json` only; `pyproject.toml`; `Cargo.toml` with `[workspace]`; none | resolve preset | Monorepo; Node/TS; Python; Monorepo; empty |
| E8 | project-config: presets | EP | L1 | automated | each preset against the installed CodeGraph defaults | compare | no preset entry equals a built-in skip or deprioritization |
| E9 | project-config: presets | EP | L1 | automated | `playwright-report/` absent from the project | resolve Node/TS preset | `exclude` omits `playwright-report/` (only existing folders proposed) |
| E10 | project-config: dry scan | BVA | L1 | automated | 100,000 / 100,001 candidate files | scan | first complete, second `truncated: true` with count 100,000 |
| E11 | project-config: dry scan | EP | L1 | automated | `openspec/changes/` added to `exclude` | re-scan | that folder's row is 0, `packages/` row unchanged |
| E12 | project-config: dry scan | EP | L1 | automated | gitignored `Tools/` listed in `include`, also listed in `exclude` | scan | `Tools/` count is 0 (exclude wins); without the `exclude`, count > 0 |
| E13 | project-config: dry scan | EP | L1 | automated | pattern `../outside/` | scan | rejected, no walk outside root |
| E14 | code-plane: failure record | BVA | L1 | automated | record at 65,535 bytes | append an entry taking it past 65,536 | one `.1` file exists and the new entry starts a fresh file |
| E15 | code-plane: failure record | EP | L1 | automated | `.codegraph/` absent | writer fails | failure logged, directory not created |
| E16 | code-plane: failure record | EP | L1 | automated | `CODEGRAPH_DIR` = `..`, `/abs`, `a/b`, `custom` | resolve directory | first three fall back to `.codegraph`, `custom` is used |
| E17 | code-plane: lock backoff | BVA | L1 | automated | fake clock, live short-lived lock | wait loop | attempts at 250, 500, 1000, 2000, 4000, 4000 ms; stops at 30,000 ms |
| E18 | code-plane: lock inspection | decision-table | L1 | automated | `writer.pid` mode in {rebuild, cleanup, handover, daemon, direct, fallback} × pid live/dead | inspect | first three live → short-lived; next three live → long-lived; dead → stale |
| E19 | code-plane: init follows own index | EP | L1 | automated | folder uninitialized beneath an initialized ancestor (status walks up) | `driver.init` | runs `init --yes`, never `index` |
| E20 | project-init: placement | decision-table | L1 | automated | skill text: repo root, non-git dir, subdirectory, linked worktree | read Step 6c table | root and non-git apply; subdirectory and worktree skip |
| E21 | code-plane: row state | decision-table | L1 | automated | `{denied, notInstalled, missing, loading, busy, rebuildInProgress, error, hint}` combinations | `deriveRowState` | existing order holds; busy beats rebuildInProgress and hides a stale error; hint last |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | code-plane: foreground never waits | tail-latency | L1 | automated | explore reconcile while a live lock is held, fake clock | reconcile returns within the 3,000 ms budget and issues 1 spawn | single call |
| P2 | project-config: dry scan | threshold | L1 | automated | 100,000-entry fixture | scan stops at or before 5,000 ms (fake clock) and flags truncated | single call |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | project-config: panel wizard | state-transition | L3 | automated | unindexed folder, no `codegraph.json` | open wizard from the hint, pick Monorepo, edit exclude, Save | `PUT config` then `POST init` observed in that order; panel converges to "indexing" then an index state |
| F2 | project-config: panel wizard | EP | L3 | automated | no binary resolves | open the folder's Code graph page | install blocker shown, wizard not present |
| F3 | code-plane: setup hint | state-transition | L3 | automated | indexed folder, no `codegraph.json` | render folder row | hint control exists outside the pill element; pill shows the index state |
| F4 | code-plane: long-lived holder | state-transition | L3 | automated | `writer.pid` mode `daemon`, live pid | open page | row says another CodeGraph process (pid) owns the index, Retry stays enabled |
| F5 | code-plane: busy | state-transition | L3 | automated | short-lived lock released after 5 s | open page | "busy" converges to the index state without a failure shown |
| F6 | code-plane: save during job | state-transition | L3 | automated | `sync` running | Save in wizard | exactly one follow-up `init` starts after the sync ends |
| F7 | wizard visual quality (dark and light, phone) | visual/subjective | — | manual-only | wizard at 375 px and 1200 px | human looks | [judgment: layout and contrast feel right; automatable parts covered by mock-check] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | code-plane: waiting not failure | fault-injection (race) | L1 | automated | lock live at check, spawn returns `lock-held` | writer op | retry continues inside bound, no failure recorded |
| X2 | code-plane: waiting not failure | fault-injection (delay) | L1 | automated | lock live for 31 s | wait loop | state busy with pid, one `busy-timeout` entry, no failure count increase |
| X3 | code-plane: lifecycle busy | state-transition | L1 | automated | `init` ends busy | extension `startInit` | `failures` unchanged and a later call starts `init` |
| X4 | code-plane: locks | fault-injection | L1 | automated | stale `rebuild.pid` and `writer.pid`, dead pids | writer recovers | driver removes both files itself; `codegraph unlock` not called on an uninitialized folder |
| X5 | code-plane: locks | fault-injection | L1 | automated | live lock | recovery | no lock file removed, no `unlock` spawn |
| X6 | code-plane: self-heal | decision-table | L1 | automated | own db present/absent × lock live/none × status {malformed, timeout, not-initialized, ok} | writer | heal only when no lock, own db present and status malformed or not-initialized; never on timeout; never when only an ancestor has a db |
| X7 | code-plane: self-heal | fault-injection (abort) | L1 | automated | heal rebuild fails after creating new `-wal`/`-shm` | heal | failed files removed, backup (db, wal, shm) restored, state "index failed" with stderr |
| X8 | code-plane: self-heal | state-transition | L1 | automated | heal succeeds | verify | backup deleted only after `status` verifies |
| X9 | code-plane: self-heal | state-transition | L1 | automated | one failure already followed by a `heal-attempt` entry | next writer | no second heal |
| X10 | code-plane: interrupted valid index | EP | L1 | automated | not-ready but valid index | writer | uses `index` (existing `driver.test.ts` case) |
| X11 | code-plane: failure record | state-transition | L1 | automated | plugin holds in-memory error, extension appends `success` newer than it | read status | no failure shown |
| X12 | code-plane: failure record | fault-injection | L1 | automated | two processes append concurrently, 200 lines each | read | 400 valid JSON lines, none torn |
| X13 | code-plane: save during job | state-transition | L1 | automated | `sync` in flight, two saves | registry | exactly one follow-up `init` queued |
| X14 | project-config: routes | EP | L1 | automated | `observe`-only token | `POST scan`, `PUT config` | both refused; GET config and preset allowed |
| X15 | project-config: routes | EP | L1 | automated | folder not admitted | any config route | 403 |
| X16 | project-config: route tiers | EP | L1 | automated | route table | completeness test | the four routes declared with `observe`, `observe`, `operate`, `operate` |
| X17 | project-config: save with long-lived owner | fault-injection | L1 | automated | `writer.pid` mode `daemon`, live | save | config written, no job started, response says rebuild must wait |
| X18 | project-init: step never fails scaffold | decision-table | L1 | automated | skill text: binary missing, dashboard unreachable, plugin disabled, 403, 409 | read Step 6c | each yields a note; 409 keeps the file and still starts init; none fails the scaffold |
| X19 | project-init: modes | decision-table | L1 | automated | skill text: profile docs, gap-fill mode, coding interactive | read Step 6c and preview | docs and gap-fill skip; coding runs and lists the step in the Step 3c preview with no extra question |
| X20 | project-init: existing test | EP | L1 | automated | `project-init-openspec-skill-text.test.ts` after Step 6c is added | run | still passes with the Step 6b slice ending at `## Step 6c` |
| X21 | code-plane: plugin loads with driver | fault-injection | L1 | automated | plugin entry imported from a worktree-shaped layout | load | driver resolves, no `Cannot find package` |
| X22 | project-config: index owned/ignored behaviour | EP | L1 | automated | installed CLI | `index` after `exclude` edit | newly excluded files are absent from the index (fake-codegraph contract test; real-CLI check is task 1.5) |

---

## Seams

See design.md `## Seams under test` (confirmed with the user: rendered panel via Playwright and the driver failure record/directory helper were added as new seams).

## Coverage summary

- Requirements covered: 15/15 (project-config 6, code-plane 8, project-init 2 counted by requirement; unconfigured-hint, locks, wait, lifecycle, heal, record, init-own-index, save-during-job, plugin-load)
- Scenarios by class: edge 21 · perf 2 · frontend 7 · error 22
- Scenarios by level: L1 45 · L3 6
- Scenarios by disposition: automated 51 · manual-only 1

## New infra needed

- none (a `fake-codegraph.ts` already exists in `packages/codegraph-driver/src/__tests__/`; L3 specs follow `tests/e2e/access-provisioning.spec.ts`)
