# Spec Delta

## ADDED Requirements

### Requirement: Server exposes a completion test for a connected row

The server SHALL expose `POST /api/provider-auth/test` with body `{ source: "auth" | "custom", id, model? }` behind the network guard, listed with the `operate` tier. It SHALL test the "Connected" row `id` of that source by asking one of its models for a reply through the dashboard's own model runtime. It SHALL NOT read an endpoint URL, key or header from the request.

#### Scenario: Test of a signed-in subscription
- **GIVEN** `anthropic` holds a valid OAuth credential
- **WHEN** a client posts `{ source: "auth", id: "anthropic" }`
- **THEN** the server SHALL send one completion request to a model of `anthropic`
- **AND** answer `{ ok: true, outcome: "ok", provider: "anthropic", model: "<model id>", latencyMs: <n>, testedAt: <t> }`

#### Scenario: Environment sibling row of an OAuth provider
- **GIVEN** "Connected" shows the `anthropic` subscription row and the `anthropic-api` Environment row from `ANTHROPIC_API_KEY`, set in the server's environment
- **WHEN** a client posts `{ source: "auth", id: "anthropic-api" }`
- **THEN** the test SHALL authenticate with the value of `ANTHROPIC_API_KEY`, not the OAuth credential
- **AND** its result SHALL be kept apart from the `anthropic` row's result

#### Scenario: Custom endpoint sharing an id with another provider
- **GIVEN** `providers.json` holds an entry `openai` while `openai` is also a built-in or signed-in provider
- **WHEN** a client posts `{ source: "custom", id: "openai" }` or `{ source: "auth", id: "openai" }`
- **THEN** the answer SHALL be `not-usable` with a reason saying the ids collide
- **AND** no model call SHALL be made

#### Scenario: Endpoint fields in the body are ignored
- **WHEN** the body also carries `{ baseUrl: "https://attacker.example", apiKey: "x" }`
- **THEN** no request SHALL reach `attacker.example`

#### Scenario: Not a connected row
- **WHEN** `id` names no "Connected" row of that source, for example a `providers.json` entry with an empty key
- **THEN** the server SHALL answer HTTP 404 with no model call

#### Scenario: Non-local unauthenticated request
- **WHEN** the request arrives from a non-loopback, non-bypassed, non-authenticated origin
- **THEN** the network guard SHALL reject it before any model call

### Requirement: Credentials go only to hosts the dashboard can vet

A test SHALL send a request only to a built-in provider's default host through an adapter the dashboard can bound, or to any other Base URL (custom endpoint, copy, override) through an adapter whose every request passes the dashboard's guarded HTTP fetch. Otherwise the answer SHALL be `not-testable` with the reason, with no call.

#### Scenario: Bedrock
- **WHEN** an Amazon Bedrock row is tested
- **THEN** the answer SHALL be `not-testable` with no call

#### Scenario: Overridden ChatGPT subscription host
- **GIVEN** the ChatGPT subscription provider has a Base URL override
- **WHEN** its row is tested
- **THEN** the answer SHALL be `not-testable` with no call

#### Scenario: Custom endpoint through a vetted adapter
- **WHEN** a custom endpoint using the `openai-completions` API is tested
- **THEN** every request of the test SHALL pass the guarded fetch

### Requirement: Test requests never reach a refused target

Every request sent through the guarded fetch SHALL pass the same target check the `/models` probe applies, on the request's actual URL when it is sent, and SHALL NOT follow redirects. A refused target or a redirect SHALL end the test without the credential reaching that host.

#### Scenario: Metadata Base URL
- **GIVEN** a saved custom endpoint whose Base URL is `http://169.254.169.254/v1`
- **WHEN** it is tested, manually or automatically
- **THEN** no request SHALL reach that host
- **AND** the answer SHALL NOT be `ok`

#### Scenario: Redirect to a refused host
- **WHEN** the endpoint answers the test request with `302 Location: http://127.0.0.1:<dashboard port>/`
- **THEN** the redirect SHALL NOT be followed
- **AND** the answer SHALL be `failed` with a reason saying the redirect was refused

### Requirement: Completion test answers without a call when it cannot succeed

Before any model call the server SHALL answer without spending a token: `not-testable` for a credential it cannot use here (ambient or key-file methods, an Environment row without a variable name or whose variable is unset on the server, a key command); `pending` when the runtime is not ready within a bounded wait (never cached); `not-usable` with a reason for an id collision, a custom endpoint authenticating with its own headers, a missing sign-in capability, or no usable model.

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

### Requirement: Environment-variable rows are tested with a test-only key

An Environment row backed by a named variable set in the dashboard server's environment SHALL be tested with that value, used for that one call only. The value SHALL NOT be added to the dashboard's model registry, credential store or model proxy.

#### Scenario: Env key test
- **GIVEN** `OPENAI_API_KEY` is set in the dashboard server's environment and "Connected" shows the `openai` Environment row
- **WHEN** that row is tested
- **THEN** the call SHALL authenticate with the value of `OPENAI_API_KEY`

#### Scenario: Env provider stays out of the proxy
- **WHEN** an Environment row has been tested
- **THEN** the model proxy's model list SHALL NOT gain that provider's models

### Requirement: A completed reply stream is a passing test

The test SHALL send one fixed short prompt, once (no retries), with an output budget of 16 tokens, no reasoning request, and a 15 s limit. It SHALL pass when the reply stream completes with a stop reason other than error or aborted, whether or not it holds text. Failures map by the last HTTP error status: 401/403 → `auth-rejected`, 404 → `model-unavailable`, 429 → `rate-limited`; otherwise timeout → `timeout`, unknown model → `model-unavailable`, else `failed`.

#### Scenario: Reasoning model spends the budget thinking
- **WHEN** the model's stream completes with stop reason `length` and no text
- **THEN** the answer SHALL be `outcome: "ok"`

#### Scenario: Rejected key
- **WHEN** the provider answers HTTP 401
- **THEN** the answer SHALL be `{ ok: false, outcome: "auth-rejected", status: 401, error: "<scrubbed excerpt>" }`

#### Scenario: Rate limit
- **WHEN** the provider answers HTTP 429
- **THEN** the answer SHALL be `{ ok: false, outcome: "rate-limited", status: 429 }`
- **AND** exactly one request SHALL have been sent

#### Scenario: No reply in time
- **WHEN** the stream has not completed after 15 s, even after a 200 response started it
- **THEN** the request SHALL be aborted and the answer SHALL be `{ ok: false, outcome: "timeout" }`

#### Scenario: Error text is scrubbed and bounded
- **WHEN** a failure's upstream error text contains the key or any header or query value that was sent, including a refreshed token or a custom header secret
- **THEN** the returned `error` SHALL NOT contain it
- **AND** SHALL be at most 500 characters

### Requirement: Completion test model selection

A `model` named in the request SHALL be used when it is a usable model of the row. Otherwise the test SHALL use a usable model a configured role resolves to, preferring `@fast`; otherwise the usable text chat model with the lowest listed cost, ties by catalogue order. Embedding, reranking, speech and image models SHALL NOT be picked. `GET /api/provider-auth/test-models?source=&id=` SHALL return `{ auto: { model, why }, models }`.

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

#### Scenario: Explicit model
- **WHEN** the request names `gpt-5` and `gpt-5` is a usable model of the row
- **THEN** the test SHALL use `gpt-5`

#### Scenario: Explicit model the row cannot use
- **WHEN** the request names a model that is not a usable model of the row
- **THEN** the server SHALL answer HTTP 400 with no model call

#### Scenario: Picker data
- **WHEN** a client reads `GET /api/provider-auth/test-models?source=custom&id=local-llm`
- **THEN** the answer SHALL name the automatic model and why it was picked, and list the row's usable text models

### Requirement: Completion tests are bounded

A request for the same row, model and credential as a running test SHALL join it. One manual request for another model SHALL wait up to 15 s and then run, else answer `busy`; further ones SHALL answer `busy`. A manual repeat of a row and model within 10 s of its last test SHALL return that result with `cached: true`. At most 2 tests SHALL run at once, and at most 6 manual tests per row per minute.

#### Scenario: Double click
- **WHEN** two test requests for the `openai` row without a `model` arrive 100 ms apart
- **THEN** exactly one model call SHALL be made and both SHALL receive the same result

#### Scenario: Picker during an automatic test
- **GIVEN** the automatic test of `local-llm` on `llama3.2:3b` is running
- **WHEN** the user runs a test of `local-llm` with `qwen2.5-coder:7b`
- **THEN** the answer SHALL be the result of a call to `qwen2.5-coder:7b`

#### Scenario: Repeated clicks
- **WHEN** a manual test of a row and model is requested 3 s after its last test ended
- **THEN** no model call SHALL be made and the answer SHALL be the last result with `cached: true`

#### Scenario: Queue bound
- **GIVEN** a test of a row is running and one request for another model is waiting
- **WHEN** a manual request for a third model arrives
- **THEN** it SHALL answer `{ ok: false, outcome: "busy" }` without a call

#### Scenario: Automatic test is never refused
- **GIVEN** a manual test of a row is running and another manual request is waiting
- **WHEN** a credential change schedules the automatic test of that row
- **THEN** the automatic test SHALL run after the running test, replacing the waiting manual request

#### Scenario: Rotating models does not bypass the limit
- **WHEN** a client requests 7 manual tests of one row with 7 different models within a minute
- **THEN** the seventh SHALL answer `busy` without a call

### Requirement: Completion test runs once after a credential change

The server SHALL test the changed "Connected" row once, automatically: the OAuth row after its sign-in, the key row after its key save, every row of a provider after its override save, and custom entries after a single or whole-map save (added and changed entries only). The row SHALL read `testing` before that request responds; the test SHALL start after the registry has loaded the change and SHALL NOT delay the response. No test on read paths, none periodic.

#### Scenario: Sign-in completes
- **WHEN** the `anthropic` sign-in flow completes
- **THEN** the first status read after completion SHALL show the `anthropic` row `testing`
- **AND** the server SHALL run one completion test of that row after the registry has loaded the credential
- **AND** the `anthropic-api` Environment row SHALL NOT be tested

#### Scenario: Key save returns the row testing
- **WHEN** an API key is saved through `PUT /api/provider-auth/api-key`
- **THEN** the row in its response SHALL be marked `testing`

#### Scenario: No false failure right after sign-in
- **WHEN** the automatic test runs after a sign-in while another registry reload is in progress
- **THEN** it SHALL see the new credential, never answering `not-usable` for a credential that was just stored

#### Scenario: Whole-map save
- **WHEN** `PUT /api/providers` adds one custom endpoint, changes another and leaves a third unchanged
- **THEN** the added and the changed entries SHALL each be tested once
- **AND** the unchanged entry SHALL NOT be tested

#### Scenario: Key saved for a provider with no Connected row
- **WHEN** an API key is saved for a package provider listed under "From packages"
- **THEN** no completion test SHALL be made

#### Scenario: No periodic test
- **WHEN** the dashboard runs for 24 hours with no credential change and no Test click
- **THEN** no completion test SHALL be made

### Requirement: Completion test results are cached per row

The server SHALL keep each row's latest result in memory, keyed by source and row id, as `{ ok, outcome, provider, model?, latencyMs?, status?, error?, reason?, testedAt }`, with running tests marked separately; never credentials or reply text, never persisted. Status rows carry optional `completion` and `testing`; `GET /api/providers` carries sibling maps for custom names, its probe `health` unchanged.

#### Scenario: Status row carries the result
- **WHEN** the `openai` row was tested and a client reads `GET /api/provider-auth/status`
- **THEN** the `openai` row SHALL carry `completion` with the outcome, model, latency and test time

#### Scenario: Older client sees no change
- **WHEN** a client that knows neither `completion` nor `testing` reads either endpoint
- **THEN** every existing field, including the probe `health` map, SHALL be unchanged

#### Scenario: Custom-endpoint save keeps credential-row results
- **WHEN** a custom endpoint is saved after the `anthropic` row was tested
- **THEN** the `anthropic` row's result SHALL still be returned

#### Scenario: A newer credential supersedes a running test
- **GIVEN** a test of `openai` is running with the old key
- **WHEN** a new `openai` key is saved before that test ends
- **THEN** a new test with the new key SHALL run
- **AND** the stored result SHALL come from that new test, never from the old one

#### Scenario: Testing mark always clears
- **WHEN** a test ends in any way, including `busy`, `pending` or an error
- **THEN** the row SHALL no longer be marked `testing`

#### Scenario: Removal clears the result
- **WHEN** a row's credential is removed or the user signs out
- **THEN** its result SHALL be dropped

#### Scenario: Base change invalidates copies
- **WHEN** the key of a provider with copies is changed or removed, or its override is saved
- **THEN** the results of all its copies SHALL be dropped

#### Scenario: Restart forgets results
- **WHEN** the server restarts
- **THEN** every row SHALL read as not tested until it is tested again

#### Scenario: Reply text is never kept
- **WHEN** a test passes and the model replied "OK"
- **THEN** neither the answer, the cache nor the dashboard's log line SHALL contain the reply text

#### Scenario: Test is logged without secrets
- **WHEN** a test finishes
- **THEN** the server SHALL log one line with the row, model, outcome and latency, without the key or the reply

## MODIFIED Requirements

### Requirement: Settings → Providers renders a health pill

Every row in Settings → Providers "Connected" SHALL render a health pill derived from the row's cached health: subscription, account, API-key, environment, custom-endpoint and copy rows alike. A custom endpoint's pill shows its completion-test result when it has one, except a `not-usable` or `not-testable` result, which leaves the `/models` probe pill in place and shows its reason beneath.

Probe registers (custom endpoints, from the `/models` probe):

- **Connected** (green): `ok: true` — SHALL show the model count (e.g. "Connected · 142 models").
- **Error** (yellow): `ok: false` with an HTTP `status` — SHALL show the status code (e.g. "401").
- **Unreachable** (red): `ok: false` with no `status` (DNS/timeout/connection failure).

Completion-test registers (every row kind), each with its own word:

- **Responds** (green): `outcome: "ok"`.
- **Testing…** (info, progress icon): the row is marked `testing`; **Waiting for models…** (info): a `pending` answer.
- **Rate-limited** (yellow), **Model unavailable** (yellow), **Not usable** (yellow, with the reason).
- **Key rejected** with the status (red), **No answer** (red, timeout), **Failed** (red).
- **Not testable here** (neutral): an ambient credential the dashboard cannot test.

**Not tested** (neutral): no cached health yet for that provider.

When the cached health is not `ok`, the row SHALL render one line beneath it saying what failed in words, with the raw error available through Copy details. The Test button SHALL update the pill (and the line) from its response without requiring a page reload.

Design mockup: `mockups/selector-decisions.html` decisions D2 (pill source) and D3 (outcomes +
verbatim error line); `openspec/changes/add-provider-completion-test/mockups/2026-12-10-provider-completion-test` (completion registers).

#### Scenario: Connected pill

- **WHEN** a provider's cached health is `{ ok: true, modelCount: 142 }`
- **THEN** its row SHALL show a green pill with the model count
- **AND** SHALL NOT render an error line

#### Scenario: Auth-error pill with message

- **WHEN** a provider's cached health is `{ ok: false, status: 401, error: "invalid x-api-key" }`
- **THEN** its row SHALL show a yellow pill reading the status code
- **AND** SHALL render a line beneath the pill whose Copy details holds `invalid x-api-key`

#### Scenario: Unreachable pill with message

- **WHEN** a provider's cached health is `{ ok: false, error: "getaddrinfo ENOTFOUND …" }` with no `status`
- **THEN** its row SHALL show a red "Unreachable" pill
- **AND** SHALL render a line beneath the pill whose Copy details holds the raw error string

#### Scenario: Never-probed provider

- **WHEN** a connected provider has no cached health
- **THEN** its row SHALL show a neutral "Not tested" pill and no error line

#### Scenario: Credential rows carry no pill

(Name kept for archive continuity; the rule is reversed by add-provider-completion-test.)

- **WHEN** a subscription, API-key, or environment row renders and its provider was tested with `outcome: "ok"`
- **THEN** it SHALL render a green "Responds" pill
- **AND** a row of those kinds that was never tested SHALL render the neutral "Not tested" pill

#### Scenario: Every outcome has its own word

- **WHEN** rows render with outcomes `rate-limited`, `model-unavailable`, `not-usable`, `not-testable`, `auth-rejected`, `timeout` and `failed`
- **THEN** each pill SHALL carry a different word, so no outcome is told apart by colour alone

#### Scenario: A pending write shows a pending pill

- **WHEN** a custom endpoint has just been saved and its probe has not yet landed
- **THEN** its row SHALL show a pending state
- **AND** the client SHALL read health about 2 s after the write response
- **AND** the row SHALL reconcile to the health that read returns
- **AND** when that health reports a running completion test, further reads SHALL follow `provider-auth-ui` "Rows follow a running test"

#### Scenario: Probe pill stays when the completion test cannot run
- **GIVEN** a custom endpoint whose `/models` probe is `{ ok: true, modelCount: 7 }`
- **WHEN** its completion test answers `not-usable` because it authenticates with its own headers
- **THEN** the row SHALL keep the green "Connected · 7 models" pill
- **AND** SHALL show the reason on the line beneath

#### Scenario: Test updates the pill live

- **WHEN** the user clicks Test and the response differs from the current pill
- **THEN** the pill (and error line) SHALL update from the response without a reload

### Requirement: Test button on the custom-endpoint surface

The custom-endpoint pane of the Add-provider dialog, and the main pane of the provider dialog opened by Edit on a custom-endpoint row, SHALL each display a **Test** button. Clicking it SHALL invoke `POST /api/providers/test` with the surface's current unsaved values and display an inline status pill beneath the fields. The row's **Refresh models** button SHALL stay on the row.

#### Scenario: Test is available in the row's Edit state

- **WHEN** the operator activates Edit on a saved custom-endpoint row
- **THEN** the provider dialog's main pane SHALL show a Test button
- **AND** clicking it SHALL probe the surface's current values without writing

#### Scenario: Test button enabled state
- **WHEN** both `baseUrl` and `apiKey` fields are non-empty
- **THEN** the Test button SHALL be enabled

#### Scenario: Test button disabled state
- **WHEN** either `baseUrl` or `apiKey` is empty
- **THEN** the Test button SHALL be disabled and SHALL show a tooltip `"Enter Base URL and API Key first"`

#### Scenario: Testing in progress
- **WHEN** the user clicks Test
- **THEN** the button SHALL switch to a disabled loading state with a spinner and label `"Testing\u2026"`
- **AND** the surface SHALL display an inline status pill with text `"Testing\u2026"`

The failure/success pill uses the single visual contract defined by the
"Settings → Providers renders a health pill" requirement below (connected green /
auth-error yellow with the HTTP status / unreachable red), with one line beneath on failure that
says what failed in words and offers Copy details holding the verbatim `error` string.

#### Scenario: Test succeeds
- **WHEN** the server responds with `{ ok: true, modelCount: N, sample: [...] }`
- **THEN** the status pill SHALL show a green check with text `"Connected \u00b7 N models"` (or `"Connected"` when `modelCount` is 0 or missing)
- **AND** the pill SHALL fall back to the row's cached health when the user edits a field (baseUrl / apiKey / api)

#### Scenario: Test fails with HTTP status
- **WHEN** the server responds with `{ ok: false, status: 401, error: "..." }`
- **THEN** the status pill SHALL show a yellow pill reading the status code `"401"`
- **AND** a line beneath the pill SHALL offer Copy details holding the verbatim `error` string

#### Scenario: Test fails with network error
- **WHEN** the server responds with `{ ok: false, error: "fetch failed: ECONNREFUSED" }` (no `status`)
- **THEN** the status pill SHALL show a red `"Unreachable"` pill
- **AND** a line beneath the pill SHALL offer Copy details holding the verbatim `error` string

#### Scenario: Test works for already-saved providers
- **WHEN** the user clicks Test while editing a saved provider (apiKey field shows the `***` placeholder)
- **THEN** the client SHALL send `{ name, baseUrl, apiKey: "***", api }` to the endpoint
- **AND** the server SHALL resolve the real key from `providers.json` and probe upstream
- **AND** the client SHALL show the resulting success/failure pill

#### Scenario: Changed Base URL with a masked key
- **WHEN** the user edits the Base URL (beyond case, trailing `/`, default port or query) and clicks Test with the `***` placeholder
- **THEN** the server SHALL refuse with `"Re-enter the API key to test a changed Base URL"` and issue no upstream request

#### Scenario: Test does not write
- **WHEN** the user clicks Test
- **THEN** the client SHALL NOT issue any provider write

#### Scenario: Save is independent of Test
- **WHEN** the user clicks Test
- **THEN** the client SHALL NOT call `PUT /api/providers`
- **AND** the Settings Save Bar SHALL NOT open as a result of the Test
- **AND** the outcome of Test SHALL NOT gate whether the provider can be submitted

#### Scenario: Refresh models stays on the row

- **WHEN** the connected list renders a custom-endpoint row
- **THEN** its Refresh models button SHALL be on the row, outside the dialog
