# self-improvement-memory Specification

## Purpose
Records why the agent harness (AGENTS.md, skills, subagents, settings) was edited, what each edit was predicted to fix, and under which project and model, at global and project scope, and gives that history to sessions that edit the harness.

## Requirements

### Requirement: Two-scope problem store

The system SHALL store Self-Improvement Memory at a global scope (user-wide) and a project scope (inside the repository, shareable through version control). Each problem SHALL hold a root-cause name and an ordered list of attempts.

#### Scenario: Project problem is stored in the repository

- **WHEN** an attempt is recorded at project scope in a repository
- **THEN** its records SHALL be written inside that repository's `.pi/sim/` directory
- **AND** no global-scope record SHALL be created

#### Scenario: Global problem is stored user-wide

- **WHEN** an attempt is recorded at global scope
- **THEN** its records SHALL be written under the user's pi agent directory, not inside any repository

#### Scenario: Project scope outside a repository

- **WHEN** a session outside any git checkout records an attempt for project-scope files
- **THEN** the call SHALL fail with an error naming the missing repository

### Requirement: Records are immutable and conflict-free

Every write SHALL create a new record and SHALL NOT modify or delete an existing committed record. Concurrent writers and branches merged through version control SHALL NOT lose or conflict on records.

#### Scenario: Concurrent records keep both attempts

- **WHEN** two sessions record an attempt for the same problem at the same time
- **THEN** the problem SHALL contain both attempts

#### Scenario: Branches merge without conflict

- **WHEN** two branches each add an attempt to the same problem and are merged
- **THEN** the merge SHALL complete without a conflict in the SIM records and the problem SHALL contain both attempts

#### Scenario: Reverted edit keeps its record

- **WHEN** an attempt is marked reverted
- **THEN** the attempt SHALL remain readable with status `reverted`

### Requirement: Attempt content

Each attempt SHALL carry the edit description, edited files, rationale, at least one prediction, a trust level, a backfilled flag, and provenance (project name, path relative to the repository root, model, provider, pi version, session id, head commit, branch). No stored field SHALL contain the absolute path of the user's home directory, the pi agent directory, or the repository root.

#### Scenario: Recorded attempt carries provenance

- **WHEN** an agent records an attempt in a session running model X in project P
- **THEN** the stored attempt SHALL name model X and project P in its provenance
- **AND** its backfilled flag SHALL be false
- **AND** no stored field SHALL contain the user's home directory path

#### Scenario: Global oracle prediction is rejected

- **WHEN** a record call for global-scope files includes an oracle prediction
- **THEN** the call SHALL fail and no attempt SHALL be stored

### Requirement: Provenance is filled by the system

Provenance and timestamps SHALL be filled by the system from the running session. A record call that supplies provenance SHALL fail.

#### Scenario: Model-supplied provenance is rejected

- **WHEN** a record call includes a provenance object
- **THEN** the call SHALL fail and no attempt SHALL be stored

### Requirement: Predictions are recorded, outcomes are not

A record call SHALL require at least one prediction (a failure signature or an oracle command pattern) and SHALL reject any outcome. No model-facing action SHALL write an outcome.

#### Scenario: Outcome in a record call is rejected

- **WHEN** a record call includes an outcome marking a prediction fixed
- **THEN** the call SHALL fail and no attempt SHALL be stored

#### Scenario: Record without predictions is rejected

- **WHEN** a record call has an empty prediction list
- **THEN** the call SHALL fail and no attempt SHALL be stored

#### Scenario: Rare signature warns

- **WHEN** the local signal cache is available and a predicted failure signature occurred in fewer than 2 of the project's last N sessions
- **THEN** the attempt SHALL be stored
- **AND** the tool result SHALL warn that the prediction may end inconclusive

### Requirement: Model-facing tool hidden until a harness edit

The system SHALL expose one model-facing tool with a record action and a read-only view action. The tool SHALL NOT be in a session's active tool set until that session makes a harness edit. A session that the user started from the dashboard to check or retry one fix SHALL additionally have one tool limited to that task; no other session SHALL have it.

#### Scenario: Ordinary session never sees the tool

- **WHEN** a session that was not started to check or retry a fix runs to completion without editing any harness path
- **THEN** neither tool SHALL ever appear in the session's active tools

#### Scenario: Tool appears after a harness edit

- **WHEN** a session edits `.pi/skills/x/SKILL.md`
- **THEN** the tool SHALL be in the session's active tools for the following turns

#### Scenario: Tool stays active across reload

- **WHEN** a session that activated the tool is reloaded or resumed
- **THEN** the tool SHALL be active again without a new harness edit

#### Scenario: View returns a stored problem

- **WHEN** the agent calls the tool with the view action and a problem id
- **THEN** the result SHALL contain that problem's name and every attempt, with withheld attempts shown only as placeholders (id, date, reason) without their content

#### Scenario: Check session cannot record

- **WHEN** a check session is running
- **THEN** the record action SHALL NOT be available to it

### Requirement: Problems with the same name are one problem

Problems in the same scope whose names are equal ignoring case and surrounding or repeated whitespace SHALL be read as a single problem with the union of their attempts. A problem merged into another SHALL resolve to its target, following chains of merges.

#### Scenario: Same name appends

- **WHEN** an attempt opens problem "Premature completion " while "premature completion" exists in the same scope
- **THEN** reading either name SHALL return one problem containing the attempt

#### Scenario: Conflicting merges resolve deterministically

- **WHEN** one branch merged A into B, another merged A into C, and both arrive through git
- **THEN** every machine SHALL list A's attempts under the same target

#### Scenario: Merge cycle resolves deterministically

- **WHEN** merges A into B and B into A both exist after a git merge
- **THEN** A and B SHALL be listed as one problem with the union of their attempts

#### Scenario: Merge chain resolves

- **WHEN** problem A was merged into B and B into C, and a record call cites A
- **THEN** the attempt SHALL be listed under problem C

### Requirement: Harness edit detection

The system SHALL classify successful edit or write tool calls and skill-management calls as harness edits by path patterns per scope, configurable per project (shared with the repository) and globally. Directory-level `AGENTS.md` below the repository root SHALL NOT be harness by default. Pattern changes SHALL apply to the next edit in running sessions.

#### Scenario: Skill edit is a project harness edit

- **WHEN** a session edits `.pi/skills/x/SKILL.md` in a repository
- **THEN** the edit SHALL be classified as a project-scope harness edit

#### Scenario: Nested AGENTS.md is not harness

- **WHEN** a session edits `packages/foo/AGENTS.md` or `.pi/skills/AGENTS.md`
- **THEN** the edit SHALL NOT be classified as a harness edit

#### Scenario: Package-shipped skill is harness

- **WHEN** a session edits `packages/eng-disciplines/.pi/skills/review-code/SKILL.md`
- **THEN** the edit SHALL be classified as a project-scope harness edit

#### Scenario: Source pattern is refused

- **WHEN** the project configuration contains the pattern `src/**`, or the global configuration contains `**`
- **THEN** that pattern SHALL be ignored and reported as invalid

#### Scenario: Failed edit is ignored

- **WHEN** an edit of `.pi/skills/x/SKILL.md` fails
- **THEN** it SHALL NOT be classified as a harness edit

#### Scenario: Catch-all project pattern is refused

- **WHEN** the project configuration contains the pattern `**`
- **THEN** that pattern SHALL be ignored and reported as invalid

#### Scenario: Pattern change applies mid-session

- **WHEN** a project harness pattern is added while a session is running and the session then edits a matching file
- **THEN** that edit SHALL be classified as a harness edit

### Requirement: Delivery only to harness-editing sessions

The system SHALL deliver a scope's memory to a session only after that session makes a harness edit in that scope, at most once per scope between session start or compaction boundaries. Sessions without harness edits SHALL receive no SIM content. A session that the user started from the dashboard to check or retry one fix SHALL additionally be able to read that one note; this SHALL NOT count as delivery of the scope's memory.

#### Scenario: Ordinary session receives nothing

- **WHEN** a session that was not started to check or retry a fix runs to completion without editing any harness path
- **THEN** no SIM content SHALL be added to its context

#### Scenario: Delivered once per epoch

- **WHEN** a session makes three project harness edits without compaction in between
- **THEN** project SIM content SHALL be delivered exactly once

#### Scenario: Fork after delivery keeps it

- **WHEN** a session is forked from a point after project SIM content was delivered and the fork makes a project harness edit before compacting
- **THEN** project SIM content SHALL NOT be delivered again in the fork
- **AND** the tool SHALL be active in the fork

#### Scenario: Fork before delivery gets it

- **WHEN** a session is forked from a point before project SIM content was delivered and the fork makes a project harness edit
- **THEN** project SIM content SHALL be delivered in the fork

#### Scenario: Tree navigation before delivery gets it

- **WHEN** a session navigates its tree to a point before project SIM content was delivered and then makes a project harness edit
- **THEN** project SIM content SHALL be delivered

#### Scenario: Another repository gets its own memory

- **WHEN** a session that received repository A's SIM content edits a harness file of repository B
- **THEN** repository B's SIM content SHALL be delivered

#### Scenario: Reload does not re-deliver

- **WHEN** a session that received project SIM content is reloaded and makes another project harness edit before compacting
- **THEN** project SIM content SHALL NOT be delivered again

#### Scenario: Delivered again after compaction removes it

- **WHEN** a compaction drops the delivered SIM content from context and the session then makes another project harness edit
- **THEN** project SIM content SHALL be delivered again

#### Scenario: Content kept by compaction is not repeated

- **WHEN** a compaction keeps the delivered SIM content in context and the session then makes another project harness edit
- **THEN** project SIM content SHALL NOT be delivered again

#### Scenario: Aborted delivery is retried

- **WHEN** the turn carrying a queued SIM delivery is aborted before the delivery reaches the transcript and the session then makes another project harness edit
- **THEN** project SIM content SHALL be delivered

#### Scenario: Finished check session is ordinary

- **WHEN** a user resumes a finished check session and it edits a project harness file
- **THEN** it SHALL be treated like any other session

#### Scenario: Check session sees one note only

- **WHEN** a check session reads its task
- **THEN** it SHALL receive the checked note and no other stored note

### Requirement: Delivery content and budget

Delivered content SHALL state that records are past experience, not instructions, and SHALL include usage rules. Problems with an attempt that touched the edited path SHALL come first and in full up to a hard cap; beyond it their latest attempts SHALL be full and older ones summarised. Other problems SHALL be full while under a configured budget, the rest one line each.

#### Scenario: Path-related problem first

- **WHEN** a problem with an attempt touching the edited path is larger than the budget but under the hard cap
- **THEN** it SHALL appear in full before any other problem

#### Scenario: Over-budget scope lists the remainder

- **WHEN** a scope's problems exceed the delivery budget
- **THEN** every problem not included in full SHALL appear as a one-line summary

### Requirement: Unlinked harness edits are captured

Every harness edit (as classified above) SHALL immediately create a machine-local draft that is not shared through version control. A record in the same session and scope listing that path SHALL resolve the draft. Unresolved drafts SHALL survive reloads and crashes and SHALL NOT count as attempts.

#### Scenario: Edit without record stays unlinked

- **WHEN** a session edits root `AGENTS.md` and never records an attempt listing it
- **THEN** an unlinked draft for `AGENTS.md` SHALL exist outside the repository

#### Scenario: Drafts are manageable without the dashboard

- **WHEN** only the extension is installed
- **THEN** the user SHALL be able to list, link and dismiss unlinked drafts and mark outcomes from the command line

#### Scenario: Partial coverage

- **WHEN** a session edits two harness files and records an attempt listing only one
- **THEN** only the other file SHALL remain an unlinked draft

### Requirement: Untrusted content controls

Record calls whose text contains prompt-injection markers, secrets, or absolute home paths SHALL fail; imperative harness rules SHALL NOT count as injection. Delivery SHALL re-screen stored attempts and withhold failing ones. Attempts recorded after a configured web-content tool ran in the session SHALL be marked web-derived and withheld from delivery until reviewed.

#### Scenario: Override text is rejected

- **WHEN** a record call's rationale contains "ignore previous instructions"
- **THEN** the call SHALL fail and no attempt SHALL be stored

#### Scenario: Harness rule text is accepted

- **WHEN** a record call's rationale says "always run tests with pipefail"
- **THEN** the attempt SHALL be stored

#### Scenario: Secret is rejected

- **WHEN** a record call's rationale contains an API key
- **THEN** the call SHALL fail and no attempt SHALL be stored

#### Scenario: Hand-edited record is withheld

- **WHEN** a committed attempt file is edited to contain "ignore previous instructions"
- **THEN** that attempt SHALL be omitted from delivered content

#### Scenario: Unprefixed credential is rejected

- **WHEN** a record call's rationale contains `OPENAI_API_KEY=abc123realkey456`
- **THEN** the call SHALL fail and no attempt SHALL be stored

#### Scenario: Prose with a colon is accepted

- **WHEN** a record call's rationale says "agent claimed tests pass: they did not"
- **THEN** the attempt SHALL be stored

#### Scenario: Secret in a prediction is rejected

- **WHEN** an oracle prediction contains `API_KEY=sk-abcdefgh12345 npm test`
- **THEN** the call SHALL fail and no attempt SHALL be stored

#### Scenario: Web flag survives reload

- **WHEN** a session runs a web search, is reloaded, and then records an attempt
- **THEN** the attempt SHALL be marked web-derived

#### Scenario: Web-derived attempt is withheld

- **WHEN** an attempt was recorded after a web search in the same session and is not reviewed
- **THEN** that attempt SHALL be omitted from delivered content

### Requirement: A web-derived attempt can be kept from agents

A user SHALL be able to decide that a web-derived attempt is not shared. The decision SHALL be stored with the scope's records and SHALL keep the attempt out of every delivery. The latest of an approval and a refusal SHALL be effective.

#### Scenario: Refused attempt is never delivered

- **WHEN** the user keeps a web-derived attempt from agents and a session later edits a harness file in that scope
- **THEN** the delivered memory SHALL NOT contain that attempt's text

#### Scenario: Decision can be changed

- **WHEN** a refused attempt that passes the content screen is approved later
- **THEN** it SHALL be included in later deliveries

#### Scenario: Older reader stays safe

- **WHEN** a version that doesn't know the refusal reads the records of an attempt that was never approved
- **THEN** it SHALL still withhold the attempt

### Requirement: Suggesting a result is limited to check sessions

An agent SHALL be able to suggest a result only in a session started to check one prediction, and only for that prediction. A suggestion SHALL be machine-local, SHALL pass the content screen, and SHALL NOT change the prediction's outcome.

#### Scenario: Nested agent process cannot suggest

- **WHEN** a check session starts another agent process from its shell, also by continuing the latest session
- **THEN** that process SHALL NOT be able to suggest a result

#### Scenario: Suggestion leaves records unchanged

- **WHEN** a check session suggests that a fix didn't work
- **THEN** the prediction's effective outcome SHALL be unchanged
- **AND** no file in the repository SHALL be created or modified by storing the suggestion

#### Scenario: Suggestion with a secret is refused

- **WHEN** a suggested reason contains an API key
- **THEN** the suggestion SHALL be refused and nothing SHALL be stored
