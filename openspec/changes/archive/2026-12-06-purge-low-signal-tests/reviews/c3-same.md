# c3 adversarial review — openspec/changes/purge-low-signal-tests

Scope: proposal.md, design.md, tasks.md, inventory.md, specs/{affected-test-selection,ci-cd-pipeline,parallel-test-execution}/spec.md, checked against CONTRACT.md, /tmp/pls-c3.md and the repo (read-only).

## Findings

### 1. major — `--full` diff resolution has no input mechanism; the CI label path passes no base
**Finding.** D4 says: "on a pull-request event `--full` also resolves the diff from the same base/merge-base inputs the affected path uses". The `ci:full` label path does not receive those inputs. Only the affected PR branch passes `--base "origin/$BASE_REF" --merge-base`; the label branch runs `--full --reason …` with no base. The selector has no way to know it is on a PR. `parseArgs` reads only argv (`scripts/select-affected-tests.mjs:29-40`). `--full` short-circuits to `{ full: reason }` (`:188`). Tasks 1.3 and 2.2 do not change the `ci.yml` select step. So either the selector silently starts reading `GITHUB_EVENT_NAME`/`GITHUB_BASE_REF`, or the edited-file guarantee (owner decision, CONTRACT item 1) is never met on `ci:full` PRs.

Reading those env vars has a second cost. The selector's own CLI tests (`scripts/__tests__/select-affected-tests.test.mjs`, e.g. E19 at :358) run inside PR CI, where Actions sets both variables. Their output would then depend on the environment, which breaks the "Deterministic output" scenario (`openspec/specs/affected-test-selection/spec.md:22-24`).

**Evidence.** `.github/workflows/ci.yml:72-79`; `scripts/select-affected-tests.mjs:29-40,188`; design D4; tasks 1.3, 2.2.

**Fix.** Name the mechanism in D4 and in the MODIFIED "Maintainers can force a full run". The explicit option is better: the label branch passes `--full --base "origin/$BASE_REF" --merge-base`, and the selector resolves the diff when `--full` comes with `--base`. Add a ci.yml select-step edit to task 1.3, plus a contract-test pin. Add selector tests for: `--full` + `--base` keeps an edited slow file; `--full` without a base drops the tier; a resolution failure drops the tier and the reason says so.

### 2. major — D20 is the only verifier of a main-spec scenario (the design's own stop rule says keep it)
**Finding.** `packages/shared/src/dashboard-plugin/__tests__/shell-headless-slot.test.ts` (D20, status `delete`) is the only test that asserts `SLOT_DEFINITIONS["shell-headless"]` has multiplicity `many` and payload tier `react-only`. That is exactly the dashboard-shell-slots scenario "Slot definition exists". No other test reads `SLOT_DEFINITIONS["shell-headless"]`. `git grep` finds `SLOT_DEFINITIONS` only in this file, its siblings D35/D76, `file-handler-slot`, `plugin-registry-populated` (key-set only) and `manifest-discoverability`. The runtime `shell-headless-slot.test.tsx` renders two claims, but never asserts the descriptor. The D7 stop rule and task 4.1 say a sole spec verifier is `KEPT`, so the inventory row contradicts both the design and CONTRACT item 2.

**Evidence.** `openspec/specs/dashboard-shell-slots/spec.md:945-962`; `packages/shared/src/dashboard-plugin/__tests__/shell-headless-slot.test.ts:10-17`; `packages/dashboard-plugin-runtime/src/__tests__/shell-headless-slot.test.tsx:18-21`.

**Fix.** Mark D20 `KEPT: sole spec verifier`. Recount the funnel (53 → 52) everywhere it appears.

### 3. major — `npm test` "Single command still covers everything" is contradicted and not modified
**Finding.** `parallel-test-execution` requirement "Real-process tests run in a dedicated low-concurrency phase" has this scenario: `npm test` ⇒ "every test collected by either phase SHALL have executed exactly once …, except `*.budget.test.*` files". After this change, local `npm test` skips every slow-tier file. That is a second exception the requirement does not allow. Because the exclusion is a CLI flag, the file is technically "not collected", but that only satisfies the sentence through a loophole; it is not what the requirement means.

D1 avoids touching this requirement because `migrate-budget-assertions` also MODIFIES it, and its delta keeps the same wording. If both changes land, the merged main spec still says `npm test` covers everything except budget files.

**Evidence.** `openspec/specs/parallel-test-execution/spec.md:199-201`; `openspec/changes/migrate-budget-assertions/specs/parallel-test-execution/spec.md:351,395-397`.

**Fix.** Pick one:
- (a) Coordinate with `migrate-budget-assertions` so its MODIFIED text adds "and slow-tier files unless `RUN_SLOW_TESTS=1`".
- (b) Add a MODIFIED block here and list the overlap in both proposals under Related, with an ordering note.

Do not leave it implicit.

### 4. major — S07 cannot be admitted: its project-relative exclude also drops a blender test
**Finding.** CLI `--exclude` is pushed into every project and matched relative to each project's directory (design Context). S07 `packages/craft-apps/src/__tests__/provision.test.ts` becomes `--exclude src/__tests__/provision.test.ts`. That pattern also matches `packages/blender/src/__tests__/provision.test.ts`. Both `packages/craft-apps` and `packages/blender` are root projects with include `src/**/__tests__/**/*.test.ts`.

D6 would catch this (the extra file fails the check), but D3 and task 3.x give no rule for a colliding candidate. Admitting S07 makes task 3.3 fail, and nothing says what to do next. Until the check runs, local `npm test` would silently drop a blender test.

**Evidence.** `vitest.config.ts:85,87`; `packages/blender/vitest.config.ts:7`; `packages/craft-apps/vitest.config.ts:7`; inventory S07.

**Fix.** Add a D3 admission criterion: "its project-relative path matches no file in another project" (collision → `dropped`). Or make slow-tier-args emit a pattern that matches only one project, if vitest supports one (unverified). Mark S07 accordingly.

### 5. major — no tasks write tests for the two new scripts or the new selector behaviour
**Finding.** The proposal Impact says "New: `scripts/slow-tier-args.mjs`, `scripts/check-slow-tier-lane.mjs` + tests". Tasks 1.1 and 1.4 only write the scripts. Task 1.5 updates existing workflow contract tests. Task 2.1 only inverts E19. The ADDED and MODIFIED scenarios have no tasked test:
- "Only "1" switches"
- "A broken manifest fails closed"
- "An empty manifest does not run the whole suite"
- "Path collision across projects"
- "Entry collected nowhere"
- "A budget entry is refused"
- "A gated entry is refused"
- "Edited slow-tier file in full mode"
- "Label-forced full keeps an edited slow-tier file"
- "Base ref missing … no slow-tier file"

This conflicts with the repo's TDD doctrine (AGENTS.md "Goal-driven (TDD)").

**Evidence.** tasks.md §1–2; proposal Impact.

**Fix.** Add test-first tasks:
- `scripts/__tests__/slow-tier-args.test.mjs` and `check-slow-tier-lane.test.mjs`, using `--root` fixtures like `check-budget-lane`.
- Selector cases for `includeSlowTier` and `--full` diff resolution.

Optionally add a test-plan table.

### 6. minor — a broken manifest fails closed only when `RUN_SLOW_TESTS` is unset
**Finding.** D2 returns before validating when `RUN_SLOW_TESTS === "1"`, so CI shards, the nightly and the release gate never validate the manifest. The scenario "A broken manifest fails closed" has no `RUN_SLOW_TESTS unset` precondition, so as written it is false in exactly those lanes.

There is a second gap. When `slow-tier.json` fails the selector's strict load, the selector falls back to `slowTier: []` with mode `full` (`select-affected-tests.mjs:199-209`). It then selects every slow file, and the enumerated `RUN_SLOW_TESTS=1` shards run them all. That contradicts the MODIFIED "Selector failure" text ("full selection, which excludes slow-tier files not known to be edited"). It errs toward safety, but the spec and the behaviour disagree.

**Evidence.** design D2; `scripts/select-affected-tests.mjs:199-209`; delta parallel-test-execution "A broken manifest fails closed".

**Fix.** Add "with `RUN_SLOW_TESTS` unset" to that scenario. Either let the MODIFIED "Selector failure" text allow the data-error path, or validate first and switch second in D2. D6 already blocks invalid manifests in the `ci` job, so validating first is the cleaner choice.

### 7. minor — a dispatch on a PR branch and a failed diff resolution both drop an edited slow file silently
**Finding.** `ci.yml:19-20` documents "Dispatch on a PR branch for an immediate full run". The new rule resolves the diff only "on a pull-request event", so a dispatch run never keeps the PR's edited slow-tier file.

Separately, D4's fail-soft path (resolution failure → empty changed set, mode stays `full`) leaves the label reason unchanged. The audit then shows the edited file as an ordinary deselection, and nothing says the diff could not be resolved.

**Evidence.** `.github/workflows/ci.yml:19-20,72-73`; design D4.

**Fix.** State the dispatch exception in the MODIFIED "Maintainers can force a full run". When resolution fails, append it to the reason (e.g. "; diff unresolved — slow tier skipped").

### 8. minor — "Tests without local dependencies run on every diff" has no slow-tier exception
**Finding.** The main requirement says every no-local-dependency test "SHALL be selected, whatever the diff contains". The MODIFIED slow-tier text lists the graph, open-edge, path-literal, package-fallback and trigger-map layers, but not the always-run layer. If any admitted S file has no local import graph, the two requirements conflict. All the S files I sampled (S05, S14, S15, S20, S21, S04) import local modules, so this is unverified for the rest.

**Evidence.** `openspec/specs/affected-test-selection/spec.md:101-111`; delta slow-tier requirement.

**Fix.** Add "always-run" to the list in the MODIFIED slow-tier requirement.

### 9. minor — D74 deletion leaves a main-spec scenario with no test at all
**Finding.** `no-raw-openspec-status-in-skills.test.ts` (D74) is the only artifact for openspec-detection's "repo-lint blocks raw status calls in OpenSpec skills" scenario ("the repository test suite SHALL fail …"). It is `it.skip`, so the scenario is already unverified. Deleting the file hides that gap instead of resolving it. `openspec-effective-status-script.test.ts` tests the wrapper, not the lint.

**Evidence.** `openspec/specs/openspec-detection/spec.md:121-127`; `packages/shared/src/__tests__/no-raw-openspec-status-in-skills.test.ts:41-47`.

**Fix.** Keep it, or delete it together with a REMOVED/MODIFIED delta on `openspec-detection` for that scenario.

### 10. minor — D35 and D76 are the only verifiers of requirement-level descriptor text
**Finding.** dashboard-shell-slots requires `composer-context-group` (:731), `composer-dock-process-group` (:1094) and `resource-page-section` (:923) to be `many` and `react-only`. D35 and D76 are the only tests reading those `SLOT_DEFINITIONS` entries. Multiplicity is partly covered by runtime multi-claim render tests (`slot-consumers.test.tsx:602-608`); the `react-only` tier is not pinned anywhere else. The D7 stop rule covers "requirement or scenario".

**Evidence.** As above; `git grep SLOT_DEFINITIONS -- '*.test.*'`.

**Fix.** Keep both rows, or record why the requirement text is covered elsewhere.

### 11. minor — twin agent skill not updated
**Finding.** `.pi/skills/ci-troubleshoot/SKILL.agent.md:20` repeats the shard repro `pnpm run test:parallel <files>`. D7 and task 5.1a update only `SKILL.md:47`. `packages/shared/src/__tests__/spec-collateral-wiring.test.ts` and `doubt-review.test.ts` reference `SKILL.agent.md` files; whether they check that the pair stays in sync is unverified.

**Fix.** Add `SKILL.agent.md` to task 5.1a.

### 12. minor — closeout misses the workflow AGENTS rows
**Finding.** Task 5.2 lists the scripts AGENTS files only. The `ci.yml`, `nightly-tests.yml` and `publish.yml` rows in `.github/workflows/AGENTS.md` (the `ci.yml` row appears twice, at :18-19) describe the unit step and select step, both of which change. So do the sidecars `packages/shared/src/__tests__/{ci-affected-selection-contract,nightly-tests-workflow-contract}.test.ts.AGENTS.md`.

**Fix.** Add them to 5.2.

### 13. minor — the `RUN_SLOW_TESTS` allow-list is never enforced
**Finding.** The ADDED requirement "Only CI shards, the release gate and `test:slow` set `RUN_SLOW_TESTS` … No other script, config or workflow step SHALL set it" has no check and no task. By contrast, the parallel `RUN_BUDGET_TESTS` rule is enforced in `publish-workflow-contract.test.ts`.

**Fix.** Extend `check-slow-tier-lane.mjs` or a contract test to scan workflows and root scripts for `RUN_SLOW_TESTS`. Alternatively, weaken the SHALL.

### 14. nit — design Risks contradicts the funnel
**Finding.** Risks says "two independent verification passes cut 152 → 66". The proposal and inventory say 152 → 108 → 84 → 78 → 53 (my arithmetic matches 53).

**Fix.** Change Risks to 53 (or 52 after finding 2).

### 15. nit — the release-gate pin is not in the repo-lint requirement
**Finding.** The MODIFIED release-gate requirement adds `RUN_SLOW_TESTS: "1"`. "Repo-lint pins the release-gate contract" items 1–6 (`ci-cd-pipeline/spec.md:343-350`) do not include it; only task 1.5 does. This is not a contradiction, but the spec does not say the step must be pinned.

**Fix.** Optionally add item 7 through a MODIFIED block, or accept as-is.

### 16. nit — the push-path fallback is not stated
**Finding.** The ADDED scenario "The PR fallback skips the tier" and the MODIFIED "Selector failure" text mention pull requests only. `develop` pushes also use the `--shard` fallback with `RUN_SLOW_TESTS` unset, so they skip the tier too.

**Fix.** Say "PR or push".

## Verified (no finding)
- ci-cd-pipeline MODIFIED block: a `diff` against `openspec/specs/ci-cd-pipeline/spec.md:311-341` shows only the intended edits. In paragraph 1, ", so `ci-checks` runs `pnpm test` unchanged" was replaced by the `RUN_SLOW_TESTS` sentence; one AND line was added to "ci-checks mirrors PR CI". All other text matches.
- affected-test-selection MODIFIED blocks: compared with main :160-170, :193-206 and :228-237. Only intended edits; every original scenario is kept, and the label scenario's THEN is rewritten as intended.
- Design citations are accurate:
  - `decide.mjs:235-247` (full keeps all; affected drops)
  - `select-affected-tests.mjs:74` (strict load) and `:188` (`--full` builds no diff)
  - `ci.yml:73,75` and `:305-316`
  - `nightly-tests.yml:96-104` (lines 101/103)
  - `publish.yml:126-127` (`pnpm test || node scripts/rerun-failed-tests.mjs`)
  - `rerun-failed-tests.mjs:50` (`test:parallel` retry inherits the step env)
  - `commit-windows-parity.sh:119,136`
  - vitest 4.1.11, and the cited chunk files exist
- CI path routing:
  - unit enumerated → `RUN_SLOW_TESTS=1`
  - unit `--shard` fallback → tier skipped
  - real-process (`test:real-process`, own config) → unaffected; S rows are not in `vitest.real-process-files.ts`
  - ci-scenarios (`test:ci-scenarios`) → unaffected; no S row reads `RUN_CI_SCENARIOS`/`RUN_BUDGET_TESTS`
  - `blender-real` (direct vitest) → unaffected
  - nightly unit (both branches) → set
  - nightly budget → unaffected
  - publish `ci-checks` + retry → set
  - The `ci` job gains a vitest-list check, not tests, so `pnpm-migration-contract.test.ts:173` still holds.
- CONTRACT item 3: no delete row and no S row appears in `openspec/changes/migrate-budget-assertions/*.md`. All 53 delete paths and all 21 S paths exist.
- No `openspec/specs/**` file names any delete-row file by basename.
- Delete rows checked for sole-spec-verifier status: 21.
  - Unaffected (the file imports no product code, only a local mirror or types): D09, D14, D22, D48, D50, D67, D68, D38, D23, D40, D64, D72 (its local simulation even predates the spec's `leafEntryId` rule).
  - Unaffected (covered elsewhere): D10, D27 (no spec requires the CHANGELOG bullet), D41 (`SessionCard.header.test.tsx:248-278`), D70 (`register.test.ts`, `package-manifest.test.ts`), D73 (`preferences-store.chat-motion.test.ts` E2–E4, `ChatViewMenu.chat-motion.test.tsx`, `ChatView.test.tsx:474`).
  - Findings: D20, D35, D74, D76.
- Live consumers: `git grep` of the deleted basenames (excluding archive, AGENTS and docs) finds only comment pointers already covered by task 4.4 (`spawn-correlation`, `spawn-result-choice-warning` (itself deleted), `first-launch-gate` (deleted), `bridge-no-queue-mutation`) and prompt-story logs.

## Candidates from /tmp/pls-c3.md
T1:
1. nightly-verification "A scheduled nightly SHALL run the full unit suite": unaffected (verified). It already requires every slow-tier file (spec :196, :204). The change keeps that through `--include-slow-tier` and step `env`.
2. packaging "Root tarball excludes tests …": unaffected (verified). The new scripts are not in root `files`; the deleted tests are already excluded.
3. server-startup-node-version-guard: unaffected (verified). No Node or `_smoke` edits.
4. kb-dox-tree "Drift lint": unaffected, provided task 4.5 runs. Rows and sidecars of deleted files are removed. The workflow AGENTS rows are not tasked (finding 12).
5. dead-code-detection "Whole-graph Knip scan": unaffected (verified). D7 runs `scripts/knip-ratchet.mjs` (exists) manually, not inside `quality:changed`.
6. tool-output-linkification: unaffected (verified; unrelated).
7. blender-mcp-server "Performance budget": unaffected (verified). No blender budget file is touched; finding 4 concerns a blender non-budget test.
8. openspec-cli-version-single-source: unaffected (verified).
9. publish-correctness-verification: unaffected (verified).
10. code-quality-loop Biome config: unaffected (verified). No config edits.

T2:
1. ci-cd-pipeline "Repo-lint pins the release-gate contract": unaffected (verified). The `test:parallel` rewrite adds no `npm run`, and the `RUN_BUDGET_TESTS` mutation at `publish-workflow-contract.test.ts:1018` still matches (see finding 15 nit).
2. "CI workflow on push and PR": unaffected (verified). The new guard belongs in the `ci` job ("every repository guard").
3. "Release-privileged jobs do not restore a dependency cache": unaffected (verified).
4. and 5. "No `shell: bash` on Windows-runnable steps" and its repo-lint: unaffected (verified). The edited steps run on ubuntu only.
6. "Reusable standalone-install-smoke workflow": unaffected (verified).
7. parallel-test-execution "Budget test files run only in the nightly budget lane": unaffected (verified). Budget entries are refused from the tier, and configs are untouched, so `check-budget-lane` sees the same collection.
8. "Release lockfile MUST mirror workspace versions": unaffected (verified).
9. "Workflows declare explicit least-privilege token permissions": unaffected (verified). No new jobs.
10. "CI gates OpenSpec main-spec integrity": unaffected. The MODIFIED headers match main exactly; `openspec validate` was not run (unverified).

Additional conflict found outside the scan: parallel-test-execution "Real-process tests run in a dedicated low-concurrency phase" / "Single command still covers everything". Contradicted (finding 3).

VERDICT: REVISE — 0 blockers, 5 majors (findings 1–5), 8 minors, 3 nits. Fix 1–5 before apply.
