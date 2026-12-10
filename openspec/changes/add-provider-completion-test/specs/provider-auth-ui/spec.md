# Spec Delta

## ADDED Requirements

### Requirement: Every connected row offers Test

Every "Connected" row (copies included) SHALL offer Test, calling `POST /api/provider-auth/test` with that row's `source` and `id` and no model, and SHALL show the result on the row. An ambient Environment row SHALL show "Not testable here" and no Test. While running, Test SHALL be disabled and read "Testing…"; it SHALL NOT open the Save bar. Below `sm` it MAY be icon-only, named "Test <provider name>".

#### Scenario: Test a subscription row
- **WHEN** the user clicks Test on the Anthropic subscription row
- **THEN** the client SHALL post `{ source: "auth", id: "anthropic" }` to `POST /api/provider-auth/test`
- **AND** the row SHALL show "Testing…" until the answer arrives, then the answer's pill

#### Scenario: Custom endpoint row is tested as a custom entry
- **WHEN** the user clicks Test on the custom-endpoint row `local-llm`
- **THEN** the client SHALL post `{ source: "custom", id: "local-llm" }` to `POST /api/provider-auth/test`

#### Scenario: Ambient row is not testable
- **WHEN** an Environment row backed by application default credentials renders
- **THEN** it SHALL show a neutral "Not testable here" pill and no Test action

#### Scenario: Custom endpoint row keeps Refresh models
- **WHEN** a custom-endpoint row renders
- **THEN** it SHALL offer Refresh models, Test and Edit on the row

#### Scenario: Icon-only Test on a phone
- **WHEN** the section renders narrower than the `sm` breakpoint
- **THEN** Test MAY show only its icon
- **AND** its accessible name SHALL still name the action and the provider

### Requirement: Test with another model

Each row that offers Test SHALL offer "Test with another model…" in its ⋮ menu, which opens an inline picker under the row (not a dialog). Its options SHALL come from `GET /api/provider-auth/test-models` for that row's `source` and `id`: first "Automatic" naming the model the server would pick and why (role or cheapest), then the row's usable text models. "Run test" SHALL call the test with the chosen model; "Cancel" SHALL close the picker without a call.

#### Scenario: Pick a model
- **WHEN** the user opens "Test with another model…" on `local-llm`, chooses `qwen2.5-coder:7b` and clicks Run test
- **THEN** the client SHALL post `{ source: "custom", id: "local-llm", model: "qwen2.5-coder:7b" }` to `POST /api/provider-auth/test`
- **AND** the result line SHALL name `qwen2.5-coder:7b`

#### Scenario: Cancel
- **WHEN** the user clicks Cancel in the picker
- **THEN** the picker SHALL close and no test SHALL be requested

### Requirement: The row says what the last test found

Under a tested row the section SHALL show one line: on a pass, the model, reply time and age; for `rate-limited` or `not-usable`, a warning sentence; for `not-testable`, why in words; for other failures, an inline error saying what to do, with Copy details holding the scrubbed upstream error. Tested Environment rows SHALL add that the test ran from the dashboard server.

#### Scenario: Not testable says why
- **WHEN** an Amazon Bedrock row's result is `not-testable`
- **THEN** its line SHALL say in words that it cannot be tested from the dashboard

#### Scenario: Passing test line
- **WHEN** the `anthropic` row's `completion` is `{ ok: true, outcome: "ok", provider: "anthropic", model: "claude-haiku-4-5", latencyMs: 820 }` from 2 minutes ago
- **THEN** the line SHALL read the model, "820 ms" and "2 min ago"

#### Scenario: Environment row names where it was tested
- **WHEN** an Environment row's test passed
- **THEN** its line SHALL say it was tested from the dashboard server

#### Scenario: Rejected key tells the user what to do
- **WHEN** a row's `completion` outcome is `auth-rejected`
- **THEN** its line SHALL tell the user to sign in again or replace the key with Edit
- **AND** Copy details SHALL hold the scrubbed upstream error

### Requirement: Rows follow a running test

When `GET /api/provider-auth/status` or `GET /api/providers` reports a row as `testing`, the client SHALL re-read both about every 1.5 s until neither does, for at most 50 s, without dispatching its credential-change notification. At the bound it SHALL show each row's last finished result (or "Not tested"), never a lingering "Testing…".

#### Scenario: Automatic test after sign-in
- **WHEN** a sign-in completes and the next status read shows the row `testing`
- **THEN** the client SHALL keep reading about every 1.5 s
- **AND** SHALL show the row's final pill when the test ends

#### Scenario: Automatic test after a custom-endpoint save
- **WHEN** a custom endpoint is saved and `GET /api/providers` reports it `testing`
- **THEN** the client SHALL keep reading until it no longer does, and show its final pill

#### Scenario: Bounded reads
- **WHEN** a row still reports `testing` after 50 s
- **THEN** the client SHALL stop reading
- **AND** the row SHALL show its last finished result or "Not tested"

#### Scenario: Re-reads do not re-announce a change
- **WHEN** the client re-reads while following a test
- **THEN** it SHALL NOT dispatch the credential-change notification

## MODIFIED Requirements

### Requirement: Provider authentication section in Settings
The Settings panel SHALL include a provider section whose "Connected" list shows **only providers that hold a credential**, in one list. It SHALL NOT render the provider catalogue. Package providers (see `package-provider-loading`) SHALL NOT be listed in "Connected", whatever their credential; they are listed in the separate "From packages" section (see "Package providers have their own section"). Each row SHALL name the provider, carry a badge naming the credential's kind, show that kind's status, and offer that kind's actions:

| Badge | Row source | Status shown | Actions |
|---|---|---|---|
| Subscription | OAuth credential (`auth_code` / `device_code`) | health pill; relative expiry when known | Test · Sign out |
| API key | stored api-key credential | health pill; masked key | Test · Edit · Remove |
| Environment | `ambient`, or a credential whose source is the environment | health pill ("Not testable here" when ambient); the environment variable's name, or the ambient mechanism when no variable name is known | Test when backed by a variable (not removable from the dashboard) |
| Custom endpoint | a configured entry in `providers.json` | health pill | Test · Edit · Remove |

The kind SHALL be conveyed by the badge's text, not by colour alone.

A custom endpoint counts as configured when its stored key is non-empty AND is not an unresolved environment reference. An entry whose key is empty, or whose key is a `$NAME` reference to an environment variable that is not set, SHALL NOT be listed as configured; an entry whose `$NAME` reference resolves SHALL be listed, badged **Custom endpoint** (not Environment — the row is an endpoint the operator registered, and it keeps its Test / Edit / Remove actions).

Resolution SHALL be signalled by the server on the redacted provider payload (`apiKeyResolved`), because a `$NAME` reference is resolved in the **server's** environment and a browser client cannot evaluate it. A client SHALL use that signal when present, and SHALL fall back to its own conservative treatment of an unresolvable reference when it is absent (an older server).

When a provider has both a stored key and an ambient credential, the stored key takes precedence and the row renders as an API-key row.

A row SHALL be listed when its `configured` field is true. A client SHALL tolerate a server that does not send `configured` by falling back to `authenticated`, so an older server does not produce an empty list while credentials exist.

Only `ambient` or an environment-sourced credential SHALL earn the Environment badge. Other non-stored sources SHALL render as ordinary API-key rows, because they are neither environment variables nor necessarily un-removable.

When no provider holds a credential the section SHALL render an empty state offering the Add-provider control. An empty list SHALL NOT be rendered as an empty state when the api-key provider catalogue is unavailable — see "Catalogue-unavailable is distinguished from no-credentials".

#### Scenario: Render unauthenticated OAuth provider
- **WHEN** the Settings panel loads and `anthropic` reports `configured: false`
- **THEN** the section SHALL NOT render an Anthropic row
- **AND** Anthropic SHALL be offered in the Add-provider picker instead, unless the picker's cross-type suppression applies to it

#### Scenario: Configured providers only
- **WHEN** the status response holds 41 rows of which 6 report `configured: true`
- **THEN** the section SHALL render 6 rows
- **AND** SHALL NOT render a row, key input, or login button for the other 35

#### Scenario: Render authenticated OAuth provider
- **WHEN** `anthropic` is configured by an OAuth credential with an `expires` timestamp
- **THEN** its row SHALL carry a **Subscription** badge, the expiry as a relative time, and a Sign Out action
- **AND** its status SHALL be the health pill, never a "Connected" pill that only reports a stored token

#### Scenario: Render API key provider with saved key
- **WHEN** `openrouter` is configured by a stored API key
- **THEN** its row SHALL carry an **API key** badge, a masked key, and Edit and Remove actions

#### Scenario: Render an Environment row
- **WHEN** `openai` is configured only by `OPENAI_API_KEY` in the environment
- **THEN** its row SHALL carry an **Environment** badge naming `OPENAI_API_KEY`
- **AND** SHALL NOT offer a Remove action
- **AND** SHALL offer Test

#### Scenario: Ambient credential without a known environment variable
- **WHEN** a provider is configured by an ambient credential chain and the status row carries no `envVar`
- **THEN** its row SHALL carry the **Environment** badge naming the ambient mechanism
- **AND** SHALL NOT render an empty variable name

#### Scenario: Stored key takes precedence over ambient
- **WHEN** a provider reports both a stored key and `ambient: true`
- **THEN** its row SHALL render as an API-key row showing the masked stored key

#### Scenario: Custom endpoint with an empty key is not listed
- **WHEN** `providers.json` holds an entry whose `apiKey` is empty
- **THEN** the section SHALL NOT list it as configured

#### Scenario: Custom endpoint with an unresolved environment reference is not listed
- **WHEN** an entry's key is `$SOME_VAR` and `SOME_VAR` is not set
- **THEN** the section SHALL NOT list it as configured

#### Scenario: Custom endpoint with a resolved environment reference is listed as a custom endpoint
- **WHEN** an entry's key is `$SOME_VAR` and `SOME_VAR` is set
- **THEN** the entry SHALL be listed with the **Custom endpoint** badge and its Test / Edit / Remove actions

#### Scenario: Resolution state is served, not inferred
- **WHEN** `providers.json` holds an entry whose key is a `$NAME` reference and a client reads `GET /api/providers`
- **THEN** the redacted entry SHALL carry that reference's resolution state, computed in the server's environment
- **AND** the client SHALL NOT be required to read an environment it cannot see
- **AND** a literal (non-`$NAME`) key SHALL NOT carry resolution state, because it is redacted rather than resolvable

#### Scenario: A non-environment, non-stored source is not badged Environment
- **WHEN** a provider's credential source is a runtime or models-json source
- **THEN** its row SHALL render as an API-key row, not as an Environment row

#### Scenario: Kind is readable without colour
- **WHEN** the rows render
- **THEN** each badge SHALL name its kind in text

#### Scenario: Old server without the configured field
- **WHEN** the status response rows carry `authenticated` but no `configured` field
- **THEN** the section SHALL list the rows reporting `authenticated: true`
- **AND** SHALL NOT render an empty list

#### Scenario: Empty state
- **WHEN** no provider holds a credential and the catalogue is available
- **THEN** the section SHALL render an empty state with the Add-provider control

#### Scenario: Environment-keyed package provider is not a Connected row
- **GIVEN** a package provider `acme-llm` whose key comes from `ACME_API_KEY`, which is set
- **WHEN** the user opens Settings ▸ Providers
- **THEN** "Connected" SHALL NOT show an `acme-llm` Environment row
