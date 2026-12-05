# Make plan-proposal / ship-it / ship-change a portable, config-driven pipeline

## Why

This repo's OpenSpec delivery pipeline — `plan-proposal` (plan on the base
branch, doubt-review, scenario-design, fold, stop at a boundary) → `ship-it`
(build + test + local review in isolation) → `ship-change` (integrate, PR, CI,
merge, clean up) — is its most valuable workflow, yet no other project can use
it. The skills live repo-locally in `.pi/skills/` and hard-code this repo:
`develop` (19× in ship-it, 24× in ship-change), the pi-dashboard docker harness
(31× in ship-it), `.worktrees/os-<change>`, `npm test`, CodeRabbit, eleven repo
enforcer scripts, `packages/eng-disciplines/...review-code/SKILL.md` as rubric,
and `packages/shared` imports in `openspec-deps-gate.ts`. Full inventory with
line numbers: `coupling-inventory.md` in this change (≈90 couplings).

No existing change covers this. `add-project-workflows` / `add-workflow-auto-advance`
give a project committed pipeline *buttons*, but their example calls skills that
exist only here; `implement-it` is a repo-local worktree dispatcher;
`add-workflow-schema-planning-rules-patch` ships planning *rules*, not the
orchestrators. Other projects also differ in isolation: some accept git
worktrees (a trusted `worktreeInit` hook), some cannot (tooling bound to one
checkout), some have no PR forge at all.

The inventory also found two live defects the refactor fixes: `ship-change`
(`SKILL.md:19`) cites CI helpers as `./scripts/list-recent-runs.ts` /
`scripts/show-failed-run.ts`, but both live in
`.pi/skills/ci-troubleshoot/scripts/`; and its CodeRabbit step (§7, `SKILL.md:154`)
runs unconditionally although `AGENTS.md:67` calls the CodeRabbit gate opt-in.

## What Changes

- **New package `@blackbelt-technology/pi-dashboard-openspec-pipeline`**
  (`packages/openspec-pipeline/`): the three orchestrator skills, their scripts
  (shipped as compiled ESM, no `tsx` or monorepo import needed), the
  `CodeReviewer` agent definition, and `spec-collateral`; skills run the bin by
  skill-relative path (`node <skill dir>/../../../dist/cli.js`), never `npx`. Requires the
  `eng-disciplines` package (doubt-driven-review, scenario-design, review-code).
  The deps gate's `packages/shared` helpers are vendored as a generated, drift-tested
  copy (shared stays the leaf source of truth).
- **Project config `.pi/openspec-pipeline.json`** (committed, versioned
  `"version": 1`): base branch/ref, isolation mode, branch template, test levels
  and commands, optional test harness up/down, verify commands, enforcer gate
  list, review engines (local reviewer model; remote engine coderabbit|none),
  forge (github|gitlab|none, merge strategy), optional mockups and dashboard URL.
  A resolver (`openspec-pipeline config --json`) validates it, applies defaults
  and mode implications, and is the only way skills read settings. Config values
  are executed, so they are trust-gated: a hash over the whole resolved config
  (minus a named non-executable allowlist), a human-only TTY grant, and an
  `openspec-pipeline exec <key>` wrapper skills use instead of shelling out
  config strings; refs, remotes and models are validated before substitution.
- **Three isolation modes**, chosen per project:
  - `worktree` — today's flow; planning commit on base, ship-it in
    `<worktreeDir>/<prefix><change>` on `branch`, worktree removed after merge.
  - `branch` — same checkout; ship-it creates the change branch from the local
    base HEAD (carries the planning commit; refuses a dirty tree on first entry),
    ship-change integrates/PRs/merges, then switches back to base and deletes the
    branch (after verifying the PR merged). One change at a time.
  - `in-place` — no branch, no PR: ship-it implements on the current branch (diff
    base = HEAD at entry), ship-change runs the local verify gates, archives and
    makes one archive commit; push optional.
  `plan-proposal`'s "stop at the worktree boundary" becomes "stop at the
  isolation boundary" with a mode-specific report.
- **Setup wizard skill `setup-openspec-pipeline`**: detects facts (git remote and
  default branch, package manager and test scripts, `gh`/`glab`, docker compose,
  a trusted `worktreeInit` hook, OpenSpec CLI, dashboard reachability), asks the
  decisions in one `ask_user` batch (plain-chat fallback), writes the config,
  offers `pi-spec-driven` Enable, and — when the dashboard supports
  `.pi/workflows/` (`add-project-workflows`) — writes a mode-matching
  `.pi/workflows/openspec.yaml`. Re-runnable: shows a diff before overwriting.
- **project-init coding profile** offers the wizard after the OpenSpec step.
- **Dashboard-independent degradation**: no dashboard → deps gate runs its
  offline parser, worktree ops use plain git; no `@review` role → config model
  literal; no subagent tool (or `CodeReviewer` unresolved) → reviewer runs as a
  read-only `pi -p` subprocess with the generated prompt and a CLI-enforced deadline; no `ask_user` → plan-proposal asks in chat and stops.
- **This repo becomes consumer #1**: its values move to `.pi/openspec-pipeline.json`
  (worktree mode); repo-local `.pi/skills/{plan-proposal,ship-it,ship-change}`
  are removed in favour of the package; golden tests pin that this repo's resolved
  config reproduces every literal the skills use today.
- **Not included:** `ship-batch` (dashboard-only parallel runner, stays
  repo-local; only its paths/tests are repointed), `implement-it` (stays a separate change; in
  worktree mode it becomes the wizard's suggested dispatcher), new forges beyond
  GitHub/GitLab/none, non-JS no-weakening heuristics.

## Capabilities

### New Capabilities
- `openspec-pipeline-config`: config file schema, resolver, defaults, mode implications, validation errors.
- `openspec-pipeline-setup`: detection, wizard questions, file writes, re-run diff, workflow-file generation.
- `openspec-pipeline-isolation`: worktree / branch / in-place semantics per pipeline step.
- `openspec-pipeline-package`: packaging, skill/agent/script registration, dashboard-independent degradation.

### Modified Capabilities
- `plan-proposal-orchestrator`: base branch from config; boundary is the isolation boundary; fold categories from `tests.levels`.
- `ship-it-orchestrator`: harness/test/verify/gates from config; mode-aware entry, integration and teardown.
- `ship-workflow`: base ref from config; in-place mode has no integration/PR.
- `local-review-gate`: reviewer model, rubric path and diff base from config; subprocess fallback.
- `project-init-skill`: coding profile offers the pipeline wizard.

## Discipline Skills

- `doubt-driven-review` — the config schema and mode semantics become a published
  contract every adopting project commits; irreversible once others depend on it.
- `security-hardening` — the config carries shell commands (test, harness,
  enforcers) executed by skills from a pulled commit; branch/in-place modes run
  `git switch`/commit in the user's main checkout.
- `review-code` — non-trivial script refactor (deps gate vendoring, prompt
  generator parameters) and skill rewrites.
- `scenario-design` — three modes × three skills × dashboard/no-dashboard is a
  large behaviour matrix; needs explicit scenarios.
- `observability-instrumentation` — ship-it run records must name the mode and
  resolved config hash so a failed run in another project is diagnosable.

## Impact

- New: `packages/openspec-pipeline/**` (skills, scripts src+dist, agents,
  config schema, tests), `.pi/openspec-pipeline.json`.
- Moved/removed: `.pi/skills/plan-proposal`, `.pi/skills/ship-it` (+ `scripts/`),
  `.pi/skills/ship-change`, `.pi/agents/CodeReviewer.md`,
  `scripts/spec-collateral.mjs` (stays as a thin wrapper for repo callers).
- Updated: `.pi/skills/ship-batch` (paths/tests repointed only), `packages/extension/.pi/skills/project-init`
  (wizard offer), root `vitest.config.ts`, AGENTS.md routing text, `docs/`
  (pipeline guide via DocScribe), release workflow package list.
- Repointed consumers of the moved skills/scripts (full list: `coupling-inventory.md` §6):
  `scripts/__tests__/{ship-it-manifest,ship-it-no-weakening,budget-assertions}.test.*`,
  `packages/shared/src/__tests__/{spec-collateral-wiring,explore-mockup-adoption-wiring,ship-it-codeql-wiring}.test.ts`,
  `packages/extension/src/__tests__/command-path-mapping.test.ts`,
  `.pi/skills/ship-batch/{vitest.config.ts,scripts/__tests__/skill-contract.test.ts}`, `.pi/agents/*`.
- Package registration copies the layout of `packages/eng-disciplines` / `packages/openspec-workflow`
  (no checklist skill exists).
- Related/sequencing: `add-workflow-schema-planning-rules-patch`,
  `refine-eng-disciplines-from-pocock` and `migrate-budget-assertions` edit
  plan-proposal/ship-it/ship-change text or the same requirements — `blocked_by` in
  `dependencies.yaml`: land them first; `add-project-workflows`
  (optional workflow-file generation), `implement-it` (worktree dispatcher).
- Rollback: restore the repo-local skills from git and delete the config; other
  projects uninstall the package.
