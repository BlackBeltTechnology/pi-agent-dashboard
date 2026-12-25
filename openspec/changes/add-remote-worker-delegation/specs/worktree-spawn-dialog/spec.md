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

### Requirement: Dialog modes map to a worker target
In the fork mode the base ref SHALL be the task's base and the new branch name SHALL become the default push branch. In the checkout mode the chosen branch SHALL be the base. Worker targets SHALL be unavailable in the pull-request mode.

#### Scenario: New branch name kept
- **WHEN** the user picks a worker in fork mode with new branch `feat/x`
- **THEN** the push action of the returned task SHALL default to `feat/x`

#### Scenario: Pull-request mode
- **WHEN** the user switches the dialog to the pull-request mode
- **THEN** worker targets SHALL be disabled with a reason and `Local` SHALL be selected

### Requirement: Host-only checks do not block a worker target
With a worker target selected the dialog SHALL ignore conflicts with host worktree folders and branches, and SHALL disable agents that cannot run on a worker.

#### Scenario: Orphan host folder
- **WHEN** a host worktree folder with the same name exists and a worker is selected
- **THEN** the create button SHALL be enabled

#### Scenario: ACP agent remembered
- **WHEN** the folder's remembered agent is an ACP agent and the user selects a worker
- **THEN** the dialog SHALL switch to pi and say why
