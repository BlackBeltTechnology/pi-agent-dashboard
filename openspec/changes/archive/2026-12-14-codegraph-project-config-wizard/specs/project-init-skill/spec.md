# Spec Delta

## ADDED Requirements

### Requirement: Project-init provisions CodeGraph for coding profiles
When the selected profile is `coding`, the skill SHALL, after the scaffold, write `codegraph.json` from the preset the driver resolves (`PUT /api/codegraph/config?cwd=<encoded>` without `overwrite`) and then start the folder's existing `init` job through the dashboard's codegraph routes (`POST /api/codegraph/init?cwd=<encoded>`). The step SHALL be listed in the Step 3c preview and SHALL NOT add a separate question. It SHALL apply the same placement checks as the OpenSpec step: it runs when the target is a repository root or a directory outside any git repository, and is skipped in a subdirectory or a linked worktree. It SHALL NOT run in gap-fill (unattended) mode or for non-coding profiles, and SHALL NOT overwrite an existing `codegraph.json`.

#### Scenario: Coding project gets a configured graph
- **GIVEN** profile `coding` in a repository root
- **WHEN** the scaffold completes
- **THEN** `codegraph.json` holds the resolved preset and an index job has been started

#### Scenario: Listed in the preview
- **WHEN** the Step 3c preview is shown for profile `coding`
- **THEN** it includes the CodeGraph config and index step

#### Scenario: Docs profile
- **WHEN** the profile is not `coding`
- **THEN** no `codegraph.json` is written and no index job is started

#### Scenario: Gap-fill mode
- **WHEN** the scaffold runs in unattended gap-fill mode
- **THEN** the CodeGraph step is skipped

#### Scenario: Existing config kept
- **GIVEN** `codegraph.json` exists
- **THEN** the file is unchanged and the index job uses it

#### Scenario: Subdirectory or linked worktree
- **GIVEN** the directory is a repository subdirectory or a linked worktree
- **THEN** the step is skipped with a note

#### Scenario: Existing config still starts the index
- **GIVEN** `codegraph.json` exists so PUT answers 409
- **THEN** the file is kept and the `init` job is still started

### Requirement: The CodeGraph step never fails the scaffold
A missing `codegraph` binary, an unreachable dashboard (using the same port and unreachable-dashboard fallback as the OpenSpec step), a disabled codegraph plugin, a rejected folder admission or an index failure SHALL each be reported as a note and SHALL NOT fail the scaffold. When the binary is missing, the Code graph panel keeps its install blocker and the retry becomes available after installation.

#### Scenario: Binary missing
- **GIVEN** `codegraph` does not resolve
- **THEN** the scaffold succeeds with a note

#### Scenario: Dashboard unreachable
- **GIVEN** the dashboard server is not reachable
- **THEN** the step is skipped with a note that the Code graph panel can configure it later

#### Scenario: Folder not admitted
- **GIVEN** the codegraph routes answer 403 for the folder
- **THEN** the scaffold succeeds with a note
