# plugin-tool-presentation Specification

## Purpose
Lets a plugin, not core, describe how its tools look in collapsed tool rows and which display-preference category hides them, so core names no third-party tool.

## Requirements

### Requirement: A tool-renderer claim MAY supply a collapsed summary and icon

A `tool-renderer` claim SHALL be able to supply a collapsed-row summary function and an icon for the tool it claims. When the claim's plugin is enabled, the collapsed row and the collapsed tool-group line SHALL use the claim's summary and icon. A summary function that throws SHALL be treated as absent, and the failure SHALL be logged with the plugin id and tool name.

#### Scenario: Enabled plugin supplies the summary
- **GIVEN** the subagents plugin is enabled and its `Agent` claim supplies a summary
- **WHEN** an `Agent` tool call with `subagent_type: "Explore"` and `description: "Fix auth bug"` is shown collapsed
- **THEN** the row SHALL show the claim's summary, e.g. "Explore: Fix auth bug", with the claim's icon

#### Scenario: Throwing summary falls back
- **WHEN** a claim's summary function throws for a tool call
- **THEN** the row SHALL show the generic summary
- **AND** a warning naming the plugin id and the tool name SHALL be logged

### Requirement: Core SHALL hold no presentation for a plugin's tools

Core SHALL NOT ship a collapsed summary, icon or display-preference category for a tool that a plugin's `tool-renderer` claim covers. A tool without an enabled claim summary and without a core entry SHALL use the generic summary, which is the bare tool name, and the generic wrench icon.

#### Scenario: Plugin absent gives the generic summary
- **GIVEN** no plugin claims `Agent`
- **WHEN** an `Agent` tool call is shown collapsed
- **THEN** the row SHALL show the summary `Agent` with the generic wrench icon
- **AND** the chat view SHALL NOT throw or show an error card

#### Scenario: pi-core tool keeps the core summary
- **WHEN** a `read` tool call is shown collapsed with or without any plugin enabled
- **THEN** the row SHALL show the core summary for `read`

### Requirement: A tool-renderer claim MAY assign a display-preference category

A `tool-renderer` claim SHALL be able to name the `toolCalls` display-preference category that hides or shows its tool: a core category (`read`, `bash`, `edit`, `generic`) or a category its own plugin declares (`plugin-manifest-registries`). Without an enabled claim category, a non-pi-core tool SHALL fall in `generic`. `ask_user` SHALL stay non-hidable regardless of any claim.

#### Scenario: Claim puts Agent in the agent category
- **GIVEN** the subagents plugin declares category `agent`, claims `Agent` with it, and `displayPrefs.toolCalls.agent = false`
- **WHEN** an `Agent` tool call renders
- **THEN** the row SHALL be hidden

#### Scenario: Without the plugin Agent is generic
- **GIVEN** no plugin claims `Agent` and `displayPrefs.toolCalls.generic = false`
- **WHEN** an `Agent` tool call renders
- **THEN** the row SHALL be hidden as a generic tool

#### Scenario: A claim cannot hide ask_user
- **WHEN** a plugin claim names category `generic` for `ask_user`
- **THEN** `ask_user` rows SHALL stay visible
