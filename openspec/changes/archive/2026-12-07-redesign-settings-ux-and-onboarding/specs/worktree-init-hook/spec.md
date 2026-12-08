## ADDED Requirements

### Requirement: The setup-script prompt appears only when a hook is declared

The client SHALL raise the setup-script prompt only for a folder whose config root declares a `worktreeInit` hook that is not trusted for its current hash; a folder without one (such as `/tmp`) SHALL raise none, and adding, opening or pinning a folder SHALL NOT by itself raise it.

#### Scenario: Folder without a script

- **WHEN** the operator adds `/tmp`, which declares no `worktreeInit` hook
- **THEN** no setup-script prompt SHALL be raised

#### Scenario: Trusted hook raises no prompt

- **GIVEN** the hook of `pi-agent-dashboard` is trusted for its current hash
- **WHEN** a worktree is created there
- **THEN** no setup-script prompt SHALL be raised

### Requirement: The setup-script prompt says what runs, where from and when

Titled "Run this folder's setup script?", the prompt SHALL say "<project> has a script that sets up each new worktree, a separate working copy of the project." and list "What runs" (the hook's command, or for an agent hook its prompt and model), "Where it comes from" ("This project's own files, not pi." and the declaring file's full path) and "When" ("Each time you create a worktree."). It SHALL offer a collapsed "Show script" and a one-line risk warning

#### Scenario: Script found

- **GIVEN** `~/Projects/Pi-Packages/pi-agent-dashboard` declares a hook whose command is `bash .pi/worktree-init.sh`
- **WHEN** the prompt opens
- **THEN** "What runs" SHALL show `bash .pi/worktree-init.sh` and "Where it comes from" SHALL show "This project's own files, not pi." with the full path

#### Scenario: No mechanism words

- **WHEN** the prompt is shown
- **THEN** it SHALL NOT contain "gate: false", "command: true" or a raw config key

#### Scenario: Show script

- **WHEN** the operator opens "Show script"
- **THEN** the warning "It runs as you and can change anything you can. Run it only if you trust this project." SHALL be visible
- **AND** the full hook definition, and the text of the script file it runs when that file lies inside the project, SHALL be shown before any choice is made

### Requirement: The setup-script prompt states how long each choice lasts

The prompt SHALL offer "This session", "Always for this folder" and "Don't run", each saying in words how long it lasts: "This session" runs it until the dashboard restarts (scope `session`); "Always for this folder" runs it every time until the operator changes it in Folder settings (scope `project`; a changed definition asks again); "Don't run" runs nothing and stores nothing. It SHALL also show the "Trust this folder" switch, off each time it opens (see `pi-trust-mirror`).

#### Scenario: After Always

- **WHEN** the operator chooses "Always for this folder"
- **THEN** trust SHALL be recorded with scope `project` and the notice "The setup script runs for new worktrees here. Change this in Folder settings." SHALL show
- **AND** the prompt SHALL have said "runs it every time, until you change it in Folder settings."

#### Scenario: This session

- **WHEN** the operator chooses "This session"
- **THEN** trust SHALL be recorded with scope `session` and SHALL NOT be written to disk

#### Scenario: Don't run

- **WHEN** the operator chooses "Don't run"
- **THEN** the hook SHALL NOT run, no trust SHALL be recorded and the notice "Not run. Review it again any time." SHALL show

#### Scenario: Trust is still required after a change

- **GIVEN** the operator chose "Always for this folder" and the `worktreeInit` definition later changed
- **WHEN** a worktree is created
- **THEN** the hook SHALL NOT run until the operator approves it again
