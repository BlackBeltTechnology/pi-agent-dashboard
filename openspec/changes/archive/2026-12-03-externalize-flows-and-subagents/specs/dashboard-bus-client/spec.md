# Spec Delta

## MODIFIED Requirements

### Requirement: Plugin-action passthrough (goal-plugin today)

The client SHALL expose a `plugin(pluginId, action, payload)` primitive that emits
a `plugin_action` message. The client SHALL hold no list of plugin ids. It SHALL
take the set of pluginIds with a registered server-side `plugin_action` handler
from the server's handler registry, and SHALL throw `NoPluginHandlerError` for a
pluginId outside that set rather than silently dropping the message. Before the
set is known it SHALL send the message and surface the gateway's structured
`plugin_action_error` as the same error.

#### Scenario: Plugin action reaches the working goal handler

- **WHEN** `plugin("goal", "set-subgoal", { text })` is called and the server reports a `goal` handler
- **THEN** the client SHALL send `{type:"plugin_action", pluginId:"goal",
  action:"set-subgoal", payload:{ text }}` and the server-side goal plugin handler
  SHALL receive it

#### Scenario: Unhandled plugin id errors clearly

- **GIVEN** the server reports no handler for pluginId `x`
- **WHEN** `plugin("x", …)` is called
- **THEN** the client SHALL surface an explicit "no handler for pluginId" error
  rather than silently dropping the message

#### Scenario: Handler set follows the loaded plugins

- **GIVEN** the flows plugin is absent and the server reports handlers `goal`, `kb`, `automation`
- **WHEN** `plugin("flows", …)` is called
- **THEN** the client SHALL throw `NoPluginHandlerError`
- **AND** the bus-client source SHALL contain no `KNOWN_PLUGIN_HANDLERS` list
