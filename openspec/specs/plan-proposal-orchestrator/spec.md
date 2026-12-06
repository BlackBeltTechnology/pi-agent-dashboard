# plan-proposal-orchestrator Specification

## Purpose
Develop-side planning orchestrator for an OpenSpec change, main interactive session only. Composes existing skills — ensures planning artifacts exist, runs `doubt-driven-review` on `proposal.md`/`design.md`, then runs `scenario-design` and folds each automated scenario into `tasks.md` as a vanilla checkbox routed to its test category. The `test-plan.md` manifest is the single source of truth for automated-vs-manual. Stops at the git-worktree boundary and hands off to `ship-it`.

## Requirements

### Requirement: Planning-phase orchestration on develop, main session only

The `plan-proposal` skill SHALL orchestrate the planning phase of an OpenSpec
change on the `develop` branch by composing existing skills, and SHALL run only
in the main interactive session. It MUST NOT be spawned as a subagent, because
it invokes `doubt-driven-review` (which spawns a fresh-context reviewer, and a second
cross-model reviewer — automatically when a `@propose-review-N` role resolves,
otherwise after an interactive offer) and `scenario-design` (whose
proposal/design-stage gate calls `ask_user`), both of which require a live main
session.

#### Scenario: Invoked in the main session
- **WHEN** a user invokes `plan-proposal` for a change in the main session on `develop`
- **THEN** it ensures the planning artifacts exist (via `openspec-new-change`/`-ff`/`-continue`), then runs doubt-review and scenario folding as ordered steps

#### Scenario: Refused inside a subagent
- **WHEN** `plan-proposal` detects it is running inside a subagent context where nested reviewer spawn is blocked
- **THEN** it SHALL stop and surface that planning must run in the main session, rather than degrade the doubt-review

### Requirement: Doubt-review trigger on proposal or design authoring

`plan-proposal` SHALL run `doubt-driven-review` on `proposal.md` and `design.md`
whenever either is drafted or modified during the planning phase, passing
ARTIFACT + CONTRACT only (never the CLAIM). Cross-model review SHALL run
automatically when a `@propose-review-N` reviewer role resolves; the interactive
cross-model offer SHALL be surfaced only when no reviewer role resolves.

Before each doubt-review cycle, `plan-proposal` SHALL run the spec-collateral
scan for the change and include its output in the CONTRACT as advisory
candidate conflicting requirements for the reviewer to check one by one. The
reviewer prompt SHALL instruct the reviewer to verify claims against the
repository, to write `unverified` for any claim it cannot check instead of
asserting it, and to report every listed candidate the artifact contradicts.
If the scan cannot run or exits non-zero, `plan-proposal` SHALL report the
failure and proceed with the doubt-review without candidates; the scan never
blocks planning. A candidate the reviewer shows to be contradicted SHALL be
resolved by a delta or an artifact correction; recording it as unaffected is
reserved for a verified false positive. After folding scenarios into `tasks.md`,
`plan-proposal` SHALL run the scan once more and report any candidate not seen
in the doubt-review cycles; a real conflict among them returns planning to the
doubt-review step.

When authoring `design.md`, `plan-proposal` SHALL instruct the author to cite the
path, and the line when the statement is line-specific, for every statement
about existing code behaviour.

#### Scenario: Proposal drafted or edited
- **WHEN** `proposal.md` or `design.md` is created or changed within `plan-proposal`
- **THEN** it invokes `doubt-driven-review` on the changed artifact and reconciles findings before proceeding to folding

#### Scenario: Review reveals an actionable finding
- **WHEN** the doubt-review classifies a finding as valid + actionable
- **THEN** `plan-proposal` pauses for the artifact to be corrected before committing planning artifacts

#### Scenario: Scan output reaches the contract every cycle
- **WHEN** a doubt-review cycle starts
- **THEN** the spec-collateral scan has been run on the current artifacts
- **AND** when that scan completed, its candidate lists appear in the CONTRACT labelled as advisory

#### Scenario: Candidates introduced by the fold are surfaced
- **WHEN** folding adds a task naming an identifier that brings a new capability into the scan's first list
- **THEN** `plan-proposal` reports that candidate before committing

#### Scenario: A failing scan does not block planning
- **WHEN** the spec-collateral scan exits non-zero before a doubt-review cycle
- **THEN** `plan-proposal` reports the scan failure
- **AND** the doubt-review cycle still runs, with no candidate list in the CONTRACT

#### Scenario: Unverifiable claims are labelled, not asserted
- **WHEN** the doubt-review reviewer prompt is composed
- **THEN** it instructs the reviewer to mark claims it cannot verify as `unverified`

#### Scenario: Cross-model runs without asking when a role resolves
- **WHEN** a `@propose-review-N` role probes clean
- **THEN** the cross-model review runs without an interactive offer
- **AND** the offer is surfaced only when no reviewer role resolves

#### Scenario: Code claims in design carry citations
- **WHEN** `plan-proposal` drives the authoring of `design.md`
- **THEN** its instructions require a path (and line when specific) for each statement about existing code behaviour

### Requirement: Category-routed scenario folding into vanilla tasks

`plan-proposal` SHALL run `scenario-design`, then fold each `automated` scenario
into `tasks.md` as an ordinary checkbox task placed in the `## N.` task group that
owns the behaviour the scenario verifies (matched by the requirement or scenario the
row cites, else by the confirmed seam through which its observable is reached, which
`plan-proposal` infers from the row's observable; `test-plan.md` has no seam column), and routed to its test category (L1 unit,
L2 qa smoke, L3 e2e, electron, ci). Folded test tasks SHALL reference the nearest
existing spec of that category as a harness exemplar and carry the scenario Triple,
as plain text. Only a scenario spanning several groups MAY be folded into a final
integration group; the fold SHALL NOT create a trailing group of tests that belong
to earlier groups. `tasks.md` MUST remain vanilla checkbox format with no custom
parser-visible token, so `openspec list --json` (task counts) and the generated apply skill
parse it unchanged. A plain `Blocked by:` line under a group heading is not a
task line and is permitted.

#### Scenario: Automatable scenario folded to a category
- **WHEN** `scenario-design` routes a scenario to L3 e2e
- **THEN** `plan-proposal` writes a `- [ ]` task authoring `tests/e2e/<name>.spec.ts` that references an existing e2e spec exemplar and the scenario Triple

#### Scenario: Test lands in the behaviour's group
- **GIVEN** a `tasks.md` whose group `## 2.` implements the requirement a test-plan row cites
- **WHEN** the fold runs
- **THEN** that row's test task is written inside group `## 2.`
- **AND** no group consisting only of tests for earlier groups exists after the fold

#### Scenario: Cross-group scenario goes to the integration group
- **WHEN** a test-plan row cites requirements implemented by two different groups
- **THEN** its task is written in a final integration group

#### Scenario: tasks.md stays parser-safe
- **WHEN** the fold writes any test task
- **THEN** the task line contains only vanilla checkbox text and any manifest reference as ordinary prose, and `openspec list --json` reports the same `totalTasks`/`completedTasks` as before the reference was added

### Requirement: Manifest is the source of truth for automated-vs-manual

`scenario-design`'s `test-plan.md` SHALL carry, per scenario row, a `level` and a
`disposition` of `automated` or `manual-only`. This manifest — not any `tasks.md`
tag — SHALL be the single source of truth for whether a scenario is an
automated must-pass test or a genuinely manual check. `manual-only` covers
scenarios with no automatable observable (aesthetics, hardware, subjective).

#### Scenario: Disposition recorded in the manifest
- **WHEN** `scenario-design` classifies a scenario as un-automatable
- **THEN** its `test-plan.md` row records `disposition: manual-only`, and no automated test task is folded for it

#### Scenario: Human reviews dispositions on the correct artifact
- **WHEN** the planning phase presents the fold for review
- **THEN** the `automated`/`manual-only` dispositions are visible in `test-plan.md`, the artifact the human already reviews in planning

### Requirement: Stop at the worktree boundary

After the planning artifacts — `proposal.md`, `design.md`, `specs/**`, `tasks.md`,
`test-plan.md`, `dependencies.yaml` when the change has one, and, when mockups were adopted, the change's `mockups/**` plus the
adoption's root-side edits (`mockups/AGENTS.md`, renamed-away sources) — are
committed to
`develop`, `plan-proposal` SHALL stop at the point a worktree is spawned from that
commit, handing control to a human checkpoint. It SHALL NOT continue into the
implementation phase itself.

#### Scenario: Planning complete
- **WHEN** proposal, design, specs, tasks, test-plan, and any change mockups are committed and the worktree is created
- **THEN** `plan-proposal` reports readiness and stops, instructing the user to run `ship-it` inside the worktree

#### Scenario: Dependencies declaration is committed
- **GIVEN** a change on `pi-spec-driven` patch 2 with `dependencies.yaml`
- **WHEN** `plan-proposal` commits the planning artifacts
- **THEN** `dependencies.yaml` SHALL be part of that commit

### Requirement: Adopt pending mockups before doubt-review
When drafting via `openspec-new-change`/`-ff`/`-continue`, `plan-proposal` SHALL
state "plan-proposal is driving this change" in its request. After planning
artifacts exist and before `doubt-driven-review`, it SHALL offer every
offerable `Pending change` row in `mockups/AGENTS.md` not already declined in the
session via one `ask_user` multiselect, where offerability, order, and labels of
live-component mocks follow the `explore-mockup-adoption` decision filter, and
adopt each chosen entry using the mechanics defined by that adoption requirement.
The step SHALL be idempotent: with no offerable rows it asks nothing and changes
nothing.

#### Scenario: Pending mockup adopted
- **WHEN** `plan-proposal` runs and a `Pending change` row exists that the user selects
- **THEN** the entry is moved into the change and referenced from `proposal.md` before doubt-review runs

#### Scenario: Only rejected live mocks pending
- **WHEN** every marked row is a live mock whose `decision.json` is `rejected`
- **THEN** the step asks nothing, moves nothing, and reports the rejected mocks as skipped

#### Scenario: Already adopted
- **WHEN** the mockup was adopted earlier (e.g. by the `config.yaml` proposal rule) so no marked row remains
- **THEN** the step asks nothing and changes nothing

#### Scenario: Pending mockup declined
- **WHEN** the user selects none of the offered rows
- **THEN** nothing moves, the rows stay marked, and they are not re-offered in the same session

### Requirement: Seams under test are confirmed during planning

When the change's `design.md` contains a `## Seams under test` section,
`plan-proposal` SHALL, after `scenario-design` and before folding, ask the user once
(its own `ask_user` step, not `scenario-design`'s gap gate) to confirm the seams.
Each folded test task SHALL name its seam in plain prose. A test-plan row reachable
through no listed seam SHALL be raised in that step as a missing seam or an
internal-coupled test. Without the section, planning proceeds as before.

#### Scenario: Seams confirmed before the fold
- **GIVEN** a `design.md` listing two seams under test
- **WHEN** `plan-proposal` reaches step 3
- **THEN** `plan-proposal`'s own `ask_user` step presents both seams for confirmation before any test task is folded

#### Scenario: Test outside the seams is surfaced
- **WHEN** a test-plan row's observable is reachable only through a module-internal function not listed as a seam
- **THEN** the seam-confirmation step asks whether to add a seam or retarget the scenario
- **AND** no test task is folded for that row until answered

#### Scenario: No seams section keeps current behaviour
- **GIVEN** a `design.md` without `## Seams under test`
- **WHEN** `plan-proposal` runs step 3
- **THEN** no seam confirmation is asked and the fold behaves as specified above
