# Spec Delta

## MODIFIED Requirements

### Requirement: Global display preferences SHALL gate chat-view elements
The dashboard MUST persist a `DisplayPrefs` object in `preferences.json` controlling which chat-view elements render. The schema SHALL include boolean flags for `tokenStatsBar`, `contextUsageBar`, `reasoning`, `toolResults`, `turnMetadata`, `debugTools`, plus a `toolCalls` sub-object with core booleans `read`, `bash`, `edit`, `generic` and an open keyspace for the tool-call categories that plugins declare (`plugin-manifest-registries`), plus a `customEventGroups` sub-object mapping custom event group ids to booleans. The schema SHALL also include a numeric `reasoningAutoCollapseMs` controlling how long a live-streamed reasoning block stays expanded after it completes before auto-collapsing.

`reasoningAutoCollapseMs` SHALL default to `30000` (30 seconds). A value of `0` SHALL mean "never auto-collapse" — a live-streamed reasoning block stays expanded until the user collapses it. The value SHALL only affect live-streamed reasoning blocks; replayed blocks are unaffected.

A `toolCalls` key that is not a core category SHALL be kept as stored, whether or not a loaded plugin declares it, and an absent key SHALL resolve to the declaring plugin's `default`. Core presets and defaults SHALL set only the core categories. Existing stored `toolCalls.agent` values SHALL keep working when the subagents plugin declares `agent`.

`customEventGroups` SHALL be an open keyspace keyed by the group ids defined in the custom event groups configuration. A group id absent from the object SHALL resolve to that group's configured `default` visibility, so a preferences file that predates a group never hides it implicitly.

#### Scenario: Reasoning hidden when disabled
- **GIVEN** global `displayPrefs.reasoning = false`
- **WHEN** the chat view renders a turn containing reasoning content
- **THEN** no reasoning block SHALL render
- **AND** `reasoningAutoCollapseMs` SHALL have no effect

#### Scenario: Default auto-collapse delay
- **GIVEN** a `DisplayPrefs` object with no explicit `reasoningAutoCollapseMs`
- **WHEN** it is loaded or merged from a preset
- **THEN** the effective value SHALL be `30000`

#### Scenario: Legacy preferences file is backfilled
- **GIVEN** a persisted `preferences.json` whose `displayPrefs` predates the field and has no `reasoningAutoCollapseMs`
- **WHEN** the preferences store loads it
- **THEN** `reasoningAutoCollapseMs` SHALL be set to `30000` before it reaches any client
- **AND** the client SHALL never observe `reasoningAutoCollapseMs` as `undefined`

#### Scenario: Partial PATCH preserves the field
- **GIVEN** a stored `reasoningAutoCollapseMs` value
- **WHEN** a `PATCH /api/preferences/display` updates a different display field and omits `reasoningAutoCollapseMs`
- **THEN** the stored and broadcast `reasoningAutoCollapseMs` SHALL retain its prior value
- **AND** SHALL NOT be reset to `undefined`

#### Scenario: Unknown group id falls back to its configured default
- **GIVEN** a stored `customEventGroups` object that has no key for a configured group
- **WHEN** effective visibility for that group is computed
- **THEN** the group's configured `default` SHALL be used
- **AND** the group SHALL NOT be treated as hidden merely because the key is absent

#### Scenario: Stored agent value survives the migration
- **GIVEN** a stored `toolCalls = { read:true, bash:true, edit:true, agent:false, generic:true }`
- **WHEN** a release whose core defaults lack `agent` loads it with the subagents plugin loaded
- **THEN** `Agent` rows SHALL stay hidden
- **AND** the stored `agent:false` SHALL be unchanged after any display PATCH

#### Scenario: Stored agent value is kept while the plugin is absent
- **GIVEN** a stored `toolCalls.agent = false` and the subagents plugin not loaded
- **WHEN** preferences load and a display PATCH saves another field
- **THEN** the stored `toolCalls.agent` SHALL still be `false`

#### Scenario: Core presets set no plugin category
- **WHEN** any built-in preset is applied
- **THEN** its `toolCalls` object SHALL contain only `read`, `bash`, `edit` and `generic`


## ADDED Requirements

### Requirement: Tool-call category for non-core tools SHALL come from the claim

The `toolCalls` display-preference category of a tool SHALL be resolved as follows: `ask_user` is never hidable; pi-core tools use their core category (`read` → `read`, `bash` → `bash`, `edit` and `write` → `edit`); any other tool uses the category its enabled `tool-renderer` claim names, else `generic`. Core SHALL NOT map a plugin's tool name to a category.

#### Scenario: Agent follows the subagents claim
- **GIVEN** the subagents plugin is enabled, declares category `agent`, and its `Agent` claim names it
- **WHEN** `displayPrefs.toolCalls.agent` is `false`
- **THEN** `Agent` rows SHALL be hidden

#### Scenario: Agent without the plugin is generic
- **GIVEN** the subagents plugin is not installed
- **WHEN** `displayPrefs.toolCalls.agent` is `false` and `displayPrefs.toolCalls.generic` is `true`
- **THEN** `Agent` rows SHALL be visible
