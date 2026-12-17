# Spec Delta

## Purpose

A single headless backend protocol that lets the guarded executor drive a desktop through a pluggable tool, with `agent-desktop` as the first implementation.

## ADDED Requirements

### Requirement: Backend protocol
The protocol SHALL define: window listing with titles and the app's focused window, app listing with instance counts, window snapshot (reporting whether it is complete), click, type into an element, key press scoped to an app, scroll an element, launch of a fresh app instance (failing when the app is already running), app close, wait for a condition, and window screenshot returned as image data. The executor SHALL use only this protocol.

#### Scenario: Protocol only
- **WHEN** the executor runs a tape
- **THEN** every desktop effect goes through a protocol operation of the active backend

### Requirement: Executor-only access
The package SHALL expose backends only through the executor.

#### Scenario: No direct backend access
- **WHEN** a consumer imports the package
- **THEN** it can run tapes through the executor and cannot obtain a backend instance to call directly

### Requirement: Required and optional operations
Window listing, app listing, snapshot, click, type, key press and scroll SHALL be required of every backend. Launch, close, wait and screenshot SHALL be optional capabilities that the backend reports, together with its input limits per operation.

#### Scenario: Backend without screenshot
- **WHEN** a backend does not report screenshot capability and a tape has a `screenshot` step
- **THEN** replay refuses to start and names the step and the capability

### Requirement: Implicit element targets
Type and scroll SHALL accept an implicit target: for type, the focused text element of the target window; for scroll, the target window's only scroll area. The executor SHALL resolve it from a fresh snapshot and SHALL fail without acting unless exactly one candidate exists.

#### Scenario: Type with no explicit element
- **WHEN** a type step carries text and no element, and exactly one focused text element exists
- **THEN** the executor resolves that element from a snapshot and types into it

#### Scenario: Two scroll areas
- **WHEN** a scroll step has no element and the window has a sidebar and a content scroll area
- **THEN** the step fails without scrolling and asks for a selector

### Requirement: Backend call timeout
Every backend call SHALL have a timeout. For calls whose tool accepts a deadline, the backend SHALL pass it explicitly (for typing, scaled by text length) and set its own timeout above it; a fixed-duration wait SHALL get a timeout above its duration; other calls SHALL get a configured default. A timed-out call SHALL terminate the backend process group, fail the step and stop the run.

#### Scenario: Hung backend call
- **WHEN** a backend call does not return within its timeout
- **THEN** the backend process group is terminated, the step fails, the outcome is logged, and the run stops

#### Scenario: Long launch
- **WHEN** an app takes 20 s to show a window
- **THEN** the launch call is not cut off before the tool's own launch deadline

### Requirement: agent-desktop backend
The `agent-desktop` backend SHALL run the CLI headless with its state in the run's private location, pass the run's session on every call after the session starts (preflight's read-only calls run before it), never pass flags that bypass the tool's own safety checks, parse its single JSON envelope per call, and treat `ok: false` as a failed call carrying the reported error with secrets masked.

#### Scenario: CLI reports failure
- **WHEN** a command returns an envelope with `ok: false`
- **THEN** the backend raises a failure containing the command name and the masked error

### Requirement: Normalised snapshots
A backend SHALL return snapshots as a tree of nodes with `role`, `label` (accessible name), `id` (native identifier), `text` (value), `focused`, `enabled` and a completeness flag for the whole snapshot, so selectors behave the same on every backend.

#### Scenario: Same selector, two backends
- **WHEN** two backends snapshot the same window
- **THEN** a selector on `label` and `role` matches the same element in both

### Requirement: Explicit delivery report
A mutating call (click, type, press, scroll, launch, close) SHALL count as delivered only when its result explicitly reports delivery; a missing, unrecognised or not-delivered report SHALL fail the step. Read calls, including screenshot, are not subject to this rule.

#### Scenario: Not delivered despite success
- **WHEN** a `type` call returns `ok: true` with a delivery report of not delivered
- **THEN** the step fails

### Requirement: agent-desktop background key presses
A key press that the `agent-desktop` CLI refuses for a background app SHALL fail the step with the CLI's error, without retrying with focus or headed mode.

#### Scenario: Key refused for a background app
- **WHEN** a `press` targets an app that is not frontmost and the CLI refuses it
- **THEN** the step fails with the CLI's error and no headed retry happens

### Requirement: Permission preflight
Before any call that changes tool state, the backend SHALL check OS permissions: Accessibility, plus Screen Recording when a screenshot is needed. A permission reported denied, or a desktop session reported locked or without a console, SHALL stop the run naming the cause and pointing to setup guidance. A permission reported as unknown SHALL NOT stop the run.

#### Scenario: Accessibility denied
- **WHEN** Accessibility permission is denied for the launching process
- **THEN** replay stops before any step and reports the missing permission

### Requirement: Private state location check
Before any call that changes tool state, the backend SHALL confirm the tool's state location is the run's private location, compared after resolving symlinks, and that the tool reports it as private, and SHALL stop the run otherwise.

#### Scenario: State not relocated
- **WHEN** the tool reports its state location as the user's default instead of the run's private location
- **THEN** replay stops before any call that changes tool state
