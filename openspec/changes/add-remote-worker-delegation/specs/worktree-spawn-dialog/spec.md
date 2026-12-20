# Spec Delta

## ADDED Requirements

### Requirement: Dialog offers a Run on target
The worktree spawn dialog SHALL show a "Run on" selector with `Local`, each online paired worker (`worker <id>` with free/total slots) and `Any worker`, defaulting to `Local`. The selector SHALL be hidden when no worker is paired. Choosing a worker SHALL delegate instead of creating a host worktree.

#### Scenario: No workers paired
- **WHEN** no worker device is paired
- **THEN** the dialog SHALL NOT show the "Run on" selector and SHALL behave as before

#### Scenario: Delegating from the dialog
- **WHEN** the user selects `Any worker`, base `main`, and confirms
- **THEN** the client SHALL send one spawn with `target:{kind:"any-worker"}` and the base ref, and SHALL NOT call `POST /api/git/worktree`

#### Scenario: Full worker disabled
- **WHEN** a paired worker is online with no free slot or is offline
- **THEN** its option SHALL be disabled with the reason shown
