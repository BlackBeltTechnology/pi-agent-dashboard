## MODIFIED Requirements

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

## ADDED Requirements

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
