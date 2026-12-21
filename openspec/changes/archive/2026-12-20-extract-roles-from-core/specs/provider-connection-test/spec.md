## MODIFIED Requirements

### Requirement: Completion test model selection

A `model` named in the request SHALL be used when it is a usable model of the row. Otherwise the test SHALL use a usable model an alias ref resolves to: the preferred refs SHALL come from the alias provider's `defaultRefs("completion-test")` (the roles plugin answers every assigned role, `@fast` first, which is today's order), each resolved through the server alias service (`model.aliases`), so with the roles plugin enabled the selection SHALL be the same as before; without an alias provider no alias ref is tried and the test SHALL use its existing non-role fallback; otherwise the usable text chat model with the lowest listed cost, ties by catalogue order. Embedding, reranking, speech and image models SHALL NOT be picked. On a discovered custom endpoint (not a copy), a model SHALL NOT be a usable model when, of the model id and each of its suffixes after a `/` (for `a/b/c`: `a/b/c`, `b/c`, `c`), the longest one that pi's built-in catalogue lists is listed there only as a decision (classifier) or image model; when that id is also a chat model in the catalogue, the model stays usable. Ids compare exactly. `GET /api/provider-auth/test-models?source=&id=` SHALL return `{ auto: { model, why }, models }`.

#### Scenario: Role-mapped model wins
- **GIVEN** `@fast` resolves to `anthropic/claude-haiku-4-5`
- **WHEN** `anthropic` is tested without a `model`
- **THEN** the test SHALL use `claude-haiku-4-5`

#### Scenario: Cheapest text model without a role
- **GIVEN** no role resolves to a model of `openai`
- **WHEN** `openai` is tested without a `model`
- **THEN** the test SHALL use the usable text model with the lowest listed cost

#### Scenario: Embedding model on a custom endpoint is skipped
- **GIVEN** a custom endpoint lists `text-embedding-3-small` before `llama3.2:3b`, both at cost 0
- **WHEN** it is tested without a `model`
- **THEN** the test SHALL use `llama3.2:3b`

#### Scenario: Proxied decision model on a custom endpoint is skipped
- **GIVEN** a custom endpoint `proxy` lists `openrouter/typesafe/jev-1.13` before `glm/glm-5.3`, both at cost 0, and `typesafe/jev-1.13` is a decision model of pi's `openrouter` catalogue
- **WHEN** it is tested without a `model`
- **THEN** the test SHALL use `glm/glm-5.3`
- **AND** no request SHALL be sent for `openrouter/typesafe/jev-1.13`

#### Scenario: Decision model from another catalogue provider is skipped
- **GIVEN** a custom endpoint `local` lists `oc/jev-1.13-free` and `oc/deepseek-v4-flash-free`, both at cost 0, and `jev-1.13-free` is a decision model of pi's `opencode` catalogue
- **WHEN** its usable models are listed
- **THEN** `oc/jev-1.13-free` SHALL NOT be among them and `oc/deepseek-v4-flash-free` SHALL be

#### Scenario: Id shared with a catalogue chat model stays usable
- **GIVEN** a custom endpoint lists `openrouter/google/gemini-3-pro-image`; `google/gemini-3-pro-image` is both a chat and an image model id of pi's catalogue, and the shorter `gemini-3-pro-image` is only an image model id
- **WHEN** the endpoint's usable models are listed
- **THEN** `openrouter/google/gemini-3-pro-image` SHALL be among them

#### Scenario: Explicit model
- **WHEN** the request names `gpt-5` and `gpt-5` is a usable model of the row
- **THEN** the test SHALL use `gpt-5`

#### Scenario: Explicit model the row cannot use
- **WHEN** the request names a model that is not a usable model of the row, including a proxied decision model such as `openrouter/typesafe/jev-1.13` on an endpoint that has other usable models
- **THEN** the server SHALL answer HTTP 400 with no model call

#### Scenario: Picker data
- **WHEN** a client reads `GET /api/provider-auth/test-models?source=custom&id=local-llm`
- **THEN** the answer SHALL name the automatic model and why it was picked, and list the row's usable text models

#### Scenario: Picker omits proxied decision models
- **GIVEN** the custom endpoint `proxy` lists `openrouter/typesafe/jev-1.13`, `oc/jev-1.13-free` and `glm/glm-5.3`
- **WHEN** a client reads `GET /api/provider-auth/test-models?source=custom&id=proxy`
- **THEN** `models` SHALL list `glm/glm-5.3` and neither decision model

#### Scenario: No alias provider uses the non-role fallback
- **GIVEN** no alias provider is registered
- **WHEN** `openai` is tested without a `model`
- **THEN** the test SHALL use the usable text model with the lowest listed cost, ties by catalogue order
