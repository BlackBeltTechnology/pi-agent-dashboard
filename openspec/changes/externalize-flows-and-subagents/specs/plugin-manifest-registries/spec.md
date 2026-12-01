# Spec Delta

## Purpose

Lets a plugin declare the custom event groups it needs in its manifest, so core's shipped defaults name no plugin event type and a runtime-delivered plugin gets the same grouping as a bundled one.

## ADDED Requirements

### Requirement: A manifest MAY declare custom event groups

A plugin manifest SHALL be able to declare custom event groups with the fields of a shipped group (`id`, `label`, `pattern`, `default`). The groups of every loaded plugin SHALL be offered as shipped groups under the existing merge rules: appended after user groups, recorded in `seenShippedIds`, never re-added after deletion.

#### Scenario: Plugin group is merged on first load
- **GIVEN** a stored file whose `seenShippedIds` does not contain `subagents`
- **WHEN** the subagents plugin, declaring group `subagents`, is loaded
- **THEN** the `subagents` group SHALL be appended to the user's groups and recorded in `seenShippedIds`

#### Scenario: Group id collision
- **WHEN** two loaded plugins declare the same group id
- **THEN** the group of the plugin first in load order (manifest `priority` ascending, then id ascending) SHALL be offered and the other ignored
- **AND** a warning naming both plugin ids SHALL be logged

### Requirement: Only loaded plugins contribute groups

A plugin SHALL contribute event groups only in a server process in which its server entry loaded. A disabled, refused or untrusted plugin SHALL contribute nothing, and nothing SHALL be written to `custom-event-groups.json` on its behalf. Groups of a plugin that becomes loadable mid-process apply from the next server start (restart-to-apply); events ingested before then keep their ingest-time group.

#### Scenario: Untrusted pi-package contributes nothing
- **GIVEN** the subagents producer package is installed but its server entry is not trusted
- **WHEN** the server starts
- **THEN** `custom-event-groups.json` SHALL NOT gain the `subagents` or `diagnostics` group
- **AND** `seenShippedIds` SHALL NOT record them

#### Scenario: Trust grant contributes from the next start
- **GIVEN** the operator granted server trust to the subagents plugin while the server was running
- **WHEN** the server next starts and the plugin loads
- **THEN** its groups SHALL be merged under the normal rules

### Requirement: Declared patterns SHALL be bounded

A declared group `pattern` SHALL be at most 256 characters and SHALL compile as a regular expression. A pattern that fails either check SHALL be skipped with a warning naming the plugin and group id, and the plugin SHALL still load.

#### Scenario: Invalid pattern fails open
- **WHEN** a plugin declares a group whose `pattern` does not compile
- **THEN** that group SHALL be skipped with a warning and the plugin SHALL still load

#### Scenario: Over-long pattern is skipped
- **WHEN** a plugin declares a group whose `pattern` is 300 characters long
- **THEN** that group SHALL be skipped with a warning
