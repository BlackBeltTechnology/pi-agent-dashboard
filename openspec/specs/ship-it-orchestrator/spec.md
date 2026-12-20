# ship-it-orchestrator Specification

## Purpose
Worktree-side implementation orchestrator for an OpenSpec change. Idempotent entry gated on filesystem reality (an automated scenario is done only when its test file exists and passes the docker harness, never the checkbox alone); owns the red-test fix loop with a no-weakening guardrail; delegates the harness lifecycle with strict teardown ordering; drives `ship-change` inline with a manifest-aware defer; and provides a boundary-reverse escape hatch (`SHIP_IT_BLOCKED.md`) back to planning.

## Requirements

### Requirement: Idempotent entry gated on filesystem reality

The `ship-it` skill SHALL run inside the isolation configured by `isolation.mode` (a git worktree, the change branch of the checkout, or the current branch in `in-place` mode) and be idempotent: after resolving the pipeline config its first act is `openspec status` for orientation, but it SHALL treat an `automated`
manifest scenario as satisfied only when its test file exists AND passes in the configured test gate (the harness when `harness.enabled`, else the level commands) — never on the `tasks.md` checkbox alone. A hand-checked or
prior-partial `- [x]` MUST NOT be trusted as proof an automated test is done.

A `SHIP_IT_BLOCKED.md` already present in the change directory at entry means a
previous invocation handed the change to a human. An interactive run SHALL show
its cause and ask via `ask_user` whether to resume; on resume it SHALL copy the
file's content into the new invocation's run directory (outside version
control, beside that invocation's review records) and remove the file, and on refusal it SHALL stop without changes. A headless run SHALL exit
non-zero naming the file and SHALL NOT start any fix loop or review round.
Removing the file, or answering resume, is the human decision that lets a new
invocation start a new review budget.

#### Scenario: Checkbox says done but test file missing
- **WHEN** an `automated` scenario's task is `- [x]` but its test file is absent
- **THEN** `ship-it` treats the scenario as NOT done, authors the test, and runs it before continuing

#### Scenario: Re-invocation after a partial run
- **WHEN** `ship-it` is invoked again on a partially-implemented isolation
- **THEN** it re-verifies each automated scenario against test-gate results and does only the remaining work to reach all-green, reaching the same end state as a fresh run

#### Scenario: Headless re-invocation after a hand-back is refused
- **WHEN** a headless `ship-it` starts while `SHIP_IT_BLOCKED.md` exists in the change directory
- **THEN** it exits non-zero naming `SHIP_IT_BLOCKED.md`
- **AND** no review round and no fix cycle runs

#### Scenario: Interactive resume is an explicit decision
- **WHEN** an interactive `ship-it` starts while `SHIP_IT_BLOCKED.md` exists
- **THEN** `ask_user` shows the recorded cause and asks whether to resume
- **AND** on resume the previous cause is copied into the new invocation's run directory and the file is removed
- **AND** on refusal nothing is changed

### Requirement: Per-task checkbox cadence

The `ship-it` skill SHALL instruct the implementing agent to mark each `tasks.md` task `- [ ]` → `- [x]` immediately after that task is implemented and verified, as its own edit, before starting the next task. It MUST NOT batch-tick several tasks at the end of a group (id loops, multi-id substitutions, or a bulk replace of every box), and MUST NOT perform the tick inside a `git add` or `git commit` command. The checklist is the user's live progress view; the checkbox remains non-authoritative for automated-test completion.

#### Scenario: Group of tasks implemented
- **WHEN** the agent finishes tasks 2.1, 2.2 and 2.3 in turn
- **THEN** each box is ticked right after its own task is verified, in three separate edits
- **AND** no single command ticks all three

#### Scenario: Commit after a task
- **WHEN** the agent commits work for a completed task
- **THEN** the checkbox was already ticked in an earlier, separate edit, not by the commit command

### Requirement: ship-it owns the red-test fix loop

When an authored test runs red, `ship-it` SHALL drive the fix itself (edit code
or test, re-run the test gate); it MUST NOT re-invoke `openspec-apply` on an
already-checked task, because apply does not revisit checked tasks. The same loop
SHALL also carry the fixes for `issue(blocking)` findings raised by the step-4.5
review checkpoint; after each such fix it SHALL re-run the test gate and the
step-4.4 enforcers before another review round is requested.

The loop SHALL be bounded by progress-making cycles for **red tests** — a cycle
that produces no change SHALL immediately escalate rather than count against the
bound. That progress rule SHALL NOT be the bound for **review findings**: a
non-deterministic reviewer can emit a fresh finding every round, so every cycle
would register as progress and the bound would never fire. Review rounds SHALL
instead be bounded by an explicit count of at most two, raised by exactly one
round per human approval given at the cap in an interactive run (see the
`local-review-gate` capability). Both bounds escalate to the same
boundary-reverse (step-5) escape hatch, whichever trips first; at the review cap
an interactive run first asks the human whether to add one round.

`ship-it` MUST NOT reach green by weakening a test, including when the fix
answers a review finding.

#### Scenario: Red test, fix makes progress
- **WHEN** a test-gate run is red and `ship-it` makes a code/test change
- **THEN** it re-runs the test gate and continues, counting the cycle toward the bound

#### Scenario: Blocking review finding, fix makes progress
- **WHEN** the step-4.5 checkpoint returns an `issue(blocking)` finding and `ship-it` makes a code/test change
- **THEN** it re-runs the test gate and the step-4.4 enforcers and performs exactly one verification round
- **AND** the review is bounded by the round cap, not by the no-progress rule

#### Scenario: No-progress cycle
- **WHEN** a fix cycle produces no change to the worktree
- **THEN** `ship-it` stops the loop immediately and surfaces the blocker (per the escape hatch), rather than spinning

#### Scenario: A reviewer that keeps finding new issues still terminates
- **WHEN** the reviewer returns a different `issue(blocking)` finding on each round, so every cycle changes the worktree
- **THEN** a headless `ship-it` still terminates after the second review round and takes the escape hatch rather than looping
- **AND** an interactive `ship-it` runs no round beyond the second without a human approval recorded for that round

#### Scenario: Weakening a test is rejected
- **WHEN** a cycle's diff of the test file would add `.only`, `skip`, delete the test, or weaken an assertion
- **THEN** `ship-it` rejects that change and does not use it to reach green
- **AND** this holds whether the cycle answers a red test or a review finding

#### Scenario: A review fix that breaks an enforcer is caught before re-review
- **WHEN** a fix for a blocking finding makes a step-4.4 enforcer exit non-zero
- **THEN** no verification round is requested
- **AND** the enforcer failure re-enters the fix loop first

### Requirement: Manifest-aware defer via ship-change, run inline

`ship-it` SHALL execute `ship-change`'s procedure inline (not as a black-box
subagent) so it retains step-level control. The defer rule SHALL read the
manifest: when `test-plan.md` exists, a leftover `- [ ]` task is deferrable only
if it maps to a `manual-only` manifest row; any other leftover is real work and
SHALL stop the ship. When `test-plan.md` is absent (legacy change), the existing
keyword-based defer SHALL apply unchanged.

#### Scenario: Only manual-only tasks remain
- **WHEN** every leftover task maps to a `manual-only` manifest row
- **THEN** `ship-it` marks them deferred-to-post-merge and proceeds to archive, PR, CI, and merge

#### Scenario: A non-manual leftover remains
- **WHEN** a leftover `- [ ]` task does not map to a `manual-only` manifest row
- **THEN** `ship-it` stops and reports real work remaining, without shipping

#### Scenario: Legacy change without a manifest
- **WHEN** the change has no `test-plan.md`
- **THEN** `ship-it` applies `ship-change`'s current keyword defer behavior unchanged

### Requirement: Harness lifecycle delegated with strict teardown ordering

When `harness.enabled` is true, `ship-it` SHALL obtain the harness and its port by running the configured `harness.up` command from inside the isolation root (this repo: `docker/test-up.sh`, which allocates on first run and reuses on re-up) and reading the derived port from the file named by `harness.stateFile` (this repo: `.pi-test-harness.json`); it SHALL NOT hardcode a port. It SHALL wrap the harness in a trap/finally so the configured `harness.down` command runs on red test, abort, or partial start, and SHALL tear the harness down BEFORE `ship-change` attempts isolation cleanup (worktree removal in `worktree` mode). When `harness.enabled` is false, `ship-it` SHALL run the `tests.levels.*.cmd` commands directly and SHALL run neither `harness.up` nor `harness.down`.

#### Scenario: Port read from state file
- **WHEN** `ship-it` starts the harness
- **THEN** it runs the suite against the port recorded in `harness.stateFile`, not a fixed port

#### Scenario: Teardown precedes worktree removal
- **WHEN** the ship reaches worktree removal
- **THEN** `harness.down` has already run so no leaked container makes the worktree busy

#### Scenario: Abort mid-run
- **WHEN** `ship-it` aborts or a `harness.up` start is partial
- **THEN** the trap runs `harness.down`, leaving no orphaned harness for that isolation

#### Scenario: Harness disabled
- **GIVEN** `harness.enabled` is false
- **WHEN** `ship-it` reaches the test gate
- **THEN** it runs each `tests.levels.*.cmd` directly and executes neither `harness.up` nor `harness.down`

### Requirement: Boundary-reverse escape hatch

`ship-it` SHALL provide a reverse path across the isolation boundary. When
`openspec-apply` reveals a design issue, or the fix-loop bound is exhausted,
`ship-it` MUST NOT headlessly rewrite planning artifacts. It SHALL leave the isolation (worktree, change branch or current-branch changes) intact, write a `SHIP_IT_BLOCKED.md` report in the change directory
naming the failing scenario or design gap, exit non-zero, and surface via the dashboard when it is reachable (otherwise through the non-zero exit and the report file alone) so a human re-enters `plan-proposal`/`doubt-driven-review` on the base branch. A headless run that stops in step 4.4b on new CodeQL alerts SHALL use the
same report, listing each alert's rule, file, line and message and how to
resolve it — resume `ship-it` interactively, after which step 4.4b asks per
alert, or fix or `--accept` by hand and delete the report — not by re-planning.

#### Scenario: Apply surfaces a design issue
- **WHEN** apply reports that implementation reveals a design issue
- **THEN** `ship-it` writes `SHIP_IT_BLOCKED.md`, exits non-zero, leaves the isolation unmodified beyond the report, and does not edit `proposal.md`/`design.md`

#### Scenario: Fix bound exhausted
- **WHEN** the red-test fix loop exhausts its progress-making bound
- **THEN** `ship-it` writes `SHIP_IT_BLOCKED.md` naming the failing scenario and stops for human handoff

#### Scenario: Headless CodeQL stop
- **WHEN** a headless run stops in step 4.4b on new CodeQL alerts
- **THEN** `ship-it` writes `SHIP_IT_BLOCKED.md` listing each alert's rule, file, line and message, exits non-zero, and does not edit `proposal.md`/`design.md`

### Requirement: Steps 4.4 and 4.5 sit between the test gate and the inline ship-change drive

`ship-it`'s procedure SHALL contain a deterministic enforcer step 4.4 and a
semantic review step 4.5, in that order, executed only after every automated
scenario is green in the test gate and strictly before any `ship-change` step runs. Step 4.4 SHALL run each command of `gates.enforcers` in order, with `{baseRef}` expanded (this repo's list: `check-conventions.mjs --base {baseRef}`, the `kb dox lint` byte-arm gate, `i18n:lint --strict`, `i18n:parity`, and `check-budget-assertions.mjs`); an empty list runs nothing. While the budget guard exits non-zero, step 4.5 SHALL NOT run and the failure goes to the step-4 fix loop. When `gates.codeql.enabled` is true, step 4.4 SHALL also run the configured CodeQL baseline-diff check (this repo: `node scripts/codeql-local.mjs --check-baseline-diff {baseRef}`). When `gates.codeql.enabled` is true, a step 4.4b SHALL run between 4.4 and 4.5; when it is false, step 4.4b does not run and step 4.5 follows step 4.4. Step 4.4b runs the local CodeQL ratchet; when CodeQL is unavailable it logs the skip and continues; it prunes stale baseline entries with `--prune` and stages the lowered baseline; on new alerts it asks the user, per alert, to fix it or accept it into the baseline with a reason (offering the `operator-authz` reason as a preset only for `js/path-injection`, `js/command-line-injection` and `js/shell-command-constructed-from-input`), stages the baseline after each accept, applies accepts before routing fixes to the fix loop, and ends with a closing `--check-baseline-diff {baseRef}` (with `--no-growth` in a headless run) that gates step 4.5; in a headless run new alerts are written to `SHIP_IT_BLOCKED.md` and the run stops. A script error (exit 2) is shown with retry/abort in an interactive run and written to `SHIP_IT_BLOCKED.md` in a headless run; a baseline-diff violation in step 4.4 or in the closing check is shown with revert/abort in an interactive run and written to `SHIP_IT_BLOCKED.md` in a headless run; neither enters the red-test fix loop. Step 4.4b SHALL change the CodeQL baseline file (`gates.codeql.baselineFile`; this repo: `codeql-baseline.json`) only through the script's `--prune` and `--accept`. Step 4.4b SHALL NOT make a model call. The skill's
composed-skills list SHALL name `review-code`. Step 4.5 SHALL obtain the
reviewer prompt from the skill's prompt generator and pass it verbatim, and
SHALL validate the fix ledger before requesting any verification round.

#### Scenario: Ordering is enforced

- **WHEN** `ship-it` runs to completion
- **THEN** step 4.4 executes after the test gate
- **AND** step 4.5 executes after step 4.4
- **AND** both execute before the first `ship-change` step

#### Scenario: Cheap deterministic failure precedes the model call

- **WHEN** a step-4.4 enforcer exits non-zero
- **THEN** step 4.5 does not run
- **AND** no reviewer model call is spent

#### Scenario: Skill documents the composition

- **WHEN** the packaged `ship-it` `SKILL.md` is read
- **THEN** it describes steps 4.4 and 4.5
- **AND** its Composed skills section names `review-code`
- **AND** step 4.5 instructs running the prompt generator and passing its output verbatim
- **AND** step 4.5 instructs validating the fix ledger before any verification round
- **AND** it describes step 4.4b and the CodeQL baseline-diff check in step 4.4
- **AND** its Guardrails state that review rounds are capped at two, that only a human approval at the cap adds a round (one per approval), that the orchestrator never renews its own budget, and that headless runs and hand-backs escalate via the boundary-reverse (step-5) escape hatch

#### Scenario: Step 4.4b sits between 4.4 and 4.5

- **WHEN** `ship-it` runs to completion with CodeQL installed
- **THEN** step 4.4b executes after step 4.4 and before step 4.5
- **AND** a step-4.4b failure prevents step 4.5 from running

#### Scenario: New CodeQL alert in an interactive run

- **WHEN** step 4.4b reports a new alert in an interactive run
- **THEN** the user is asked whether to fix it or accept it with a typed reason, plus an `operator-authz` preset when the alert's rule is one of the three preset rules
- **AND** an accepted alert is written with `--accept` and its reason, and the CodeQL baseline file is staged
- **AND** a fix routes to the step-4 fix loop, after which steps 4.4 and 4.4b run again

#### Scenario: New CodeQL alert in a headless run

- **WHEN** step 4.4b reports a new alert in a headless run
- **THEN** `SHIP_IT_BLOCKED.md` is written naming each new alert's rule, file and line
- **AND** the run exits non-zero without asking

#### Scenario: CodeQL unavailable

- **WHEN** step 4.4b's script prints `CODEQL SKIPPED:`
- **THEN** ship-it records the skip in its output, runs the closing baseline-diff check, and continues to step 4.5 when it passes

#### Scenario: Stale entries pruned with the change

- **WHEN** step 4.4b finds baseline entries with fewer current results than recorded
- **THEN** it runs `--prune` and stages the CodeQL baseline file with the change

#### Scenario: Headless run never grows the baseline

- **WHEN** a headless run reaches the closing check of step 4.4b with a baseline that adds a key or raises a count relative to the base ref (`{baseRef}`)
- **THEN** the check runs with `--no-growth` and fails
- **AND** `SHIP_IT_BLOCKED.md` names the entry and step 4.5 does not run

#### Scenario: The budget guard stops the ship gate

- **WHEN** a blocking-lane test holds an unlisted budget assertion
- **THEN** step 4.4 SHALL fail on the `node scripts/check-budget-assertions.mjs` enforcer of `gates.enforcers` and step 4.5 SHALL NOT run

#### Scenario: CodeQL gate disabled
- **GIVEN** `gates.codeql.enabled` is false
- **WHEN** `ship-it` completes step 4.4
- **THEN** step 4.4b does not run and step 4.5 follows step 4.4

#### Scenario: Enforcers come from the config
- **GIVEN** `gates.enforcers` lists one command
- **WHEN** step 4.4 runs
- **THEN** exactly that command runs, with `{baseRef}` expanded, and no other repo-specific script is invoked

### Requirement: Dependency gate at ship-it entry

At entry, after the existing `SHIP_IT_BLOCKED.md` idempotency check and before any implementation step, ship-it SHALL run `openspec-pipeline deps-gate --change <name>` (the packaged `dist/cli.js`, never `npx`) from the isolation root (the gate defaults its `cwd` to `process.cwd()`, so it must not run from the skill directory) with a 60-second overall timeout and act on its JSON verdict `{ status: "ok" | "warn" | "blocked", mode: "online" | "offline", blockers: [{ change, state: "open" | "satisfied" | "unknown", source }], issues: [{ code, severity, message }], notes: string[] }`. A crash, a timeout or unparseable output SHALL be recorded as "dependencies not checked" and SHALL NOT stop the run. When `gates.deps.enabled` is false the gate SHALL be skipped and recorded as "dependencies not checked".

The script SHALL:
- resolve the dashboard HTTP base the way the extension does (`resolveDashboardPorts` precedence: `PI_DASHBOARD_PORT` / `DASHBOARD_PORT`, then `~/.pi/dashboard/config.json`, then 8000, on `localhost`);
- call `GET /api/openspec/dependencies?cwd=<cwd>&change=<name>` with a 5-second timeout per request, retrying 503 `pending` at most 3 times, 2 seconds apart;
- on connection failure, timeout, exhausted retries or any other non-2xx (e.g. 403 `cwd-not-tracked` in CI or a remote dashboard) use the offline path: parse `openspec/changes/<name>/dependencies.yaml` with the parser vendored in the pipeline package (a generated copy of `packages/shared/src/openspec-dependencies.ts`, drift-tested, so the file rules are identical), drop names in `not_blocked_by`, resolve each remaining blocker `<b>` against `openspec/changes/<b>/` (open) and a directory named exactly `openspec/changes/archive/<YYYY-MM-DD>-<b>` (satisfied), and report unresolved names as unknown. The offline path detects `invalid-file` and `self-reference` only; the verdict SHALL say that cycles and inferred edges were not checked;
- because implementation runs before the step-2.5 base integration, run `git fetch -- <git.remote> <git.baseBranch>` (argument array, values validated per the config capability) with a 10-second timeout (using the existing ref on failure) and treat an open blocker as satisfied when an entry of `git ls-tree --name-only {baseRef} openspec/changes/archive/` has the basename `<YYYY-MM-DD>-<b>`, noting that the integration is still pending; this check is skipped when `{baseRef}` does not resolve (for example, no remote).

- Any `error` issue (`invalid-file`, `self-reference`, and — online only — declared `cycle`) SHALL stop the run through the existing escape hatch (`SHIP_IT_BLOCKED.md`), naming the issue.
- Open blockers SHALL produce a warning listing them. Interactive runs SHALL confirm continuation via `ask_user`; declining SHALL write `SHIP_IT_BLOCKED.md` naming the open blockers and stop. Headless runs SHALL continue and record the warning in the final report.
- Warnings (including inferred-cycle warnings), satisfied, related and overlap entries SHALL NOT interrupt.

#### Scenario: Declared cycle blocks the run

- **GIVEN** the dashboard is reachable
- **WHEN** the change is part of a declared dependency cycle
- **THEN** ship-it SHALL write `SHIP_IT_BLOCKED.md` naming the cycle and SHALL NOT start implementation

#### Scenario: Open blocker warns headless

- **GIVEN** a headless run and the change is blocked by the active `add-x`
- **WHEN** ship-it starts
- **THEN** it SHALL continue
- **AND** its final report SHALL list `add-x` as an unarchived blocker

#### Scenario: Dashboard unreachable

- **GIVEN** the dashboard API does not answer within 5 seconds and `dependencies.yaml` lists a blocker archived in the checkout
- **WHEN** ship-it starts
- **THEN** it SHALL resolve the blocker as satisfied from `archive/` and proceed without a warning
- **AND** the report SHALL state that cycles were not checked

#### Scenario: Blocker archived on develop after branching

- **GIVEN** the checkout still has `openspec/changes/add-x/` active and `{baseRef}` has `openspec/changes/archive/2026-10-20-add-x`
- **WHEN** ship-it starts
- **THEN** `add-x` SHALL count as satisfied, with a note that the base integration is pending
- **AND** no `ask_user` SHALL be raised for it

#### Scenario: Cold dashboard cache

- **GIVEN** the dashboard answers 503 `{ pending: true }` twice, then 200
- **WHEN** ship-it starts
- **THEN** it SHALL use the 200 response, having waited no more than 3 retries

### Requirement: ship-it resolves and trusts the pipeline config first

`ship-it` SHALL run `openspec-pipeline config --json` as its first step and SHALL run no command taken from the config before the `commandsHash` is trusted. On a missing config it SHALL stop naming `setup-openspec-pipeline`; for an untrusted hash in a headless run it SHALL write `SHIP_IT_BLOCKED.md` and run nothing.

#### Scenario: Missing config stops the run
- **WHEN** `ship-it` starts in a project without `.pi/openspec-pipeline.json`
- **THEN** it stops before any git or test command and names `setup-openspec-pipeline`

#### Scenario: Untrusted commands headless
- **GIVEN** a headless run whose `commandsHash` is not trusted
- **WHEN** `ship-it` starts
- **THEN** `SHIP_IT_BLOCKED.md` is written and no config command runs

### Requirement: Entry follows the isolation mode

`ship-it` SHALL derive the change name from the worktree directory name or `--change` (`worktree`), from `--change` or else from the current branch matched against `git.branchTemplate` (`branch`), and SHALL require `--change` in `in-place` mode. It SHALL write an entry record (mode, branch, `planningRef`, `startRef`) on first entry. On first entry in `branch` and `in-place` mode it SHALL require a clean tree; on re-entry with a matching entry record a dirty tree SHALL NOT be refused. In `branch` mode it SHALL create the change branch from the local base branch HEAD (or switch to it if it exists); in `branch` and `in-place` mode it SHALL refuse on a detached HEAD. `--mode` SHALL be accepted only for the transition `worktree` → `branch`; every other differing value SHALL be refused. The `--change`, `--mode` and config-derived refs SHALL pass the value validation of the config capability before any git command.

#### Scenario: Branch mode creates the branch
- **GIVEN** `isolation.mode` is `branch`, a clean tree on the base branch
- **WHEN** `ship-it --change add-x` starts
- **THEN** the checkout is switched to a new branch named from `git.branchTemplate` created from the local base branch HEAD

#### Scenario: Branch mode derives the change from the branch
- **GIVEN** `isolation.mode` is `branch` and the checkout is on the branch `os/add-x` (template `os/{change}`)
- **WHEN** `ship-it` starts without `--change`
- **THEN** the change name is `add-x`

#### Scenario: Branch mode on the base branch needs a name
- **GIVEN** `isolation.mode` is `branch` and the checkout is on the base branch
- **WHEN** `ship-it` starts without `--change`
- **THEN** it stops naming the missing argument and changes nothing

#### Scenario: Branch mode on a branch that does not match the template
- **GIVEN** `isolation.mode` is `branch` and the checkout is on a branch that does not match `git.branchTemplate` (for example `random`, `os/` with an empty change, or a name failing the change-name regex)
- **WHEN** `ship-it` starts without `--change`
- **THEN** it stops naming the missing or unparseable `--change` and the template, and changes nothing

#### Scenario: In-place needs a change name
- **GIVEN** `isolation.mode` is `in-place`
- **WHEN** `ship-it` starts without `--change`
- **THEN** it stops naming the missing argument and changes nothing

#### Scenario: Re-entry after a hand-back is not refused for a dirty tree
- **GIVEN** `isolation.mode` is `branch`, an entry record for the change, the checkout on the change branch and untracked `SHIP_IT_BLOCKED.md` output
- **WHEN** `ship-it` starts again
- **THEN** it does not stop for the dirty tree and applies the idempotent-entry rules

#### Scenario: Allowed mode narrowing
- **GIVEN** `isolation.mode` is `worktree`
- **WHEN** `ship-it --mode branch` starts
- **THEN** it runs in branch mode for that change

#### Scenario: Other mode overrides refused
- **GIVEN** each configured mode paired with a requested mode other than `worktree` → `branch` (`worktree`→`in-place`, `branch`→`worktree`, `branch`→`in-place`, `in-place`→`worktree`, `in-place`→`branch`)
- **WHEN** `ship-it --mode <requested>` starts
- **THEN** it refuses and changes nothing

### Requirement: The test gate comes from the pipeline config

`ship-it` SHALL obtain its test commands only from `tests.levels.*.cmd`, its build and verify commands from `verify`, and its enforcer list from `gates.enforcers`; the skill text SHALL contain no default test runner. A level whose `needsHarness` is true SHALL run after `harness.up` when `harness.enabled`, and directly otherwise.

#### Scenario: Level command used
- **GIVEN** `tests.levels.unit.cmd` is `pytest -q`
- **WHEN** `ship-it` runs the test gate
- **THEN** `pytest -q` runs and no `npm` command is invoked
