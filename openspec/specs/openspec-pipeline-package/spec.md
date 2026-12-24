# openspec-pipeline-package Specification

## Purpose
TBD - created by archiving change add-portable-openspec-pipeline. Update Purpose after archive.

## Requirements

### Requirement: The pipeline ships as one package

`@blackbelt-technology/pi-dashboard-openspec-pipeline` SHALL register the skills
`plan-proposal`, `ship-it`, `ship-change` and `setup-openspec-pipeline`, the agent
definition `CodeReviewer` (shipped in `agents/`, no `pi.agents` manifest key), one pi
extension (the task tick guard, shipped as source and loadable without the dashboard), and a
bin `openspec-pipeline` whose subcommands run the compiled scripts without `tsx` and
without importing any other workspace package at runtime. The skills SHALL invoke the
bin as `node "<skill directory>/../../../dist/cli.js"` and SHALL NOT use `npx`.
`packages/shared` SHALL NOT depend on this package; helpers copied from it SHALL be
generated and guarded by a drift test.

#### Scenario: Runs outside the monorepo
- **GIVEN** the packed tarball installed into an empty temp project
- **WHEN** `npx openspec-pipeline config --json` and `npx openspec-pipeline deps-gate --change x` run
- **THEN** both start without module-resolution errors

#### Scenario: One copy of each skill
- **WHEN** the repository is checked after migration
- **THEN** no `.pi/skills/{plan-proposal,ship-it,ship-change}` directory exists and the frontmatter `name` values of all `SKILL.md` files under `.pi/skills/` and the packages' skill directories contain each of `plan-proposal`, `ship-it`, `ship-change` exactly once, located in this package

#### Scenario: Skills find the installed bin
- **GIVEN** the package installed in a project with no `openspec-pipeline` on `PATH`
- **WHEN** a skill runs its config step
- **THEN** it executes `dist/cli.js` relative to its own directory and no network fetch occurs

#### Scenario: Vendored copy drift
- **WHEN** `packages/shared/src/openspec-dependencies.ts` changes without regenerating the package's copy
- **THEN** the drift test fails

#### Scenario: Extension ships in the tarball
- **GIVEN** the packed tarball installed into an empty temp project
- **WHEN** the file named in `pi.extensions` is loaded
- **THEN** it exists, loads without importing another workspace package, and registers its handlers

### Requirement: The pipeline works without the dashboard

Without a reachable dashboard the dependency gate SHALL use its offline parser,
worktree operations SHALL use plain git, the reviewer model SHALL come from
`review.local.model`, and when no subagent tool exists, or the `CodeReviewer` agent
type does not resolve, the reviewer SHALL run as a `pi` subprocess started with
`-p --no-session --model <m>` (`<m>` = `review.local.model`, with an `@role[:level]`
alias resolved by the CLI itself from `~/.pi/agent/providers.json#roles` to a
concrete `provider/id[:level]` — `pi --model` never receives an alias) and the read-only tool allowlist of
`CodeReviewer` (`read,grep,find,ls,bash`), with the generated prompt on stdin and
the isolation root as working directory. The CLI SHALL enforce
`review.local.timeoutMs` itself (kill the subprocess group on expiry; no
`timeout(1)`), and SHALL fail the round when `git status --porcelain` or HEAD
differ before and after the subprocess.

#### Scenario: Reviewer subprocess fallback
- **GIVEN** no subagent tool and `review.local.model` set
- **WHEN** ship-it reaches the local review step
- **THEN** it runs one `pi` subprocess with that model and the read-only tool allowlist and parses its reply with the same gate as the subagent path

#### Scenario: Subprocess deadline enforced
- **GIVEN** a `pi` executable that never exits and `review.local.timeoutMs` of 500
- **WHEN** the subprocess reviewer runs
- **THEN** the CLI sends SIGTERM to the process group at the deadline and SIGKILL 2000 ms later, exits within `timeoutMs` + 2500 ms, no child or grandchild process of the stub is alive, and the round fails naming the timeout

#### Scenario: Subprocess mutated the tree
- **GIVEN** a `pi` stub that writes a file in the working directory
- **WHEN** the subprocess reviewer finishes
- **THEN** the round fails naming the changed paths and its reply is not parsed

#### Scenario: Role alias on the subprocess path
- **GIVEN** `review.local.model` is `@review`, `providers.json#roles.review` is `anthropic/claude-x` and the subprocess reviewer is used
- **WHEN** the CLI spawns `pi`
- **THEN** the recorded argv contains `--model anthropic/claude-x` and no argument starting with `@`

#### Scenario: Unresolvable role alias on the subprocess path
- **GIVEN** `review.local.model` is `@review` and `providers.json` has no `review` role
- **WHEN** the subprocess reviewer is requested
- **THEN** the CLI exits non-zero with an error naming `review.local.model`, spawns no `pi` process and does not use the session default model

#### Scenario: CodeReviewer does not resolve
- **GIVEN** the `Agent` tool exists but the `CodeReviewer` agent type does not resolve
- **WHEN** ship-it reaches the local review step
- **THEN** it uses the subprocess reviewer instead of an unisolated inline review

### Requirement: Runs are attributable to a config

Every ship-it run record SHALL include the isolation mode, `configHash` and package
version.

#### Scenario: Run record names the mode
- **WHEN** a ship-it review round is recorded
- **THEN** the run state file contains `mode`, `configHash` and `packageVersion`
