## MODIFIED Requirements

### Requirement: Config options and commands bridging
When the agent advertises config options with category `model` or `thought_level`, the adapter SHALL publish them through `models_list` and the session's model / thinking-level state, and SHALL apply `set_model` / `set_thinking_level` via `session/set_config_option`. The adapter SHALL accept config options from the `session/new` response, the `session/set_config_option` response and the `config_option_update` notification, and SHALL apply the normalisation of the negotiated protocol version to all three. Advertised commands SHALL be published via `commands_list`. Outbound requests other than `session/prompt` SHALL time out after `acp.requestTimeoutMs` (default 30 000 ms) with a user-visible error.

#### Scenario: v1 agent advertises options at session start
- **WHEN** an ACP v1 agent answers `session/new` with a `model` option and a `thought_level` option that are named by `id`
- **THEN** the session's model list SHALL hold the values of the `model` option
- **AND** the session's model and thinking level SHALL be the current values of the two options

#### Scenario: Model switch
- **WHEN** the agent advertises a `model` option and the user selects a different model in the session
- **THEN** the agent SHALL receive `session/set_config_option` with that option id and value
- **AND** the session's model SHALL reflect the agent's subsequent `config_option_update`

#### Scenario: Agent confirms a change only in the response
- **WHEN** an ACP v1 agent that offers a `model` and a `thought_level` option answers `session/set_config_option` with its full option list, named by `id`, and sends no `config_option_update`
- **THEN** the session's model and thinking level SHALL be the current values in that list

#### Scenario: Config request times out
- **WHEN** the agent does not answer `session/set_config_option` within `acp.requestTimeoutMs`
- **THEN** the user SHALL see an error notification and the session SHALL remain usable
