## 1. Driver config API

Blocked by: none

- [x] 1.1 Tests (seam: driver config API): validate rejects bad field types and patterns; merge-write preserves `extensions`/`webRoot`/`includeIgnored`; write refuses path escape and unconfirmed overwrite and replaces atomically
- [x] 1.2 Implement `codegraph-config.ts` (read, validate, merge-write) and export from `index.ts`
- [x] 1.3 Tests then implement marker-based presets (Monorepo, Node/TS, Python, empty) in the driver, no dependency on `packages/extension`
- [x] 1.4 Tests then implement the approximate dry scan (git via `spawn.ts`, walk fallback, `include` paths walked with root containment, no symlinks, caps)
- [x] 1.5 Test against the installed CLI: `index` re-reads `codegraph.json` and drops newly excluded files; it fails while a long-lived writer owns the index; no preset entry duplicates a built-in skip
- [x] 1.6 Test (test-plan #E1, L1) in `packages/codegraph-driver/src/__tests__/codegraph-config.test.ts` (seam: driver config API; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): `codegraph.json` with `extensions: {".lua":"lua"}`, `webRoot: "web"`, `exclude: []` · save `exclude: ["spike/"]` · written file has `extensions` and `webRoot` unchanged and `exclude == ["spike/"]`
- [x] 1.7 Test (test-plan #E2, L1) in `packages/codegraph-driver/src/__tests__/codegraph-config.test.ts` (seam: driver config API; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): `exclude: [""]`, `exclude: ["a"]`, `exclude: "a"` · validate each · first and third rejected naming `exclude`, second accepted
- [x] 1.8 Test (test-plan #E3, L1) in `packages/codegraph-driver/src/__tests__/codegraph-config.test.ts` (seam: driver config API; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): existing file with `webRoot: "/abs"` (tolerated by CodeGraph), save changes only `exclude` · save · save succeeds, `webRoot` stays `"/abs"`
- [x] 1.9 Test (test-plan #E4, L1) in `packages/codegraph-driver/src/__tests__/codegraph-config.test.ts` (seam: driver config API; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): root `/proj`, target resolving to `/other` · write · refused, no file at `/other`
- [x] 1.10 Test (test-plan #E5, L1) in `packages/codegraph-driver/src/__tests__/codegraph-config.test.ts` (seam: driver config API; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): file exists × `overwrite` absent / true · write · absent → 409 `exists`, file unchanged; true → file replaced atomically (rename, no partial file observable)
- [x] 1.11 Test (test-plan #E6, L1) in `packages/codegraph-driver/src/__tests__/codegraph-config.test.ts` (seam: driver config API; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): `codegraph.json` is a symlink to `/etc/hosts` · read for merge · refused, nothing written
- [x] 1.12 Test (test-plan #E7, L1) in `packages/codegraph-driver/src/__tests__/codegraph-presets.test.ts` (seam: driver config API; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): markers: `pnpm-workspace.yaml`; `package.json` only; `pyproject.toml`; `Cargo.toml` with `[workspace]`; none · resolve preset · Monorepo; Node/TS; Python; Monorepo; empty
- [x] 1.13 Test (test-plan #E8, L1) in `packages/codegraph-driver/src/__tests__/codegraph-presets.test.ts` (seam: driver config API; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): each preset against the installed CodeGraph defaults · compare · no preset entry equals a built-in skip or deprioritization
- [x] 1.14 Test (test-plan #E9, L1) in `packages/codegraph-driver/src/__tests__/codegraph-presets.test.ts` (seam: driver config API; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): `playwright-report/` absent from the project · resolve Node/TS preset · `exclude` omits `playwright-report/` (only existing folders proposed)
- [x] 1.15 Test (test-plan #E10, L1) in `packages/codegraph-driver/src/__tests__/codegraph-scan.test.ts` (seam: driver config API; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): 100,000 / 100,001 candidate files · scan · first complete, second `truncated: true` with count 100,000
- [x] 1.16 Test (test-plan #E11, L1) in `packages/codegraph-driver/src/__tests__/codegraph-scan.test.ts` (seam: driver config API; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): `openspec/changes/` added to `exclude` · re-scan · that folder's row is 0, `packages/` row unchanged
- [x] 1.17 Test (test-plan #E12, L1) in `packages/codegraph-driver/src/__tests__/codegraph-scan.test.ts` (seam: driver config API; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): gitignored `Tools/` listed in `include`, also listed in `exclude` · scan · `Tools/` count is 0 (exclude wins); without the `exclude`, count > 0
- [x] 1.18 Test (test-plan #E13, L1) in `packages/codegraph-driver/src/__tests__/codegraph-scan.test.ts` (seam: driver config API; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): pattern `../outside/` · scan · rejected, no walk outside root
- [x] 1.19 Test (test-plan #P2, L1) in `packages/codegraph-driver/src/__tests__/codegraph-scan.test.ts` (seam: driver config API; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): 100,000-entry fixture · scan stops at or before 5,000 ms (fake clock) and flags truncated
- [x] 1.20 Test (test-plan #X22, L1) in `packages/codegraph-driver/src/__tests__/codegraph-index-contract.test.ts` (seam: fake-codegraph contract; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): installed CLI · `index` after `exclude` edit · newly excluded files are absent from the index (fake-codegraph contract test; real-CLI check is task 1.5)

## 2. Plugin config routes

Blocked by: 1

- [x] 2.1 Tests (seam: plugin routes): all new routes take `?cwd=`; admission 403, 409 `exists` without `overwrite`, PUT never starts a job, read-only token refused on scan and PUT, save during a running job queues one follow-up `init`
- [x] 2.2 Implement routes in `codegraph-routes.ts` (including `hasConfig` and lock holder in `buildStatus`); the wizard and `project-init` start the index with `POST /api/codegraph/init`; make `driver.init` choose by the folder's own initialization, not an ancestor's
- [x] 2.2a Tests then implement the follow-up-job queue in the job registry
- [x] 2.3 Declare the routes in `packages/shared/src/route-tiers.ts` (`observe`, `observe`, `operate`, `operate`); run the route-tier completeness test
- [x] 2.4 Test (test-plan #E19, L1) in `packages/codegraph-driver/src/__tests__/driver-init-own-index.test.ts` (seam: driver writer wait and heal; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): folder uninitialized beneath an initialized ancestor (status walks up) · `driver.init` · runs `init --yes`, never `index`
- [x] 2.5 Test (test-plan #X13, L1) in `packages/codegraph-plugin/src/server/__tests__/job-registry-followup.test.ts` (seam: plugin server routes; exemplar `packages/codegraph-plugin/src/server/__tests__/job-registry.test.ts`): `sync` in flight, two saves · registry · exactly one follow-up `init` queued
- [x] 2.6 Test (test-plan #X14, L1) in `packages/codegraph-plugin/src/server/__tests__/codegraph-config-routes.test.ts` (seam: plugin server routes; exemplar `packages/codegraph-plugin/src/server/__tests__/codegraph-routes.test.ts`): `observe`-only token · `POST scan`, `PUT config` · both refused; GET config and preset allowed
- [x] 2.7 Test (test-plan #X15, L1) in `packages/codegraph-plugin/src/server/__tests__/codegraph-config-routes.test.ts` (seam: plugin server routes; exemplar `packages/codegraph-plugin/src/server/__tests__/codegraph-routes.test.ts`): folder not admitted · any config route · 403
- [x] 2.8 Test (test-plan #X16, L1) in `packages/codegraph-plugin/src/server/__tests__/codegraph-config-routes.test.ts` (seam: plugin server routes; exemplar `packages/codegraph-plugin/src/server/__tests__/codegraph-routes.test.ts`): route table · completeness test · the four routes declared with `observe`, `observe`, `operate`, `operate`
- [x] 2.9 Test (test-plan #X17, L1) in `packages/codegraph-plugin/src/server/__tests__/codegraph-config-routes.test.ts` (seam: plugin server routes; exemplar `packages/codegraph-plugin/src/server/__tests__/codegraph-routes.test.ts`): `writer.pid` mode `daemon`, live · save · config written, no job started, response says rebuild must wait

## 3. Panel wizard and states

Blocked by: 2, 5

- [x] 3.1 Tests (seam: `row-state` derivation): existing order kept (running or busy hides a stale error), `busy` and "owned by another process" added, hint last
- [x] 3.2 Implement the "set up" hint control next to the pill, not inside `SlotPill` (opens `?setup=1`) and the `busy` state (wire types, `job-registry.ts`, `row-state.ts`, `codegraph-store.ts` polling and retry guard, folder section and panel)
- [x] 3.3 Component tests: preset shown, approximate counts update on edit, save, reconfigure, wizard absent when no binary
- [x] 3.4 Update the accepted mockup so counts are labelled approximate, then implement the wizard UI in `codegraph-plugin` client with i18n strings and accessible controls, matching the accepted mockup
- [x] 3.5 Test (test-plan #E21, L1) in `packages/codegraph-plugin/src/client/__tests__/row-state-busy.test.ts` (seam: row-state derivation; exemplar `packages/codegraph-plugin/src/client/__tests__/row-state.test.ts`): `{denied, notInstalled, missing, loading, busy, rebuildInProgress, error, hint}` combinations · `deriveRowState` · existing order holds; busy beats rebuildInProgress and hides a stale error; hint last
- [x] 3.6 Test (test-plan #F1, L3) in `tests/e2e/codegraph-wizard.spec.ts` (seam: rendered Code graph panel (Playwright); exemplar `tests/e2e/access-provisioning.spec.ts`): unindexed folder, no `codegraph.json` · open wizard from the hint, pick Monorepo, edit exclude, Save · `PUT config` then `POST init` observed in that order; panel converges to "indexing" then an index state
- [x] 3.7 Test (test-plan #F2, L3) in `tests/e2e/codegraph-wizard.spec.ts` (seam: rendered Code graph panel (Playwright); exemplar `tests/e2e/access-provisioning.spec.ts`): no binary resolves · open the folder's Code graph page · install blocker shown, wizard not present
- [x] 3.8 Test (test-plan #F3, L3) in `tests/e2e/codegraph-wizard.spec.ts` (seam: rendered Code graph panel (Playwright); exemplar `tests/e2e/access-provisioning.spec.ts`): indexed folder, no `codegraph.json` · render folder row · hint control exists outside the pill element; pill shows the index state
- [x] 3.9 Test (test-plan #F4, L3) in `tests/e2e/codegraph-wizard.spec.ts` (seam: rendered Code graph panel (Playwright); exemplar `tests/e2e/access-provisioning.spec.ts`): `writer.pid` mode `daemon`, live pid · open page · row says another CodeGraph process (pid) owns the index, Retry stays enabled
- [x] 3.10 Test (test-plan #F5, L3) in `tests/e2e/codegraph-wizard.spec.ts` (seam: rendered Code graph panel (Playwright); exemplar `tests/e2e/access-provisioning.spec.ts`): short-lived lock released after 5 s · open page · "busy" converges to the index state without a failure shown
- [x] 3.11 Test (test-plan #F6, L3) in `tests/e2e/codegraph-wizard.spec.ts` (seam: rendered Code graph panel (Playwright); exemplar `tests/e2e/access-provisioning.spec.ts`): `sync` running · Save in wizard · exactly one follow-up `init` starts after the sync ends
- [x] 3.12 Manual check (test-plan: manual-only) F7: wizard at 375 px and 1200 px — human looks; [judgment: layout and contrast feel right; automatable parts covered by mock-check]

## 4. project-init step

Blocked by: 2

- [x] 4.1 Skill-text guard test (seam: `project-init-codegraph-skill-text.test.ts`): own `## Step 6c` section after 6b, in the preview, coding only, OpenSpec-style placement checks (root or non-git; not subdirectory or linked worktree), not gap-fill, notes for unreachable dashboard / 403 / 409 / missing binary, never fails init; update the Step 6b slice end in `project-init-openspec-skill-text.test.ts` to `## Step 6c` and keep it passing
- [x] 4.2 Edit `project-init/SKILL.md`: add Step 6c using `pi-dashboard api ... --port` (`?cwd=` URL-encoded on every call) with the OpenSpec-step fallback; no extra question; verify cwd admission for a freshly created directory and record the result
- [x] 4.3 Update `project-init/SKILL.md.AGENTS.md` row
- [x] 4.4 Test (test-plan #E20, L1) in `packages/extension/src/__tests__/project-init-codegraph-skill-text.test.ts` (seam: project-init skill-text guard; exemplar `packages/extension/src/__tests__/project-init-openspec-skill-text.test.ts`): skill text: repo root, non-git dir, subdirectory, linked worktree · read Step 6c table · root and non-git apply; subdirectory and worktree skip
- [x] 4.5 Test (test-plan #X18, L1) in `packages/extension/src/__tests__/project-init-codegraph-skill-text.test.ts` (seam: project-init skill-text guard; exemplar `packages/extension/src/__tests__/project-init-openspec-skill-text.test.ts`): skill text: binary missing, dashboard unreachable, plugin disabled, 403, 409 · read Step 6c · each yields a note; 409 keeps the file and still starts init; none fails the scaffold
- [x] 4.6 Test (test-plan #X19, L1) in `packages/extension/src/__tests__/project-init-codegraph-skill-text.test.ts` (seam: project-init skill-text guard; exemplar `packages/extension/src/__tests__/project-init-openspec-skill-text.test.ts`): skill text: profile docs, gap-fill mode, coding interactive · read Step 6c and preview · docs and gap-fill skip; coding runs and lists the step in the Step 3c preview with no extra question
- [x] 4.7 Test (test-plan #X20, L1) in `packages/extension/src/__tests__/project-init-openspec-skill-text.test.ts` (seam: project-init skill-text guard; exemplar `packages/extension/src/__tests__/project-init-openspec-skill-text.test.ts`): `project-init-openspec-skill-text.test.ts` after Step 6c is added · run · still passes with the Step 6b slice ending at `## Step 6c`

## 5. Failure resistance: locks

Blocked by: none

- [x] 5.1 Tests (seam: driver lock inspection with fake files): all three locks, JSON `writer.pid`/`rebuild.pid`, `mode` mapping (`rebuild` short, `daemon` long), `CODEGRAPH_DIR` single-segment validation, stale files removed by the driver, `unlock` only for an initialized folder
- [x] 5.2 Implement `inspectLock` over the three locks, the shared directory-name helper (replace the literals in `indexActivity` and the extension), and extend `LOCK_RE` to all CodeGraph lock messages
- [x] 5.3 Tests (seam: driver writer wait with fake clock and spawn): `lock-held` retried inside the bound, lock taken between check and spawn, bound expiry returns busy plus `busy-timeout`, long-lived holder never waited on, foreground paths make one attempt
- [x] 5.4 Implement `waitForWriter`; use it for plugin and extension background `init`/`index`; keep `reconcile` and explore `sync` single-attempt; waiting happens outside the per-cwd lane
- [x] 5.5 Tests (seam: extension lifecycle with fake driver) then implement: busy does not count as failure or latch in `startInit`
- [x] 5.6 Test (test-plan #E16, L1) in `packages/codegraph-driver/src/__tests__/locks.test.ts` (seam: driver writer wait and heal; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): `CODEGRAPH_DIR` = `..`, `/abs`, `a/b`, `custom` · resolve directory · first three fall back to `.codegraph`, `custom` is used
- [x] 5.7 Test (test-plan #E17, L1) in `packages/codegraph-driver/src/__tests__/writer-wait.test.ts` (seam: driver writer wait and heal; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): fake clock, live short-lived lock · wait loop · attempts at 250, 500, 1000, 2000, 4000, 4000 ms; stops at 30,000 ms
- [x] 5.8 Test (test-plan #E18, L1) in `packages/codegraph-driver/src/__tests__/locks.test.ts` (seam: driver writer wait and heal; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): `writer.pid` mode in {rebuild, cleanup, handover, daemon, direct, fallback} × pid live/dead · inspect · first three live → short-lived; next three live → long-lived; dead → stale
- [x] 5.9 Test (test-plan #P1, L1) in `packages/codegraph-extension/src/__tests__/reconcile-latency.test.ts` (seam: extension lifecycle; exemplar `packages/codegraph-extension/src/__tests__/latency-baseline.test.ts`): explore reconcile while a live lock is held, fake clock · reconcile returns within the 3,000 ms budget and issues 1 spawn
- [x] 5.10 Test (test-plan #X1, L1) in `packages/codegraph-driver/src/__tests__/writer-wait.test.ts` (seam: driver writer wait and heal; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): lock live at check, spawn returns `lock-held` · writer op · retry continues inside bound, no failure recorded
- [x] 5.11 Test (test-plan #X2, L1) in `packages/codegraph-driver/src/__tests__/writer-wait.test.ts` (seam: driver writer wait and heal; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): lock live for 31 s · wait loop · state busy with pid, one `busy-timeout` entry, no failure count increase
- [x] 5.12 Test (test-plan #X3, L1) in `packages/codegraph-extension/src/__tests__/lifecycle-busy.test.ts` (seam: extension lifecycle; exemplar `packages/codegraph-extension/src/__tests__/lifecycle.test.ts`): `init` ends busy · extension `startInit` · `failures` unchanged and a later call starts `init`
- [x] 5.13 Test (test-plan #X4, L1) in `packages/codegraph-driver/src/__tests__/locks.test.ts` (seam: driver writer wait and heal; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): stale `rebuild.pid` and `writer.pid`, dead pids · writer recovers · driver removes both files itself; `codegraph unlock` not called on an uninitialized folder
- [x] 5.14 Test (test-plan #X5, L1) in `packages/codegraph-driver/src/__tests__/locks.test.ts` (seam: driver writer wait and heal; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): live lock · recovery · no lock file removed, no `unlock` spawn

## 6. Failure resistance: record, heal, load failure

Blocked by: 5

- [x] 6.1 Tests then implement the failure record (size-rotated JSONL in the validated CodeGraph directory, only when it exists; `failure`, `success` and `heal-attempt` entries; logged once with cwd, op, code, exit, stderr tail) and its panel display, including reconciling the job registry's in-memory error against a newer success
- [x] 6.2 Tests (seam: driver heal with fake fs and spawn) then implement heal: preconditions (no live lock, own `.codegraph/codegraph.db`, corruption signature), move `db`/`-wal`/`-shm`, `init --yes`, verify `status`, delete backup; on failure remove failed files and restore; also the not-a-SQLite-file and schema-missing cases; one heal per failure from the record; interrupted-valid index keeps the `index` path (existing `driver.test.ts` stays green)
- [x] 6.2a Tests (seam: extension lifecycle with fake driver) then implement: `gate` routes a corruption or not-initialized-with-own-db result to heal instead of returning an error
- [x] 6.3 Reproduce the `Cannot find package '@blackbelt-technology/pi-dashboard-codegraph-driver'` plugin load failure (worktree without install, packaged app or stale bundle), record the cause, then fix it with a startup resolution test
- [x] 6.4 Test (test-plan #E14, L1) in `packages/codegraph-driver/src/__tests__/failure-record.test.ts` (seam: driver failure record and directory helper; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): record at 65,535 bytes · append an entry taking it past 65,536 · one `.1` file exists and the new entry starts a fresh file
- [x] 6.5 Test (test-plan #E15, L1) in `packages/codegraph-driver/src/__tests__/failure-record.test.ts` (seam: driver failure record and directory helper; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): `.codegraph/` absent · writer fails · failure logged, directory not created
- [x] 6.6 Test (test-plan #X6, L1) in `packages/codegraph-driver/src/__tests__/heal.test.ts` (seam: driver writer wait and heal; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): own db present/absent × lock live/none × status {malformed, timeout, not-initialized, ok} · writer · heal only when no lock, own db present and status malformed or not-initialized; never on timeout; never when only an ancestor has a db
- [x] 6.7 Test (test-plan #X7, L1) in `packages/codegraph-driver/src/__tests__/heal.test.ts` (seam: driver writer wait and heal; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): heal rebuild fails after creating new `-wal`/`-shm` · heal · failed files removed, backup (db, wal, shm) restored, state "index failed" with stderr
- [x] 6.8 Test (test-plan #X8, L1) in `packages/codegraph-driver/src/__tests__/heal.test.ts` (seam: driver writer wait and heal; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): heal succeeds · verify · backup deleted only after `status` verifies
- [x] 6.9 Test (test-plan #X9, L1) in `packages/codegraph-driver/src/__tests__/heal.test.ts` (seam: driver writer wait and heal; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): one failure already followed by a `heal-attempt` entry · next writer · no second heal
- [x] 6.10 Test (test-plan #X10, L1) in `packages/codegraph-driver/src/__tests__/heal.test.ts` (seam: driver writer wait and heal; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): not-ready but valid index · writer · uses `index` (existing `driver.test.ts` case)
- [x] 6.11 Test (test-plan #X11, L1) in `packages/codegraph-driver/src/__tests__/failure-record.test.ts` (seam: driver failure record and directory helper; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): plugin holds in-memory error, extension appends `success` newer than it · read status · no failure shown
- [x] 6.12 Test (test-plan #X12, L1) in `packages/codegraph-driver/src/__tests__/failure-record.test.ts` (seam: driver failure record and directory helper; exemplar `packages/codegraph-driver/src/__tests__/driver.test.ts`): two processes append concurrently, 200 lines each · read · 400 valid JSON lines, none torn
- [x] 6.13 Test (test-plan #X21, L1) in `packages/codegraph-plugin/src/__tests__/plugin-load.test.ts` (seam: plugin manifest/load test; exemplar `packages/codegraph-plugin/src/__tests__/manifest.test.ts`): plugin entry imported from a worktree-shaped layout · load · driver resolves, no `Cannot find package`

## 7. Docs and ship

Blocked by: 1, 2, 3, 4, 5, 6

- [x] 7.1 Update `packages/docs-site/src/content/docs/openspec-packages/code-graph.mdx` (wizard, `codegraph.json`, states); keep `docs-registry.test.ts` green
- [x] 7.2 Delegate `docs/codegraph-code-plane.md` update to DocScribe
- [x] 7.3 Run quality ratchet and full tests, then restart server and rebuild client (ratchet, full tests and build run; server restart left to the operator)
- [x] 7.4 Archive the change after the project's review requirements are satisfied
- [x] 7.5 Verify the archived result
