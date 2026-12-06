# OpenSpec pipeline — repo-coupling inventory (pi-agent-dashboard)

Scope read: `.pi/skills/plan-proposal/SKILL.md` (260 l), `.pi/skills/ship-it/SKILL.md` (515 l) + `SKILL.agent.md` (96 l, condensed mirror — same couplings, no extra), `.pi/skills/ship-change/SKILL.md` (336 l), `.pi/skills/ship-it/scripts/*.ts` (8 non-test), `scripts/spec-collateral.mjs`, `scripts/check-conventions.mjs`, `.pi/agents/CodeReviewer.md`, `.pi/skills/ship-batch/SKILL.md` 1-60 (+ grep of its scripts), `docker/test-up.sh`, `docker/test-down.sh`.
Paths below: PP = plan-proposal/SKILL.md, SI = ship-it/SKILL.md, SC = ship-change/SKILL.md, SB = ship-batch/SKILL.md, scripts relative to `.pi/skills/ship-it/scripts/` unless prefixed.

## Coupling table

| Skill/script | Step/section (lines) | Coupling (literal value) | Kind | Proposed config key | Portable as-is? |
|---|---|---|---|---|---|
| PP | intro/flow/preconditions/§4 (11, 18, 41-42, 46, 209, 218) | planning happens on `develop` | base-branch | `git.baseBranch` | no |
| PP | §4 (213-214) | worktree spawned via dashboard "start work" / `git worktree add` | worktree-path/branch-naming + dashboard-REST | `isolation.mode`, `isolation.worktreeDir` | partial (git fallback named) |
| PP | Hard constraint (32-35, 131) | `@propose-review-N` role for cross-model doubt-review | review-engine | `review.planRoles` (list) | no (dashboard roles plugin) |
| PP | Hard constraint / Step 1b / §3 (35-41, 88, 149) | `ask_user` required (main-session guard) | other (interactive UI) | `interactive.askTool` | partial (pi tool) |
| PP | §1 (62-63) | `openspec/config.yaml` `rules.tasks` / `rules.proposal` hooks | doc-convention | `openspec.configPath` | yes if project has same rules |
| PP | §1 (70-73) | design.md citation example `packages/server/src/pi-core-checker.ts:42` | doc-convention | none (make example generic) | cosmetic |
| PP | Step 1b (77-108, 83, 212) | root `mockups/AGENTS.md` rows `Pending change:`; `See change:` | doc-convention | `mockups.enabled`, `mockups.indexFile` | no |
| PP | Step 1b (91, 102) | `node packages/mockup-loop/src/mock-site/cli.mjs adoptable` / `move` | repo-script | `mockups.cli` | no |
| PP | §2 (119-120), post-fold (181-183) | `node scripts/spec-collateral.mjs --change <change>` | repo-script | `scripts.specCollateral` | script generic; path repo-bound |
| PP | §2 / §3 | skills `doubt-driven-review`, `scenario-design` (live in `packages/eng-disciplines/.pi/skills/`) | other (skill dep) | `skills.doubtReview`, `skills.scenarioDesign` | needs package installed |
| PP | §3 fold table (161) | L1 → `packages/*/**/__tests__/*.test.ts` (vitest) | test-cmd | `tests.levels.L1.glob` | no |
| PP | §3 (162) | L2 → `qa/tests/*.sh` \| `*.ps1` | test-cmd | `tests.levels.L2.glob` | no |
| PP | §3 (163) | L3 → `tests/e2e/*.spec.ts` (docker harness) | test-cmd/harness | `tests.levels.L3.glob` | no |
| PP | §3 (164-165) | electron → `ci-electron.yml`/`_electron-build.yml`; ci → `ci.yml` | test-cmd | `tests.levels.<name>.glob` (extensible map) | no |
| PP | §3 example (173-ish) | exemplar `tests/e2e/reconnect.spec.ts` | doc-convention | none | cosmetic |
| PP | §4 (207-212) | commits proposal/design/specs/tasks/test-plan/dependencies.yaml/mockups | doc-convention | `openspec.artifacts` | mostly |
| PP / SI / SC | Situation brief (PP 224-237, SI 459-472, SC 311-324) | `ask_user` brief ≥240 chars = dashboard `questions.minBriefChars`; server `@fast` fallback | dashboard-REST/other | `interactive.minBriefChars` | degrades harmlessly |
| SI | frontmatter/intro (3, 11, 17-21) | "inside git worktree", `merge develop` | worktree + base-branch | `isolation.mode`, `git.baseBranch` | no |
| SI | intro (25-35) | scripts under `.pi/skills/ship-it/scripts/`; vitest project registered in root `vitest.config.ts` | repo-script | `pipeline.scriptsDir` | yes (copyable) |
| SI | intro (34-35) | CodeQL ratchet `scripts/codeql-local.mjs`, `docs/code-quality.md` | quality-gate | `gates.codeql` | no |
| SI | Preconditions (39-40) | `.worktrees/os-<change>`, branch `os/<change>`; change name = dir basename | worktree-path/branch-naming | `isolation.worktreeDir`, `isolation.worktreePrefix`, `git.branchTemplate` | no |
| SI | Preconditions (41-42) | `docker` required; openspec resolves from parent root | harness | `harness.enabled` | no |
| SI | §1 (47-75), §5 (420) | `openspec/changes/<change>/SHIP_IT_BLOCKED.md` | doc-convention | `openspec.changesDir` | yes (OpenSpec std path) |
| SI | §1.5 (78-108, 85) | `npx tsx .pi/skills/ship-it/scripts/openspec-deps-gate.ts` | repo-script + dashboard-REST | `gates.deps` | no (imports packages/shared) |
| SI | §1.5 (89, 105) | archive lookup on `origin/develop` | base-branch | `git.remote`, `git.baseBranch` | no |
| SI | §2 (112-116) | `kb_search` / `kb agents` / `kb_neighbors` doctrine | other (kb tool) | `tools.kb` (optional) | degrades (falls to grep) |
| SI | §2 (119) | `openspec-apply-change` skill | other (skill dep) | `skills.apply` | yes (generated OpenSpec skill) |
| SI | §2.5 (127-148, 135-136) | `git fetch origin develop; git merge --no-edit origin/develop` | base-branch | `git.remote`, `git.baseBranch`, `git.integrate` (merge\|rebase\|none) | no |
| SI | §2.5 (145-147) | conflict recipes: `AGENTS.md` union-keep; `pnpm-lock.yaml` → `--theirs` + `pnpm install --lockfile-only` | other (pkg manager) | `git.conflictRecipes`, `packageManager` | no |
| SI | §3 (150-176, 160-165) | `docker/test-up.sh -d --build`, `docker/test-down.sh` trap, `.pi-test-harness.json` `.dashboardPort`, `:18000`, `PW_E2E_USE_RUNNING=1 npm run test:e2e` | harness + test-cmd | `harness.up`, `harness.down`, `harness.stateFile`, `harness.portKey`, `tests.levels.L3.cmd` | no |
| SI | §3 (166-176) | `MEM_LIMIT` 4g, `pi-dash-test-*`, `PI_HARNESS_ALLOW_OVERSUBSCRIBE`, `--global-timeout` (#450/#451) | harness | `harness.env` | no |
| SI | §4 (178-196) | `assertNoWeakening` regex set = vitest/jest/playwright matchers | test-cmd | `tests.framework` | yes for JS/TS test stacks only |
| SI | §4.4 (198-250, 204) | `node scripts/check-conventions.mjs --base origin/develop` | quality-gate + base-branch | `gates.enforcers[]` | no |
| SI | §4.4 (205-208) | `check-plugin-boundary.mjs`, `check-subagent-boundary.mjs`, `check-flows-boundary.mjs`, `check-client-sinks.mjs` | quality-gate | `gates.enforcers[]` | no (repo-only) |
| SI | §4.4 (209-211) | `dox-byte-gate.mjs`, `i18n-lint.mjs --strict`, `i18n-parity.mjs` | quality-gate | `gates.enforcers[]` | no |
| SI | §4.4 (212-214) | `knip-config.mjs`, `knip-ratchet.mjs [--check-baseline-diff origin/develop]` | quality-gate | `gates.enforcers[]` | no |
| SI | §4.4 (215, 233-238) | `codeql-local.mjs --check-baseline-diff origin/develop`, `codeql-baseline.json` | quality-gate | `gates.codeql.baselineDiffCmd` | no |
| SI | §4.4 (248-250) | "do NOT move into `quality:changed`" (`biome … && tsc7 … && npm test`, package.json:89) | quality-gate | — (not called by pipeline) | n/a |
| SI | §4.4b (252-306, 260) | `npm run codeql -- --json` (exit 0/1/2), `CODEQL SKIPPED:` stderr | quality-gate | `gates.codeql.cmd` | no |
| SI | §4.4b (268-290, 297) | `--prune`, `--accept <ruleId> <file> <lineHash> --reason`, `--no-growth`; `operator-authz` presets name `git-operations.ts`, `process-manager.ts`, `spawn-preflight.ts`; `codeql-baseline-gates.test.ts` | quality-gate | `gates.codeql.*` | no |
| SI | §4.5 (308-403, 314-317) | `npx tsx .pi/skills/ship-it/scripts/review-prompt.ts`; run dir `$(git rev-parse --git-dir)/ship-it/<change>/<run-id>/` | repo-script | `pipeline.scriptsDir`, `review.runDirRoot` | yes (git-dir relative) |
| SI | §4.5 (324-330) | `@review` role REQUIRED; `update_roles` / dashboard Roles panel | review-engine + dashboard | `review.local.model` | no (roles plugin) |
| SI | §4.5 (347) | diff range `git diff origin/develop...HEAD` | base-branch | derive from `git.remote`/`git.baseBranch` | no |
| SI | §4.5 (354-358) | `Agent` call `model:"@review"`, `subagent_type:"CodeReviewer"` (`.pi/agents/CodeReviewer.md`) | review-engine | `review.local.agent` | needs subagents plugin |
| SI | §4.5 (359-360) | `REVIEW_TIMEOUT_MS` 300 s | review-engine | `review.local.timeoutMs` | yes |
| SI | §4.5 (11, 380-398) | 2-round cap, +1 per approval | review-engine | `review.local.maxRounds` | yes |
| SI | §5 (423-424) | "Surface via the dashboard" | dashboard-REST | `notify` | degrades (exit code + file) |
| SI | §6 (426-457) | drive ship-change inline; harness teardown before ship-change step 10 | harness + worktree | — | ordering only matters with harness+worktree |
| SI | §6 (452-456) | CI → CodeRabbit; `gh pr checks` | forge/PR + review-engine | `forge.*`, `review.remote` | no |
| SC | Repo conventions (14-21) | base `develop`; `.worktrees/os-<change>` / `os/<change>`; remote `origin` → `github.com:BlackBeltTechnology/pi-agent-dashboard` | base-branch + worktree + forge | `git.*`, `isolation.*`, `forge.repo` | no |
| SC | Repo conventions (19) | `npx tsx ./scripts/list-recent-runs.ts`, `scripts/show-failed-run.ts` — **stale path**: actual `.pi/skills/ci-troubleshoot/scripts/show-failed-run.ts`; `list-recent-runs.ts` not under `scripts/` | repo-script | `forge.ciScripts` | no (and currently broken) |
| SC | Preconditions (27) | `gh auth status`; `git remote get-url origin` | forge/PR | `forge.cli`, `git.remote` | GitHub-only |
| SC | §1 (34-56) | manifest-aware defer via `manifest.ts`; legacy keywords `qa|manual|verify|smoke|e2e|acceptance|test by hand` (manifest.ts:95) | doc-convention | `defer.legacyKeywords` | yes |
| SC | §1.5 (58-75, 66-67) | `git fetch origin develop; git merge --no-edit origin/develop`; pnpm/AGENTS recipes (73-74) | base-branch | `git.*`, `git.conflictRecipes` | no |
| SC | §2 Verify gate (77-85, 80-82) | `npm test 2>&1 \| tee /tmp/ship-test.log`; grep `FAIL\|Error\|✗\|✘`; `npm run build` | test-cmd | `verify.test`, `verify.build`, `verify.failPattern` | no |
| SC | §3 (87-95) | `openspec-archive-change` skill; fallback `mv openspec/changes/<c> openspec/changes/archive/$(date +%F)-<c>` | doc-convention | `openspec.archiveDir` | yes (OpenSpec std) |
| SC | §4 (97-105) | `git add -A`; msg `feat(<change>): …` | other (commit convention) | `git.commitTemplate` | mostly |
| SC | §4.5 (107-117), §8.5 (203-204) | `git fetch -q origin develop` + `npx tsx .pi/skills/ship-it/scripts/stale-change-dirs.ts --change <c> --fix` | repo-script + base-branch | `pipeline.scriptsDir`, `git.baseRef` (passed as `--base`) | script generic; needs `--base` |
| SC | §5 (119-127) | `git push -u origin os/<change>`; `gh pr create --base develop --head os/<change>`; `gh pr list --head …` | forge/PR + branch-naming | `forge.createPr`, `git.branchTemplate` | no |
| SC | §6 (129-152) | `gh pr checks "$pr"` poll + awk tab parse; `ci-troubleshoot` skill | forge/PR | `forge.checksCmd` | GitHub-only |
| SC | §7 (154-175) | CodeRabbit (authors `coderabbitai`/`coderabbit[bot]`/`coderabbitai[bot]`), GraphQL `reviewThreads` from `autofix` skill (`packages/code-review-toolkit/.pi/skills/autofix`); unconditional here although AGENTS.md:67 + SC:256 call it "opt-in" | review-engine + forge | `review.remote.engine` (`coderabbit`\|`none`), `review.remote.botLogins`, `review.remote.enabled` | no |
| SC | §8 (177-187) | loop until `gh pr checks` green + no CodeRabbit threads; `mergeStateStatus=DIRTY` | forge/PR | `forge.*` | GitHub-only |
| SC | §8.5 (189-209) | `openspec/changes/archive/*-<change>`; `openspec status --json`; `git status --porcelain openspec/` | doc-convention | `openspec.*` | yes |
| SC | §9 (211-219, 216) | `gh pr merge "$pr" --squash --delete-branch` | forge/PR | `forge.mergeStrategy` | GitHub-only |
| SC | §10 (221-252, 233-246) | `git worktree remove .worktrees/os-<change>`; prune; `git branch -d os/<change>`; husk `rm -rf` guarded to `$parent/.worktrees/` | worktree-path | `isolation.*` | no |
| SC | §10 (251-252) | fallback `POST http://localhost:8000/api/git/worktree/remove` `{cwd, force}` | dashboard-REST | `dashboard.url` | no (optional fallback) |
| SC | §10.5 (254-288) | `RUN_FAQ_MINE=1`; `faq-mine` skill (not in repo `.pi/skills`); `docs/faq.md`, `docs/faq.agent.md`; `git push origin develop` | doc-convention + base-branch | `postShip.faqMine` | no (opt-in) |
| SC | Pitfalls (297-309) | `AGENTS.md` union-keep, `pnpm-lock.yaml`, CodeRabbit ~11 min, `gh api repos/.../pulls/<n>/comments` | other | `git.conflictRecipes`, `review.remote` | partially |
| openspec-deps-gate.ts | imports (26-39) | `../../../../packages/shared/src/{config,openspec-dependencies,types}.ts` | repo-script | — (vendor or depend on pkg) | **no** |
| openspec-deps-gate.ts | 80-93, 98-101 | reads `~/.pi/dashboard/config.json`; `http://localhost:<port>/api/openspec/dependencies?cwd=&change=` | dashboard-REST | `dashboard.url` | degrades → offline mode |
| openspec-deps-gate.ts | 135 | `openspec/changes` | doc-convention | `openspec.changesDir` | yes |
| openspec-deps-gate.ts | 168-191 | `git fetch origin develop`; `git ls-tree origin/develop openspec/changes/archive/` | base-branch | `--base` flag ← `git.baseRef` | no (hardcoded, no flag) |
| review-prompt.ts | 36, 38 | `CHANGE_RANGE = "origin/develop...HEAD"` | base-branch | `--base` ← `git.baseRef` | no (const) |
| review-prompt.ts | 64-67 | `RUBRIC_PATH = ../../../../packages/eng-disciplines/.pi/skills/review-code/SKILL.md` | repo-script (path) | `review.local.rubricPath` | **no** |
| review-prompt.ts | 297 | `--base` default `origin/develop` (validate-ledger) | base-branch | `git.baseRef` | flag exists |
| review-prompt.ts | 321-325 | `openspec/changes/<c>`, `git rev-parse --show-toplevel`, `/^[\w.-]+$/`, needs `proposal.md` | doc-convention | `openspec.changesDir` | yes |
| review-prompt.ts | 331 | run dir under `git rev-parse --absolute-git-dir` | other | — | yes |
| review-gate.ts | 50, 200-216 | `REVIEW_TIMEOUT_MS=300_000`; `input.roles.review`; error text names `update_roles`, dashboard Roles panel, `@propose-review-N` | review-engine | `review.local.model`, `review.local.timeoutMs` | logic yes; message dashboard-flavoured |
| review-gate.ts | 38 | `DEFECT_CLASSES` list (bound to review-code rubric) | review-engine | `review.local.defectClasses` | yes |
| stale-change-dirs.ts | 12, 18-19, 54 | `openspec/changes/`, `archive/YYYY-MM-DD-<x>`, default `base="origin/develop"` (flag `--base`) | base-branch + doc-convention | `git.baseRef` | yes with `--base` |
| manifest.ts | 13, 21, 95 | dispositions `automated`/`manual-only`; legacy keywords | doc-convention | `defer.legacyKeywords` | yes |
| no-weakening.ts | 16-23 | `.only`, `.skip`/`xit`/`xdescribe`/`xtest`; jest/vitest matcher names | test-cmd | `tests.framework` | yes (JS/TS) |
| fix-ledger.ts / review-state.ts | — | none (pure; `ship-it/<change>/<runId>` layout) | — | — | yes |
| scripts/spec-collateral.mjs | 6, 277-280 | cwd-relative `openspec/changes/<c>`, default `--specs openspec/specs`; exit 0/2 | doc-convention | `openspec.specsDir` | **yes** (no imports beyond node:) |
| scripts/check-conventions.mjs | 20-24, 33 | `ROOT` = script dir/..; `--base <ref>` | base-branch | `git.baseRef` | generic CLI |
| scripts/check-conventions.mjs | 49-83 rule 1 | Mermaid-not-ASCII diagrams | doc-convention | `conventions.mermaid` | yes |
| scripts/check-conventions.mjs | 134-150, 256 rule 2 | `qa/tests/*.sh` must not drive browser (→ `tests/e2e/`) | doc-convention | `conventions.shellBrowser` | **no** |
| scripts/check-conventions.mjs | 156-175, 348 rule 3 | root `AGENTS.md` no per-file index (dox) | doc-convention | `conventions.rootIndex` | dox-repos only |
| scripts/check-conventions.mjs | 177-198 rule 4 | touched `proposal.md` needs `## Discipline Skills` | doc-convention | `conventions.disciplineSkills` | eng-disciplines-repos only |
| scripts/check-conventions.mjs | 226-249 rule 5 | `packages/dashboard-plugin-skill/templates/` gate | doc-convention | — | **no** (repo-only) |
| .pi/agents/CodeReviewer.md | 1-6 | `model: "@review"`, `inherit_context: false`, tools; names `review-prompt.ts` path | review-engine | `review.local.model` | needs pi subagents + roles |
| SB | 11-13, 23, 31, 57, 146 | `.worktrees/os-<change>`, `os/<change>`, `.worktrees/.ship-batch/`; "base branch `develop`, remote `origin`" | worktree + base-branch | `isolation.*`, `git.*` | no |
| SB | 40-46 | `npx tsx .pi/skills/ship-batch/scripts/ship-batch.ts`, `nohup … /tmp/ship-batch-<group>.log` | repo-script | — | no |
| ship-batch scripts | adapters.ts:13-15; outcome.ts:8; scheduler.ts:13 | imports `packages/bus-client`, `packages/extension/.pi/skills/pi-dashboard/scripts/local-proof.ts`, `packages/shared` | repo-script | — | **no** (dashboard-only by design) |
| ship-batch scripts | runner.ts:303-336, 373, 387, 539, 564, 707-729, 847, 1027 | `/api/openspec/groups`, `/api/openspec/dependencies`, `/api/sessions`, `/api/questions`, `/api/sessions/archived/`, `/api/git/worktree{,/init,/orphan-cleanup}`, `/api/session/`, `/api/config`; `origin/develop` | dashboard-REST + base-branch | `dashboard.url`, `git.*` | **no** |
| docker/test-up.sh | 5-11, 19-21, 47, 71 | runs from `$PWD`; writes `$PWD/.pi-test-harness.json`; compose project per cwd; `MEM_LIMIT`, `PI_HARNESS_ALLOW_OVERSUBSCRIBE` | harness | `harness.*` | **no** (pi-dashboard image) |
| docker/test-down.sh | 3-24 | re-derives project from `$PWD`; `compose down -v` | harness | `harness.down` | no |
| (none) | rebuild/restart | ship-it/ship-change contain **no** `npm run reload` / `restart-server.ts` / `full-rebuild.ts` step; only `npm run build` in SC §2 (82) | test-cmd | `verify.build` | n/a |

## 1. Scripts — generic vs repo-bound

| Script | Imports | Hardcoded repo values | Verdict |
|---|---|---|---|
| `manifest.ts` | none | none (legacy keyword regex :95) | generic TS — portable as-is |
| `no-weakening.ts` | none | JS test-framework regexes | generic TS (JS/TS test stacks) |
| `fix-ledger.ts` | none | none | generic TS |
| `review-state.ts` | `./review-gate.ts` | run dir `<gitDir>/ship-it/<change>/<runId>` | generic TS |
| `review-gate.ts` | none | `@review` role semantics, error text names `update_roles`/dashboard Roles panel (:211-214) | generic logic; message wording dashboard-flavoured |
| `review-prompt.ts` | local only | `CHANGE_RANGE="origin/develop...HEAD"` (:38), RUBRIC_PATH → `packages/eng-disciplines/...review-code/SKILL.md` (:64-67), `--base` default `origin/develop` (:297), `openspec/changes` (:321) | **repo-bound by 2 constants** — fix: `--base`/`--rubric` flags or config |
| `stale-change-dirs.ts` | none | default `--base origin/develop` (:54), `openspec/changes/` (:18) | generic (has `--base`) |
| `openspec-deps-gate.ts` | `packages/shared/src/{config,openspec-dependencies,types}.ts` (:26-39) | `~/.pi/dashboard/config.json` (:82), `/api/openspec/dependencies` (:101), `origin/develop` (:171,176) | **repo-bound** (imports + dashboard + base branch). Needs vendored parser — full import list in §5 — + `--base` flag |
| `scripts/spec-collateral.mjs` | node: only | `openspec/changes`, `openspec/specs` (cwd-relative, `--specs` override) | **generic — portable as-is** |
| `scripts/check-conventions.mjs` | node: only | rules 2 (`qa/tests`), 3 (root AGENTS.md), 4 (`## Discipline Skills`), 5 (`packages/dashboard-plugin-skill/templates/`) | mixed: CLI generic, rules 2/5 repo-only; rules 1/3/4 convention-dependent → per-rule toggles |
| `scripts/codeql-local.mjs`, `knip-*`, `i18n-*`, `dox-byte-gate`, `check-*-boundary`, `check-client-sinks` | (not read in full) | repo baselines/allowlists | repo-bound enforcers → list in `gates.enforcers[]` |
| `.pi/skills/ship-batch/scripts/*` | `packages/bus-client`, `packages/extension/...local-proof.ts`, `packages/shared` | many `/api/*` | **dashboard-only**; not portable without dashboard |
| `.pi/skills/ship-it/vitest.config.ts` | vitest | registered in root `vitest.config.ts` | portable if host repo uses vitest |

## 2. Worktree assumptions and branch-/in-place-mode equivalents

| Step | Worktree assumption | branch-mode (same checkout, feature branch `os/<c>`) | in-place-mode (no branch, no PR, commit on current branch) |
|---|---|---|---|
| PP §4 (202-222) | stop boundary = spawn worktree from develop commit | `git switch -c <branch>` from base after planning commit; STOP still optional | no boundary; continue straight into ship-it |
| SI Preconditions (39-40), SC (30) | change name from worktree basename `os-<change>` | from branch name `os/<change>` or `--change` | `--change` / `openspec list --json` only |
| SI §2.5 / SC §1.5 | merge `origin/develop` (remote ref because local `develop` is checked out in parent) | same; local base also usable | skip (or `git pull --ff-only` current branch) |
| SI §3 harness | per-worktree compose project keyed by `$PWD`, state file in worktree root | works (one harness per checkout; no parallel) | same |
| SI §4.5 run dir | `--git-dir` is per-worktree | `.git/ship-it/<c>/` shared — still per change, fine | fine |
| SI §4.5.3 commit per round | commits on worktree branch | same | commits land directly on current branch (no squash later → review commits remain; consider `git commit --fixup` / squash at end) |
| SI §6 teardown-before-removal | needed because removal of busy worktree | needed only if harness running; no removal | n/a |
| SC §4.5 / §8.5 stale-change-dirs | branch cut from base with others' planning commits | same | n/a (no merge-base divergence) → skip |
| SC §5-§9 push/PR/CI/CodeRabbit/squash | yes | same | replaced by: local verify gate → archive → commit → optional `git push` of current branch; no PR, no remote review |
| SC §8 "no re-merge per push" | worktree non-ff misalignment pitfall | same | n/a |
| SC §10 remove worktree (from parent, `.worktrees/` husk sweep, dashboard fallback) | yes | `git switch <base>` + `git branch -d <branch>` (after `--delete-branch`) | nothing |
| SC §10.5 FAQ harvest `git checkout develop` in parent | parent on develop | `git switch develop` in same checkout | commit on current branch |
| SB entire | N parallel worktrees | not supported (serial only, needs separate checkouts) | not supported |

## 3. Dashboard-only dependencies and degradation

| Dependency | Where | Without dashboard |
|---|---|---|
| `GET /api/openspec/dependencies` (+ `~/.pi/dashboard/config.json` port) | openspec-deps-gate.ts:80-131; SI §1.5 | already degrades → offline parser (own `dependencies.yaml` only; no cycles/inferred edges). But offline parser itself imports `packages/shared` → must be vendored |
| `POST /api/git/worktree/remove` | SC 251-252 | optional fallback; plain `git worktree remove [--force]` |
| "start work" worktree creation | PP 213-214 | `git worktree add -b <branch> <path> <base>` |
| "Surface via the dashboard" | SI 423-424 | exit non-zero + `SHIP_IT_BLOCKED.md`; nothing else |
| `ask_user` tool + pending-question stack, `questions.minBriefChars`=240, `@fast` brief generation | PP 35-41/88/224-237, SI 52-58/99/257/277/294/299/390, SC 311-324 | ship-it: already defines headless = no `ask_user` (block/exit). plan-proposal: hard STOP if absent — needs pi's built-in prompt or plain chat fallback. Brief generation simply doesn't happen |
| `@review` role (roles plugin, `role:resolve-model`, `update_roles`) | SI 324-330, 354; review-gate.ts:200-216; CodeReviewer.md:3 | hard fail today. Portable: `review.local.model` = literal `provider/model-id` in config |
| `@propose-review-N` roles | PP 33, 131 | falls back to interactive cross-model offer (per PP) |
| `Agent` tool + `subagent_type:"CodeReviewer"` with `inherit_context:false` (pi-dashboard-subagents) | SI 354-358, `.pi/agents/CodeReviewer.md` | no subagent tool → cannot run isolated review; options: `pi -p --model <m>` subprocess with generated prompt, or `review.local.enabled=false` (explicit opt-out) |
| `kb_search`/`kb agents`/`kb_neighbors` | SI 112-116 | degrade to grep/read |
| ship-batch (bus-client, `/api/sessions`, `/api/questions`, `/api/openspec/groups`, `/api/git/worktree*`, `/api/config`) | SB + runner.ts | not available; requires dashboard |
| docker harness image (pi-dashboard Docker) | SI §3 | project-specific; config `harness.enabled=false` → run `tests.levels.*.cmd` directly |

## 4. Minimal config schema (JSON)

```json
{
  "$schema": "openspec-pipeline.config.v1",
  "git": {
    "remote": "origin",
    "baseBranch": "develop",
    "baseRef": "origin/develop",
    "integrate": "merge",
    "pushInPlace": false,
    "branchTemplate": "os/{change}",
    "commitTemplate": "feat({change}): {summary}",
    "conflictRecipes": [
      { "glob": "**/AGENTS.md", "strategy": "checkout-base-then-reapply" },
      { "glob": "pnpm-lock.yaml", "strategy": "theirs", "then": "pnpm install --lockfile-only" }
    ]
  },
  "isolation": {
    "mode": "worktree",
    "worktreeDir": ".worktrees",
    "worktreePrefix": "os-"
  },
  "openspec": {
    "changesDir": "openspec/changes",
    "archiveDir": "openspec/changes/archive",
    "specsDir": "openspec/specs"
  },
  "tests": {
    "framework": "vitest",
    "levels": {
      "L1": { "glob": "packages/*/**/__tests__/*.test.ts", "cmd": "npm test", "category": "L1" },
      "L2": { "glob": "qa/tests/*.{sh,ps1}", "cmd": null, "category": "L2" },
      "L3": { "glob": "tests/e2e/*.spec.ts", "cmd": "PW_E2E_USE_RUNNING=1 npm run test:e2e", "needsHarness": true, "category": "L3" },
      "electron": { "glob": ".github/workflows/{ci-electron,_electron-build}.yml", "cmd": null },
      "ci": { "glob": ".github/workflows/ci.yml", "cmd": null }
    }
  },
  "harness": {
    "enabled": true,
    "up": "docker/test-up.sh -d --build",
    "down": "docker/test-down.sh",
    "stateFile": ".pi-test-harness.json",
    "portKey": "dashboardPort"
  },
  "verify": {
    "test": "npm test",
    "build": "npm run build",
    "failPattern": "FAIL|Error|✗|✘"
  },
  "gates": {
    "enforcers": [
      "node scripts/check-conventions.mjs --base {baseRef}",
      "node scripts/check-plugin-boundary.mjs",
      "node scripts/check-subagent-boundary.mjs",
      "node scripts/check-flows-boundary.mjs",
      "node scripts/check-client-sinks.mjs",
      "node scripts/dox-byte-gate.mjs",
      "node scripts/i18n-lint.mjs --strict",
      "node scripts/i18n-parity.mjs",
      "node scripts/knip-config.mjs",
      "node scripts/knip-ratchet.mjs",
      "node scripts/knip-ratchet.mjs --check-baseline-diff {baseRef}"
    ],
    "codeql": {
      "enabled": true,
      "cmd": "npm run codeql -- --json",
      "script": "node scripts/codeql-local.mjs",
      "baselineFile": "codeql-baseline.json"
    },
    "deps": { "enabled": true },
    "specCollateral": "node scripts/spec-collateral.mjs --change {change}",
    "staleChangeDirs": true
  },
  "review": {
    "local": {
      "enabled": true,
      "model": "@review",
      "agent": "CodeReviewer",
      "rubricPath": "packages/eng-disciplines/.pi/skills/review-code/SKILL.md",
      "timeoutMs": 300000,
      "maxRounds": 2
    },
    "planModels": ["@propose-review-1"],
    "remote": {
      "engine": "coderabbit",
      "enabled": true,
      "botLogins": ["coderabbitai", "coderabbit[bot]", "coderabbitai[bot]"]
    }
  },
  "forge": {
    "kind": "github",
    "cli": "gh",
    "pr": true,
    "mergeStrategy": "squash",
    "deleteBranch": true,
    "ciTools": {
      "listRuns": ".pi/skills/ci-troubleshoot/scripts/list-recent-runs.ts",
      "showFailedRun": ".pi/skills/ci-troubleshoot/scripts/show-failed-run.ts"
    }
  },
  "mockups": { "enabled": true, "indexFile": "mockups/AGENTS.md", "cli": "node packages/mockup-loop/src/mock-site/cli.mjs" },
  "dashboard": { "url": null },
  "interactive": { "minBriefChars": 240 },
  "defer": { "legacyKeywords": ["qa", "manual", "verify", "smoke", "e2e", "acceptance", "test by hand"] },
  "postShip": { "faqMine": { "envFlag": "RUN_FAQ_MINE" } }
}
```

The authoritative key list is `specs/openspec-pipeline-config/spec.md`; this sketch must stay a subset of it (`planRoles`→`planModels`, `ciFailureTool`→`forge.ciTools`, `tests.levels.*.category` and `git.pushInPlace` added by review cycle 1). The whole resolved config, minus a named non-executable allowlist, feeds `commandsHash` (design D4), so `gates.codeql.*`, `forge.ciTools`, `mockups.cli`, `git.*` and `postShip.*` are all trust-gated.

Mode semantics: `isolation.mode` ∈ `worktree` (current) | `branch` (same checkout; skip SC §10 removal) | `in-place` (unset keys filled: `forge.pr=false`, `review.remote.engine="none"`, `git.integrate="none"`, `gates.staleChangeDirs=false`; an explicit contradicting value is a config error; `{baseRef}` expands to the entry commit). `dashboard.url=null` → online-only paths skip (deps gate offline, no REST worktree fallback). `harness.enabled=false` → run `tests.levels.*.cmd` directly. `{baseRef}`/`{change}` are template tokens.

## 5. `openspec-deps-gate.ts` imports to vendor (review cycle 1 correction)

| Symbol | From | Note |
|---|---|---|
| `resolveDashboardPorts` | `packages/shared/src/config.ts` (:26) | pulls the 1.6k-line config module; vendor only the env → `~/.pi/dashboard/config.json` → 8000 resolution |
| `archivedChangeName`, `computeDependencyGraph`, `DEPENDENCIES_FILE`, `KEBAB_ID_REGEX`, `readDependenciesFile`, type `ChangeInputs` | `packages/shared/src/openspec-dependencies.ts` (:27-34) | needs npm `yaml` (`openspec-dependencies.ts:15`) → declare in the package |
| types `ChangeDependencies`, `DependencyEdgeSource`, `DependencyIssue` | `packages/shared/src/types.ts` (:35-39) | copy only these |

Strategy: generated drift-tested copy; `packages/shared` stays the leaf and never imports the pipeline package. Self-run guards (`import.meta.url === process.argv[1]`) at `openspec-deps-gate.ts:261`, `review-prompt.ts:372`, `stale-change-dirs.ts:83` become `main(argv)` exports.

## 6. Repo consumers of the moved skills/scripts (review cycle 1 addition)

`git grep -lE "skills/(ship-it|plan-proposal|ship-change)"` outside `openspec/`, `docs/`, `Prompt stories/` (the first three lines are the skills themselves):

| Consumer | Kind | Action |
|---|---|---|
| `.pi/skills/{ship-it,ship-change}/SKILL*.md`, `scripts/*.ts` | moved | task 5.1 / 1.2 |
| `.pi/agents/CodeReviewer.md` (references the prompt generator path) | moved | task 3.2 |
| `scripts/__tests__/ship-it-manifest.test.mjs`, `ship-it-no-weakening.test.mjs` | tests import scripts by path | repoint (5.5) |
| `scripts/__tests__/budget-assertions.test.mjs` (:644) | reads ship-it skill text | repoint; reconcile with `migrate-budget-assertions` |
| `packages/shared/src/__tests__/{spec-collateral-wiring,explore-mockup-adoption-wiring,ship-it-codeql-wiring}.test.ts` | read skill text | repoint |
| `packages/extension/src/__tests__/command-path-mapping.test.ts` | path mapping fixture | repoint |
| `.pi/skills/ship-batch/vitest.config.ts`, `scripts/__tests__/skill-contract.test.ts` | ship-batch tests | repoint (5.3) |
| root `vitest.config.ts` (:185) | registers the ship-it vitest project | replace with the package project |
| `add-deepen-modules-and-domain-glossary-skills` tasks | cite `.pi/skills/ship-it/scripts/__tests__/*` exemplars | update paths when this lands |
| `scripts/test-selection/timings.json`, `scripts/ab-context/**` | generated data | regenerate / ignore |

## Notes / caveats
- SC line 19 points at `./scripts/list-recent-runs.ts` / `scripts/show-failed-run.ts`; neither exists under `scripts/` — both live in `.pi/skills/ci-troubleshoot/scripts/` (corrected during proposal drafting).
- CodeRabbit: AGENTS.md:67 and SC:256 say "opt-in", but SC §7 (154-175) runs it unconditionally; no env guard exists (grep for `RUN_CODERABBIT` empty).
- `faq-mine` skill not present in repo `.pi/skills/` (likely global).
- Enforcer scripts beyond check-conventions/spec-collateral were not read in full; treated as repo-bound list entries.
- ship-it/ship-change contain no rebuild/restart (reload/restart-server/full-rebuild) step; `implement` skill owns those.
