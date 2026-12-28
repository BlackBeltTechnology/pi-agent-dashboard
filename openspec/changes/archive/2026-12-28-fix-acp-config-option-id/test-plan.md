# Test Plan — fix-acp-config-option-id

Stage: design   Generated: 2026-12-27

`OPT` below is the valid v1 option `{ id: "effort", name: "Effort", category: "thought_level", type: "select", currentValue: "low", options: [{ value: "low", name: "Low" }, { value: "high", name: "High" }] }`. NRM is "v1 to v2 normalisation" (acp-update-model), CFG is "Config options and commands bridging" (acp-agent-sessions).

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | NRM: named by id | EP | L1 | automated | `config_option_update` with `[OPT]` | v1 normaliser `update()` | exactly one `config_option_update`; its option is `configId: "effort"`, name `Effort`, category `thought_level`, current value `low`, select values `low` and `high` |
| E2 | NRM: named by configId | decision-table | L1 | automated | option with `configId: "model"` and no `id`; second case with `id: 42` and `configId: "model"` | v1 normaliser `update()` | `configId` is `"model"` in both cases |
| E3 | NRM: both names | decision-table | L1 | automated | option with `id: "a"` and `configId: "b"` | v1 normaliser `update()` | `configId` is `"a"` |
| E4 | NRM: no usable name | decision-table | L1 | automated | `[OPT, { id: 42, type: "select", currentValue: "x" }]` | v1 normaliser `update()` | `kind` is `unknown`, and `raw` is the same object that was passed in, with no `configId` added to `OPT` |
| E5 | NRM: v2 needs configId | EP | L1 | automated | `config_option_update` with `[OPT]` | `parseSessionUpdate` | `kind` is `unknown`, `raw` is the same object |
| E6 | CFG: options at session start | state-transition | L1 | automated | v1 fake agent, fixture options named by `id` | adapter start | last `models_list` holds `acp:qmt/openai/gpt-5` and `acp:qmt/anthropic/claude`; last `model_update` is model `acp:qmt/openai/gpt-5`, thinking level `low` |
| E7 | CFG: model switch by notification | state-transition | L1 | automated | v1 fake agent, `configReply: "notification"` | `set_model` with `anthropic/claude` | agent receives `configId: "model"`, value `anthropic/claude`; then a `model_update` with model `acp:qmt/anthropic/claude` |
| E8 | CFG: confirmation only in the response | state-transition | L1 | automated | v1 fake agent, `configReply: "response"` | `set_model` with `anthropic/claude`; after its `model_update`, `set_thinking_level` with `high` | last `model_update` is model `acp:qmt/anthropic/claude`, thinking level `high` |
| E9 | CFG: option id differs from category | EP | L1 | automated | v1 fake agent whose `thought_level` option has `id: "effort"` | `set_thinking_level` with `high` | agent receives `configId: "effort"`, value `high`; then a `model_update` with thinking level `high` |
| E10 | CFG: v1 agent that sends configId | EP | L1 | automated | v1 fake agent, fixture options named by `configId`, `configReply: "response"` | adapter start, then `set_model` with `anthropic/claude` | `models_list` holds the two models; then a `model_update` with model `acp:qmt/anthropic/claude` |
| E11 | CFG: negotiated version, v2 | decision-table | L1 | automated | v2 fake agent with the v2 fixture, `configReply: "response"` | adapter start, then `set_model` with `anthropic/claude` | `models_list` holds the two models; then a `model_update` with model `acp:qmt/anthropic/claude` |
| E12 | CFG: negotiated version, v2 stays strict | decision-table | L1 | automated | v2 fake agent whose options are named by `id` | adapter start; then a `config_option_update` notification with the same options, followed by a `session_info_update` with a title | when the session name has arrived, every `models_list` is `[]` and no `model_update` was sent |
| E13 | NRM: fixtures are valid for their version | EP | L1 | automated | `querymt-v1.json` and `querymt-v2.json` | read `sessionNew.configOptions` | the names are `["model", "thought_level"]` in both; v1 options have `id` and no `configId`, v2 options have `configId` and no `id` |
| E14 | NRM: synthetic id per contiguous run | state-transition | L1 | automated | `agent_message_chunk`, `config_option_update` with `[OPT]`, `agent_message_chunk`, both chunks without `messageId` | v1 normaliser `update()` for each | both chunks share one `messageId`, as today |

### Performance

None. The mapping is one pass over a list that `acp.maxLineBytes` already limits.

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | CFG: options at session start, model switch | state-convergence | L3 | automated | ACP session with the harness agent `qmt` (v1) | open the model picker and choose `Claude` | before: the chip text is `GPT-5` and its accessible name says thinking `low`; after: the chip text converges to `Claude` with the title `acp:qmt/anthropic/claude`. The id as text is not enough, because the chip shows it at once while the change is still pending |
| F2 | CFG: options at session start, confirmation in the response | real third-party agent | — | manual-only | `@agentclientprotocol/claude-agent-acp` configured in `acpAgents`, signed in | start a session, change the model, then the thinking level | the picker lists the agent's models, and the chip shows each new value. Needs a real agent and an account, so there is no automated run |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | NRM: malformed option list | fault-injection | L1 | automated | `configOptions` is `null`, `"x"`, `[null]` or `["x"]` | v1 normaliser `update()` | no exception; `kind` is `unknown` and `raw` is the same object, in all four cases |
| X2 | CFG with NRM: malformed option list | fault-injection | L1 | automated | v1 fake agent whose `session/new` answers `configOptions: [null]` | adapter start, then a prompt | the last `models_list` is `[]`, the adapter has not exited, and the prompt ends with `agent_settled` |

The scenario "Config request times out" is not changed here and is covered by the existing test E37 in `session-state.test.ts`. So are the unchanged v1 scenarios "v1 turn end" and "v1 chunks without ids", by E5 and E6 in `normalize-v1.test.ts`.

## Coverage summary

- Requirements covered: 2/2
- Scenarios by class: edge 14 · perf 0 · frontend 2 · error 2
- Scenarios by level: L1 16 · L2 0 · L3 1 · manual 1
- Scenarios by disposition: automated 17 · manual-only 1

## New infra needed

None. The fake agent gets one knob (tasks.md 2.3).
