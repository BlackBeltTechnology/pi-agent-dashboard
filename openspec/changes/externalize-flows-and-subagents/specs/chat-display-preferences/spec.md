# Spec Delta

## ADDED Requirements

### Requirement: Tool-call category for non-core tools SHALL come from the claim

The `toolCalls` display-preference category of a tool SHALL be resolved as follows: `ask_user` is never hidable; pi-core tools use their core category (`read` → `read`, `bash` → `bash`, `edit` and `write` → `edit`); any other tool uses the category its enabled `tool-renderer` claim names, else `generic`. Core SHALL NOT map a plugin's tool name to a category.

#### Scenario: Agent follows the subagents claim
- **GIVEN** the subagents plugin is enabled and its `Agent` claim names category `agent`
- **WHEN** `displayPrefs.toolCalls.agent` is `false`
- **THEN** `Agent` rows SHALL be hidden

#### Scenario: Agent without the plugin is generic
- **GIVEN** the subagents plugin is not installed
- **WHEN** `displayPrefs.toolCalls.agent` is `false` and `displayPrefs.toolCalls.generic` is `true`
- **THEN** `Agent` rows SHALL be visible
