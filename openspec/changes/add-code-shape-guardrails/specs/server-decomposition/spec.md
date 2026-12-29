# Spec Delta

## ADDED Requirements

### Requirement: Every declared bridge message type is accounted for

The server SHALL either handle each message type declared in the bridge-to-server protocol or list it explicitly as
ignored. A declared type that is neither SHALL fail type-checking.

#### Scenario: New message type without a handler

- **WHEN** a message type is added to the bridge-to-server protocol and neither handled nor listed as ignored
- **THEN** the repository type-check fails

#### Scenario: Types with no effect today

- **WHEN** a bridge sends `session_move_commit`, `extension_ui_request` or `extension_ui_dismiss` to event wiring
- **THEN** event wiring takes no type-specific action, as before

### Requirement: Unknown bridge message types are inert

A message whose type is not declared in the protocol, or is not a string, SHALL have no type-specific effect and SHALL
NOT raise an error. This includes names inherited by every object, such as `constructor`, and values that only convert to
a declared type.

#### Scenario: Newer bridge sends an unknown type

- **WHEN** a connected bridge sends a type the server does not know
- **THEN** no handler runs and later messages on that connection are processed normally

#### Scenario: Type names an inherited property

- **WHEN** a message has the type `constructor`, `toString` or `__proto__`
- **THEN** no handler runs and no error is raised

#### Scenario: Type is an array holding a declared type

- **WHEN** a message has the type `["session_register"]` or `["context_breakdown"]`
- **THEN** no handler runs and no error is raised

### Requirement: Handler extraction preserves message behaviour

Splitting the bridge message handler SHALL NOT change what any message causes: the session state, stored events,
outbound messages and their order SHALL stay the same.

#### Scenario: Work common to all messages runs first

- **WHEN** any bridge message is processed
- **THEN** the replay activity mark and the pending local attach flush happen before the type's own handling

#### Scenario: Grouped custom event

- **WHEN** a custom event needs its group resolved before it is stored
- **THEN** it is stored and broadcast exactly once, after resolution, also when resolution fails

#### Scenario: Source guards follow the code

- **WHEN** code that a source-text guard test checks moves to another module
- **THEN** the guard reads that module
- **AND** reintroducing the guarded mistake there makes the guard fail
