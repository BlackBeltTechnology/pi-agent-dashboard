# openspec-pipeline-setup Specification

## Purpose
TBD - created by archiving change add-portable-openspec-pipeline. Update Purpose after archive.

## Requirements

### Requirement: Setup detects facts read-only

The `setup-openspec-pipeline` skill SHALL detect, without running project
commands: git remote and default branch, package manager and `package.json` test
scripts, availability of `gh`, `glab`, `docker` and the OpenSpec CLI, a
`worktreeInit` hook in `.pi/settings.json` and whether it is trusted (read from the
dashboard trust store keyed by repository root and hook hash; with no dashboard it
SHALL count as untrusted), and dashboard reachability. When `GET /api/health`
answers, trust SHALL be read directly from `~/.pi/dashboard/worktree-init-trust.json`
(keyed `repoRoot` + NUL + `hookDefHash`, the hash computed by a vendored copy of
`hookDefHash`); when the dashboard does not answer the hook is untrusted whatever
the file says. A remote host containing `github.com` is classified `github`, one
containing `gitlab.` is `gitlab`, a local path or `file://` is `none`, any other
host is `other` (no network probing).

#### Scenario: Detection runs no project script
- **WHEN** detection runs in a repository whose `package.json` `test` script writes a marker file
- **THEN** the marker file does not exist afterwards

### Requirement: Setup recommends a mode and asks once

The skill SHALL recommend `worktree` when a valid trusted `worktreeInit` hook
exists, else `branch` when a GitHub or GitLab remote exists, else `in-place`, and
SHALL ask all decisions in one `ask_user` batch (chat fallback when unavailable).
For a remote classified `other`, `forge.kind` is not guessed: the batch asks it
explicitly and `branch` is recommended only when the matching forge CLI is
configured, else `in-place`.

#### Scenario: No remote
- **GIVEN** a repository with no git remote and no `worktreeInit` hook
- **WHEN** setup runs
- **THEN** the recommended mode is `in-place` and `forge.kind` defaults to `none`

#### Scenario: Frontend and documentation are asked in the same batch
- **WHEN** setup runs
- **THEN** the single `ask_user` batch also asks whether the project has a UI (yes enables `mockups.*` and asks the index file and mockup command) and whether it has optional user-facing documentation (yes sets `docs.enabled` and asks `docs.path`; no sets `docs.enabled` false and seeds nothing)
- **AND** seeding the matching `rules` into `openspec/config.yaml` is offered as a diff and written only on confirmation

### Requirement: Setup writes the config and optional companions

The skill SHALL write `.pi/openspec-pipeline.json` that the resolver accepts,
SHALL show a diff and ask before replacing an existing file, SHALL offer the
`pi-spec-driven` Enable, SHALL write `.pi/workflows/openspec.yaml` only when the
dashboard reports workflow support and only in a form that passes the
`project-workflows` schema validation, and SHALL report missing dependencies
(`eng-disciplines` package, OpenSpec CLI, forge CLI).

#### Scenario: Trust read directly from the dashboard store
- **GIVEN** a `worktreeInit` hook whose hash has an entry in a temp-HOME `~/.pi/dashboard/worktree-init-trust.json` and a dashboard answering `/api/health`
- **WHEN** detection runs
- **THEN** the hook is reported trusted; with a different hook hash, or with the dashboard not answering, it is reported untrusted

#### Scenario: Re-run shows a diff
- **GIVEN** an existing config
- **WHEN** setup runs again with a different mode chosen
- **THEN** it shows the diff and leaves the file unchanged unless the user confirms

#### Scenario: No dashboard means no trusted hook
- **GIVEN** a `worktreeInit` hook in `.pi/settings.json`, a GitHub remote and no reachable dashboard
- **WHEN** setup runs
- **THEN** the recommended mode is `branch`

#### Scenario: Workflow file validates
- **GIVEN** the dashboard reports workflow support
- **WHEN** setup writes `.pi/workflows/openspec.yaml`
- **THEN** the file passes the `project-workflows` schema validation, and setup does not touch the `pi-spec-driven` OpenSpec schema except through its Enable offer

#### Scenario: Output validates
- **WHEN** setup writes a config
- **THEN** `openspec-pipeline config --json` exits 0 on it
