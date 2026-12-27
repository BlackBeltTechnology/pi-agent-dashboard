## MODIFIED Requirements

### Requirement: v1 to v2 normalisation
A per-session normaliser SHALL convert ACP v1 traffic into the v2 model: `tool_call` and `tool_call_update` into `tool_call_update` upserts; message chunks lacking `messageId` into a stable synthetic id per contiguous same-kind run; `plan` into `plan_update { type: "items", planId: "default" }`; `current_mode_update` into `config_option_update` with category `mode`; the config option field `id` into `configId`; prompt dispatch into `state_update running`; pending permission into `requires_action` and its answer back into `running`; the v1 `session/prompt` response `stopReason` into `state_update { state: "idle", stopReason }`.

For a v1 config option, a string `id` SHALL take precedence over `configId`, and an option without a string `id` SHALL keep its `configId`. The name, category, type, current value and select values of the option SHALL be taken over as for a v2 option. Parsing of v2 traffic SHALL NOT accept `id` in place of `configId`. Normalising a malformed config option list SHALL NOT throw and SHALL yield the `unknown` variant carrying the original payload unmodified.

#### Scenario: v1 turn end
- **WHEN** a v1 `session/prompt` request resolves with `{ stopReason: "end_turn" }`
- **THEN** the normaliser SHALL emit exactly one `state_update { state: "idle", stopReason: "end_turn" }`

#### Scenario: v1 chunks without ids
- **WHEN** three `agent_message_chunk` updates without `messageId` arrive, then an `agent_thought_chunk`, then another `agent_message_chunk`
- **THEN** the first three SHALL share one synthetic `messageId`
- **AND** the final chunk SHALL get a different synthetic `messageId`

#### Scenario: v1 config option named by id
- **WHEN** a v1 `config_option_update` carries the option `{ id: "effort", name: "Effort", category: "thought_level", type: "select", currentValue: "low", options: [{ value: "low", name: "Low" }, { value: "high", name: "High" }] }`
- **THEN** the normaliser SHALL emit one `config_option_update` whose option has `configId: "effort"`, name `Effort`, category `thought_level`, current value `low` and the select values `low` and `high`

#### Scenario: v1 config option named by configId
- **WHEN** a v1 `config_option_update` carries an option with `configId: "model"` and no `id`
- **THEN** the normaliser SHALL emit the option with `configId: "model"`

#### Scenario: v1 config option with both names
- **WHEN** a v1 `config_option_update` carries an option with `id: "a"` and `configId: "b"`
- **THEN** the normaliser SHALL emit the option with `configId: "a"`

#### Scenario: v1 config option without a usable name
- **WHEN** a v1 `config_option_update` carries an option that has neither a string `id` nor a string `configId`
- **THEN** the normaliser SHALL emit the `unknown` variant carrying the original payload unmodified

#### Scenario: malformed v1 config option list
- **WHEN** a v1 `config_option_update` carries `configOptions` that is not an array, or an array holding `null` or a string
- **THEN** the normaliser SHALL NOT throw
- **AND** it SHALL emit the `unknown` variant carrying the original payload unmodified

#### Scenario: v2 config option without configId
- **WHEN** a v2 `config_option_update` carries an option with `id` and no `configId`
- **THEN** parsing SHALL yield the `unknown` variant
