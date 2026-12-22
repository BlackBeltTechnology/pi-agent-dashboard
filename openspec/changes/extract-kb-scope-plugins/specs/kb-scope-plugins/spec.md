# Spec Delta

## Purpose

Package the built-in `docs` and `git` scopes as separate scope plugins that are present by default, while the kb tools keep working if one of them is missing.

## ADDED Requirements

### Requirement: Built-in scopes are present by default

Installing or updating the kb extension SHALL provide the `docs` and `git` scopes without any additional installation or configuration step. Tool definitions, results, index locations and configuration keys SHALL be the same as before the scopes were packaged separately.

#### Scenario: Update of an existing installation
- **WHEN** a user who has only the kb extension installed updates it
- **THEN** `kb_search` works for `docs` and for `scope: "git"` with the existing indexes, without a rebuild caused by the update

#### Scenario: Unchanged tool definitions
- **WHEN** a session starts with both plugins present and no contributed scope
- **THEN** the `kb_search`, `kb_get` and `kb_neighbors` definitions are identical to those before the change

### Requirement: A missing scope plugin degrades only its scope

When a built-in scope plugin cannot be loaded, or its version does not match the host, the kb extension SHALL still load, SHALL log one line naming the plugin and the reason, and SHALL return a line stating that the scope is unavailable for calls to that scope. Other scopes SHALL work normally.

#### Scenario: Git plugin missing
- **WHEN** the git plugin cannot be loaded and `kb_search` is called with `scope: "git"`
- **THEN** the result is one line stating that the git scope is unavailable, and a call without `scope` returns docs results

#### Scenario: Docs plugin missing
- **WHEN** the docs plugin cannot be loaded and `kb_search`, `kb_get` or `kb_neighbors` is called without `scope`
- **THEN** the result is one line stating that the docs scope is unavailable, and `scope: "git"` works

#### Scenario: Guard without the docs plugin
- **WHEN** the docs plugin cannot be loaded and the agent runs shell commands that read markdown files
- **THEN** no command is blocked or fails because the index is absent

#### Scenario: Version mismatch
- **WHEN** a plugin with an unsupported host interface version is installed
- **THEN** its scope is reported unavailable and the log names both versions

### Requirement: Scope plugins release their resources

When a session ends, every loaded scope plugin SHALL stop its background work and release its locks and database handles. A failure in one plugin's shutdown SHALL NOT prevent the shutdown of another.

#### Scenario: One shutdown fails
- **WHEN** the docs plugin's shutdown throws while the git plugin holds the sync lease
- **THEN** the git lease is still released
