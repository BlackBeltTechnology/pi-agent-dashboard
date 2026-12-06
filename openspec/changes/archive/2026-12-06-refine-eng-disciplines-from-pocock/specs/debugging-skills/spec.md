## ADDED Requirements

### Requirement: Root-cause work starts from a red-capable feedback loop

The `systematic-debugging` skill SHALL require, before any hypothesis is formed, one
command the agent has already run that drives the reported bug's code path, asserts
the user's exact symptom, and is cheap enough to rerun many times (fastest viable
rung first). For a deterministic bug the command SHALL give the same verdict on every
run. It SHALL list an ordered ladder of ways to build that command using this repo's
tools, each rung marked with when it applies; for a non-deterministic bug it SHALL
direct raising the reproduction rate (looping the trigger, narrowing timing or
inputs) until the failure appears often enough to compare before and after a change,
and SHALL state that rate as N failures in M runs. It SHALL require minimising the
reproduction until every remaining element is needed. When no red-capable command can
be built, it SHALL direct the agent to stop and ask the user for the missing
environment, artifact or permission rather than guess. It SHALL require 3–5 ranked,
falsifiable hypotheses before any is tested, shown to the user without blocking on a
reply, and SHALL flag untagged temporary debug logging as a red flag.

#### Scenario: Loop precedes theory

- **WHEN** the skill body is read
- **THEN** it states that no hypothesis is formed before a red-capable command exists and has been run once
- **AND** it lists the loop ladder in this order: failing vitest test, `curl` against `:8000`, Playwright, replay of a captured WS/HTTP payload, throwaway harness, `git bisect run`, old-versus-new diff
- **AND** each rung states when it applies (its line contains `Use when`), so a rung that does not fit the bug may be skipped

#### Scenario: Flaky bugs raise the rate

- **WHEN** the skill's guidance for non-deterministic failures is read
- **THEN** it directs looping the trigger to raise the reproduction rate rather than seeking a clean single reproduction
- **AND** it requires the rate to be stated as N failures in M runs before a fix is judged

#### Scenario: No loop can be built

- **WHEN** the skill's guidance for a bug with no buildable red-capable command is read
- **THEN** it directs stopping and asking the user for the environment, artifact or permission needed
- **AND** it forbids forming hypotheses without a loop

#### Scenario: Several hypotheses before testing

- **WHEN** the Phase 3 guidance is read
- **THEN** it requires 3–5 ranked falsifiable hypotheses before the first is tested
- **AND** it still requires changing one variable per attempt
