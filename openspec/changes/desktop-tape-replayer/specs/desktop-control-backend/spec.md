# Spec Delta

## Purpose

A single backend protocol that lets the tape replayer drive a desktop through either `agent-desktop` or Cua Driver, so tapes do not depend on one tool.

## ADDED Requirements

### Requirement: Backend protocol
A backend SHALL provide window listing, window snapshot, element find, click, type, key press, scroll, app launch, app close, window focus and property read. The replayer SHALL use only this protocol and SHALL NOT call a tool directly.

#### Scenario: Same tape, two backends
- **WHEN** the same tape is replayed with the `agent-desktop` backend and then the Cua Driver backend on the same machine
- **THEN** both run the same step sequence through the same protocol calls

### Requirement: agent-desktop backend
The `agent-desktop` backend SHALL run the CLI, parse its single JSON envelope per call, and treat `ok: false` as a failed call carrying the reported error. It SHALL map protocol calls to the CLI commands for window listing, snapshot, find, click, type, press, scroll, launch, app close and focus.

#### Scenario: CLI reports failure
- **WHEN** a command returns an envelope with `ok: false`
- **THEN** the backend raises a failure containing the command name and the error from the envelope

#### Scenario: Reserved commands fail closed
- **WHEN** a tape needs a key-down, key-up, mouse-down or mouse-up
- **THEN** the backend reports the capability as unsupported rather than approximating it

### Requirement: Cua Driver backend
The Cua Driver backend SHALL start the driver over MCP on stdio and map protocol calls to its window, snapshot, click, type, key and scroll tools. Element tokens SHALL be treated as expiring after the next snapshot of the same window.

#### Scenario: Token expires after a new snapshot
- **WHEN** a snapshot of a window is taken after an element token was issued for it
- **THEN** the old token is not reused and the element is re-resolved from the new snapshot

### Requirement: Capability reporting
Each backend SHALL report which protocol capabilities it supports. A tape step that needs an unsupported capability SHALL fail before the run starts, naming the step and capability.

#### Scenario: Recording needs Cua
- **WHEN** a tape asks for screen recording and the active backend does not support it
- **THEN** replay refuses to start and names the missing capability

### Requirement: Permission preflight
Before the first action a backend SHALL check its OS permissions and, if a required permission is missing, SHALL stop with an error that says which permission and which process must hold it.

#### Scenario: Accessibility denied
- **WHEN** Accessibility permission is denied for the launching process
- **THEN** replay stops before any step and reports the missing permission instead of a step failure
