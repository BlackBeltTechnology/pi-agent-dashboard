# Spec Delta

## Purpose

A replayable, model-free recording of desktop steps: a YAML tape is run step by step against a desktop app, each step is verified, and every action is guarded and logged.

## ADDED Requirements

### Requirement: Tape structure
A tape SHALL be a YAML document with a name, a target app, and an ordered list of steps. Supported step kinds SHALL be `launch`, `focus`, `click`, `type`, `press`, `scroll`, `wait`, `expect`, `caption` and `close_app`. A tape with an unknown step kind or a malformed step SHALL be rejected before any step runs.

#### Scenario: Malformed tape is rejected up front
- **WHEN** a tape contains a step with an unknown kind at position 5
- **THEN** replay refuses to start, names step 5 in the error, and performs no action on the desktop

### Requirement: Selectors resolve at replay time
A step that targets a UI element SHALL identify it by `label`, `role`, `id` or `field`, never by a stored element ref. The replayer SHALL resolve the selector against a fresh snapshot of the target window immediately before acting.

#### Scenario: Stale refs are not stored
- **WHEN** a tape is recorded in one session and replayed in another
- **THEN** each element is found by its selector in the new snapshot and no ref from the earlier session is used

#### Scenario: Ambiguous selector
- **WHEN** a selector matches more than one element and no `nth` is given
- **THEN** the step fails without acting and the error lists the matches

### Requirement: Step verification
A step MAY carry an `expect` outcome (element present, absent, value contains, enabled). The replayer SHALL check it after acting, polling up to a timeout, and SHALL stop the run on the first failed step. A successful action SHALL NOT be treated as proof that the UI changed.

#### Scenario: Expectation fails
- **WHEN** a `click` is followed by an `expect` that never becomes true within the timeout
- **THEN** replay stops at that step, marks the run failed, and does not run later steps

### Requirement: Zero model calls during replay
Replay SHALL make no model calls. A model MAY be used only to author or repair a tape.

#### Scenario: Replay is deterministic and offline
- **WHEN** a valid tape is replayed twice against the same app state
- **THEN** both runs issue the same backend commands in the same order without contacting any model

### Requirement: App allowlist
A replay SHALL only act on apps named in the tape's allowlist or the user's configured allowlist. An action against any other app SHALL be refused.

#### Scenario: Action outside the allowlist
- **WHEN** a step would focus or click an app that is not allowlisted
- **THEN** the step is refused, nothing is clicked, and the refusal is logged

### Requirement: Audit log and secret masking
Every backend call SHALL be appended to a JSONL audit log with a timestamp, step index, command and outcome. Values marked secret in the tape, and values supplied as secrets at run time, SHALL be masked in the log and in error output.

#### Scenario: Secret text is masked
- **WHEN** a `type` step uses a value marked secret
- **THEN** the audit log and any error message show a mask instead of the value
