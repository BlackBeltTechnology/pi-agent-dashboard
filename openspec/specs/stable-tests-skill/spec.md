# stable-tests-skill Specification

## Purpose
Guides agents to write tests whose result does not depend on machine speed or on other tests.

## Requirements

### Requirement: eng-disciplines ships a stable-tests skill
The `eng-disciplines` package SHALL ship and register a `stable-tests` skill. Its description SHALL trigger on writing or changing tests that wait, use timers, start processes, touch real files or ports, or run in parallel. The skill SHALL be generic: it SHALL NOT require paths or commands of this repository.

#### Scenario: Skill is available after install
- **WHEN** the package is installed
- **THEN** `stable-tests` SHALL be among its registered skills and its files SHALL be in the published package

#### Scenario: Existing failure goes elsewhere
- **WHEN** a user asks why an existing test is flaky
- **THEN** the skill text SHALL point to `systematic-debugging` for the root cause

### Requirement: The skill gives a rule for each known cause of flaky tests
The skill SHALL cover fixed waits, proving an absence, fake clocks with real I/O, process exit and output, early "ready" signals, cleanup during pending writes, shared files and ports, and speed or memory limits. Each SHALL have a wrong and a right example. It SHALL state that a longer timeout, a retry or a skip is not a fix, and SHALL end with a checklist that includes running the test repeatedly under load.

#### Scenario: Agent writes a test for background work
- **WHEN** an agent that loaded the skill writes a test for work that finishes in the background
- **THEN** the test SHALL wait for the outcome with an explicit limit and SHALL NOT use a fixed sleep before its check

### Requirement: Repository instructions lead to the skill
The discipline checkpoints in the root `AGENTS.md` and the `implement` skill SHALL name `stable-tests` for new or changed tests with these signals. The `implement` skill SHALL give the local stress command.

#### Scenario: Implementing a change with an asynchronous test
- **WHEN** an agent follows the checkpoint table while adding a test that starts a process
- **THEN** the table SHALL direct it to `stable-tests`
