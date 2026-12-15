## MODIFIED Requirements

### Requirement: Completion test answers without a call when it cannot succeed

Before any model call the server SHALL answer without spending a token: `not-testable` for a credential it cannot use here (ambient or key-file methods, an Environment row without a variable name or whose variable is unset on the server, a key command), or for a discovered custom endpoint whose candidate models are all known decision (classifier) or image models, so none is left once those are excluded (named model or not); `pending` when the runtime is not ready within a bounded wait (never cached); `not-usable` with a reason for an id collision, a custom endpoint authenticating with its own headers, a missing sign-in capability, or no usable model.

#### Scenario: Ambient credential
- **WHEN** an Environment row backed by application default credentials is tested
- **THEN** the answer SHALL be `{ ok: false, outcome: "not-testable" }` with no model call

#### Scenario: Variable unset on the server
- **GIVEN** the `anthropic-api` row names `ANTHROPIC_API_KEY`, which a session reported but the server's environment lacks
- **WHEN** it is tested
- **THEN** the answer SHALL be `not-testable` with a reason saying the variable is not set on the dashboard server
- **AND** no other credential (such as the `anthropic` OAuth credential) SHALL be used

#### Scenario: Key-file credential
- **WHEN** a stored credential without a key (for example a Vertex key file) is tested
- **THEN** the answer SHALL be `not-testable` with no model call

#### Scenario: Runtime not ready
- **WHEN** a test is requested and the model runtime is not ready after the bounded wait
- **THEN** the answer SHALL be `{ ok: false, outcome: "pending" }` with no model call, and it SHALL NOT be cached

#### Scenario: Credential the runtime cannot route
- **GIVEN** a subscription credential whose models the runtime reports as not routable
- **WHEN** it is tested
- **THEN** the answer SHALL be `{ ok: false, outcome: "not-usable", reason: "<reason in words>" }` with no model call

#### Scenario: Header-authenticated custom endpoint
- **GIVEN** a custom endpoint whose entry authenticates with its own `block.headers`
- **WHEN** it is tested
- **THEN** the answer SHALL be `not-usable` with a reason saying the dashboard's runtime does not send that endpoint's headers, with no model call

#### Scenario: Custom endpoint with only decision models
- **GIVEN** a custom endpoint `judge` whose discovered models are only `typesafe/jev-1.13` and `cloudflare/clef`, both decision models in pi's catalogue
- **WHEN** it is tested without a `model`
- **THEN** the answer SHALL be `not-testable` with a reason saying decision and image models are not tested and the endpoint has no other model, with no model call

#### Scenario: Named model on a decision-only endpoint
- **GIVEN** the custom endpoint `judge` from the previous scenario
- **WHEN** it is tested with `model: "typesafe/jev-1.13"`
- **THEN** the answer SHALL be `not-testable` with no model call, not HTTP 400

#### Scenario: Custom endpoint with only image models
- **GIVEN** a custom endpoint `painter` whose discovered models are only `flux-3-image` and `gpt-5.4-image-2`, both image-only models in pi's catalogue
- **WHEN** it is tested without a `model`
- **THEN** the answer SHALL be `not-testable` with no model call

### Requirement: Completion test model selection

A `model` named in the request SHALL be used when it is a usable model of the row. Otherwise the test SHALL use a usable model a configured role resolves to, preferring `@fast`; otherwise the usable text chat model with the lowest listed cost, ties by catalogue order. Embedding, reranking, speech and image models SHALL NOT be picked. On a discovered custom endpoint (not a copy), a model SHALL NOT be a usable model when, of the model id and each of its suffixes after a `/` (for `a/b/c`: `a/b/c`, `b/c`, `c`), the longest one that pi's built-in catalogue lists is listed there only as a decision (classifier) or image model; when that id is also a chat model in the catalogue, the model stays usable. Ids compare exactly. `GET /api/provider-auth/test-models?source=&id=` SHALL return `{ auto: { model, why }, models }`.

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
