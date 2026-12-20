## Purpose

Provider Authentication settings UI: OAuth login rows, API-key rows, device-code flow, and detection of catalogue OAuth providers that lack a dashboard handler.

## Requirements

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

### Requirement: OAuth popup login flow

When a user starts an OAuth sign-in from the Add-provider dialog, the UI SHALL call `POST /api/provider-auth/start`, render the step the response carries (an authorization link, a device code, or a prompt — see "Prompt-driven sign-in steps"), open `authUrl` when one is present, and poll `GET /api/provider-auth/flow/:flowId` until the flow completes, fails, expires, or is cancelled. The authorization link SHALL stay visible alongside any later prompt. Upon completion the UI SHALL update the connected list. The poll is owned by the providers section, so dismissing the dialog does not end the flow.

#### Scenario: Successful popup login
- **WHEN** the user starts an Anthropic sign-in from the Add-provider dialog and completes consent in the browser on the same machine as the server
- **THEN** the flow poll SHALL observe `status: "complete"`, and the UI SHALL show a success indicator and list Anthropic as connected

#### Scenario: Remote browser completes via paste
- **WHEN** the user's browser cannot reach the server's localhost callback and lands on an unreachable `localhost` redirect
- **THEN** the pane SHALL already be showing a paste field (`pending.kind: "manual_code"`), and submitting the copied redirect URL SHALL complete the sign-in and list the provider as connected

#### Scenario: Popup blocked fallback
- **WHEN** the browser blocks the popup
- **THEN** the UI SHALL display the authorization URL as a copyable link, with the paste field still available

#### Scenario: Exchange error
- **WHEN** the flow poll observes `status: "error"` (the flow's code-for-token exchange or any other step failed)
- **THEN** the UI SHALL display the flow's `error` message and a "Try Again" button

### Requirement: Device code login flow

When the flow reports `pending.kind: "device_code"`, the UI SHALL display the verification URL and user code and keep polling `GET /api/provider-auth/flow/:flowId` until authorization completes or the code expires. The poll SHALL be owned by the providers section, so dismissing the dialog does not end the flow. The UI SHALL NOT automatically open the verification URL; the user must click an explicit "Open Registration Page" button (see "Device code flow requires explicit user action to open browser"). The same pane SHALL serve every provider that reports a device code; no provider-specific pane exists.

#### Scenario: Successful device code login
- **WHEN** the user enters the code with the provider and authorizes
- **THEN** the polling SHALL detect `status: "complete"`, close the dialog, and add the provider to the connected list

#### Scenario: Newly supported provider uses the same pane
- **WHEN** the user selects `xai`, `kimi-coding`, or `meta` in the Add-provider picker
- **THEN** the UI SHALL show the same device-code pane (user code, verification URL, "Open Registration Page") it shows for GitHub Copilot

#### Scenario: Device code expires
- **WHEN** the flow poll observes `status: "expired"`
- **THEN** the pane SHALL show "Code expired" with a "Try Again" button

#### Scenario: GitHub Enterprise domain prompt
- **WHEN** the user selects GitHub Copilot in the Add-provider picker
- **THEN** the UI SHALL first prompt for a GitHub Enterprise domain (with a placeholder "blank for github.com") and send it as `enterpriseDomain` on `POST /api/provider-auth/start`, so the flow's own domain question is never shown a second time

### Requirement: API key entry
Key entry SHALL occur in exactly two places: the Add-provider dialog for a provider that holds no credential, and the provider dialog opened by Edit on an existing row. The section SHALL NOT render a persistent key input on a row, and SHALL NOT edit a row inline. Both places SHALL also offer the settings form, host-filled values and Advanced variables specified by the `provider-env-config` capability. The key input SHALL be shown only when the chosen sign-in method uses a key. On confirm the UI SHALL call `PUT /api/provider-auth/api-key` with the provider name, the key when one was entered, and an `env` patch naming only the variables the user set or removed, and SHALL render the stored key masked thereafter. A refusal from the server SHALL be rendered inline with the server's message, and SHALL NOT be reported as a success.

#### Scenario: Save new API key
- **WHEN** the user enters "sk-..." for OpenAI in the Add-provider dialog and confirms
- **THEN** the UI SHALL call the API and the provider SHALL appear in the connected list with a masked key

#### Scenario: Edit an existing key from its row
- **WHEN** the user activates Edit on an API-key row, submits a new key in the provider dialog and saves
- **THEN** the UI SHALL call the API and re-render the row with the new key masked
- **AND** the request SHALL NOT include `env` unless a setting was changed

#### Scenario: No key input on a row at rest
- **WHEN** the connected list renders
- **THEN** no row SHALL present a key text input

#### Scenario: Key-less method hides the key input
- **WHEN** the user chooses the key-file method for Google Vertex AI
- **THEN** no API key input SHALL be shown

#### Scenario: Remove API key
- **WHEN** the user clicks the remove button on an API-key row
- **THEN** the UI SHALL call `DELETE /api/provider-auth/openai` and remove the row from the list

#### Scenario: Refused key write is surfaced
- **WHEN** the server refuses the write because a credential of a different type is stored under the same key
- **THEN** the UI SHALL render the server's message inline
- **AND** SHALL NOT report the key as saved

#### Scenario: Refused env write is surfaced
- **WHEN** the server refuses the write with code `provider_auth.env_name_reserved`
- **THEN** the UI SHALL render the translated message next to the offending variable
- **AND** SHALL NOT report the settings as saved

### Requirement: Logout for OAuth providers
When the user activates "Sign Out" on a Subscription row, the UI SHALL call `DELETE /api/provider-auth/:provider` and remove the row from the connected list. The provider SHALL thereafter be offered again in the Add-provider picker.

#### Scenario: Sign out from Anthropic
- **WHEN** the user clicks "Sign Out" on the Anthropic row
- **THEN** the UI SHALL remove the credential via API
- **AND** the row SHALL leave the connected list
- **AND** Anthropic SHALL become selectable again in the Add-provider picker

### Requirement: Status refresh on load and after changes
The UI SHALL fetch provider status from `GET /api/provider-auth/status` when the Settings panel mounts and after any login, logout, API key change, or custom-endpoint write. The status SHALL reflect the current state of `auth.json`. Every such refresh SHALL pass through the section's single change-handling path, which SHALL dispatch the credential-change notification exactly once per successful write, whichever control initiated it.

#### Scenario: Custom-endpoint write refreshes the list
- **WHEN** a custom endpoint is added, edited, or removed
- **THEN** the section SHALL refresh and dispatch the credential-change notification once

#### Scenario: Status refresh after login
- **WHEN** the user completes an OAuth login
- **THEN** the UI SHALL re-fetch `/api/provider-auth/status` and update all provider statuses

### Requirement: Device code flow requires explicit user action to open browser
When the device code flow is initiated, the system SHALL NOT automatically open the verification URL in a new browser tab. Instead, the system SHALL display the verification URL as a clickable link and a dedicated "Open Registration Page" button. The user MUST manually click the button to open the URL.

#### Scenario: Device code flow shows button instead of auto-opening
- **WHEN** the user initiates a device code login (e.g., GitHub Copilot)
- **THEN** the device code modal displays the user code and verification URL
- **AND** a "Open Registration Page" button is shown
- **AND** no browser tab is opened automatically

#### Scenario: User clicks button to open registration
- **WHEN** the user clicks the "Open Registration Page" button in the device code modal
- **THEN** the verification URL opens in a new browser tab

### Requirement: Provider section degrades on a failed or malformed status response
The Settings provider section SHALL fail closed when `GET /api/provider-auth/status` does not deliver a JSON array. A non-`ok` HTTP response, a body that is not an array, or a network failure SHALL render an inline error inside the section — the section SHALL NOT throw, and SHALL NOT let an ErrorBoundary replace the surrounding Settings panel.

The section SHALL remain interactive in this state so the operator can still reach the controls that repair credentials.

The list merges two independent sources — the credential status and the custom-endpoint list. Each source SHALL render its own inline error, and a failure of one SHALL NOT hide the rows contributed by the other.

#### Scenario: 500 response renders an inline error, not a white screen
- **WHEN** `GET /api/provider-auth/status` responds `500` with `{"statusCode":500,"error":"Internal Server Error","message":"..."}`
- **THEN** the section SHALL render an inline error message
- **AND** the Settings panel SHALL remain mounted
- **AND** no error SHALL propagate to the ErrorBoundary

#### Scenario: Non-array body does not crash the render
- **WHEN** the status endpoint responds `200` with a JSON object instead of an array
- **THEN** the section SHALL render an inline error and SHALL NOT invoke an array method on the body

#### Scenario: Network failure renders an inline error
- **WHEN** the status fetch rejects
- **THEN** the section SHALL render an inline error and SHALL leave the Settings panel mounted

#### Scenario: A failed status fetch does not hide custom endpoints
- **WHEN** `GET /api/provider-auth/status` fails and `/api/providers` succeeds with one entry
- **THEN** the custom-endpoint row SHALL still render
- **AND** the credential-status error SHALL render inline beside it

#### Scenario: A failed providers fetch does not hide credential rows
- **WHEN** `/api/providers` fails and the credential status succeeds
- **THEN** the credential rows SHALL still render with their own actions

### Requirement: OAuth status poll tolerates transient failures
The auth-code login poll SHALL treat a malformed or non-`ok` status response as a *transient* failure and continue polling, ending the flow with an error message only after a bounded number of consecutive such failures. A single failed poll — a transient `5xx`, or a server restart mid-login — SHALL NOT abort an in-flight login, and a persistent failure SHALL NOT leave the UI reporting "waiting" until the 5-minute timeout.

The poll SHALL NOT invoke an array method on a body that is not an array.

Poll state SHALL live in the providers section and SHALL be keyed per provider, so concurrent flows do not share a timer or a failure counter and one flow's cleanup does not end another's. The poll SHALL read the unfiltered status response rather than the rendered (configured-only) list, or the transition it is waiting for is never observable.

The device-code poll retains its existing behaviour of retrying until expiry without a consecutive-failure bound; that asymmetry with the auth-code poll is preserved deliberately.

#### Scenario: One transient failure does not abort the login
- **GIVEN** an auth-code login is polling for completion
- **WHEN** a single poll returns `500`
- **AND** the next poll returns a normal status array showing the provider authenticated
- **THEN** the flow SHALL complete successfully

#### Scenario: Persistent failure ends the flow with a message
- **WHEN** consecutive polls keep returning a non-`ok` or non-array response up to the bound
- **THEN** the flow SHALL stop and SHALL display an error message
- **AND** it SHALL NOT keep reporting "waiting" until the 5-minute timeout

#### Scenario: Poll never calls an array method on a non-array
- **WHEN** a poll response body is a JSON object
- **THEN** the poll SHALL NOT throw a TypeError

#### Scenario: One flow's failures do not abort another
- **GIVEN** two auth-code flows are polling concurrently
- **WHEN** one of them reaches its consecutive-failure bound and ends
- **THEN** the other SHALL continue polling

#### Scenario: The poll sees a provider become configured
- **GIVEN** the rendered list excludes unconfigured providers
- **WHEN** the provider being polled becomes configured
- **THEN** the poll SHALL observe the transition and complete the flow

### Requirement: Catalogue-unavailable is distinguished from no-credentials

API-key rows come from a bridge catalogue pushed by a connected pi session or, when there is none, from the server's built-in runtime fallback (see `provider-auth-server` "Catalogue availability signal"). The section SHALL read `GET /api/provider-auth/catalogue-ready` and SHALL handle three states:

- **ready** (`ready: true`): no notice.
- **fallback** (`ready: false`, `fallback: true`): the api-key catalogue counts as available. The connected list and the empty state follow the normal rules: only providers that hold a credential are listed, and with none the "nothing configured" empty state renders. The api-key portion's HelpTip SHALL state that the Add-provider picker offers pi's built-in providers and that providers added by extensions, plus environment-variable hints, appear once a pi session is running. No notice SHALL render for this state: no info-tone notice and no warning (`plugin-settings-consistency` "Settings pages show no info-tone notices").
- **unavailable** (`ready: false`, `fallback` false or absent): the section SHALL NOT report that nothing is configured. It SHALL render a warning notice scoped to the api-key portion of the list, stating that the API-key provider list is unavailable and MAY be out of date. Every row whose source does not depend on the catalogue SHALL still render.

A response without the `fallback` field (an older server) SHALL be treated as the unavailable state when `ready` is `false`.

No notice SHALL replace the list. The Add-provider control SHALL remain rendered beside it, because it is the only path to adding a credential and these states are precisely when an operator is likely to need it.

#### Scenario: No catalogue with stored keys
- **WHEN** the catalogue-availability signal reports `{ ready: false, fallback: false }` and `auth.json` holds API keys
- **THEN** the section SHALL NOT render the "nothing configured" empty state
- **AND** SHALL render the unavailable warning notice

#### Scenario: Fallback catalogue on first run
- **WHEN** the signal reports `{ ready: false, fallback: true }`
- **AND** no provider holds a credential
- **THEN** the section SHALL render the "nothing configured" empty state and no fallback notice; the api-key portion's HelpTip SHALL carry the fallback explanation
- **AND** SHALL NOT render the unavailable warning
- **AND** the Add-provider picker SHALL offer the api-key providers from the status response (for example `deepseek`)

#### Scenario: Older server without the fallback field
- **WHEN** the signal reports `{ ready: false }` with no `fallback` field
- **THEN** the section SHALL render the unavailable warning notice

#### Scenario: Add control remains available while the catalogue is unavailable
- **WHEN** the catalogue is unavailable or served from the fallback
- **THEN** the Add-provider control SHALL still render
- **AND** the picker SHALL still offer the Custom endpoint entry

#### Scenario: No catalogue with an OAuth credential
- **WHEN** the catalogue is unavailable and an OAuth provider is connected
- **THEN** its Subscription row SHALL still render
- **AND** the notice SHALL be scoped beside the list, not substituted for it

### Requirement: Rows are identified by source, not by id alone

A provider id can be present both as an authentication row and as an entry in `providers.json`. The section SHALL identify rows by the pair (source, id) and SHALL render both, each labelled by its own kind, rather than collapsing or dropping one. The custom-endpoint row SHALL be labelled by its `providers.json` name.

#### Scenario: Same id from both sources
- **WHEN** `anthropic` holds an OAuth credential and `providers.json` also has an entry named `anthropic`
- **THEN** the section SHALL render a Subscription row and a Custom endpoint row
- **AND** neither SHALL replace the other

### Requirement: Prompt-driven sign-in steps

The sign-in pane SHALL render whatever step the flow status reports, in addition to any authorization link already shown (with its instructions) and any info links:

- `manual_code` and `text` — a single text field labelled with the prompt's `message`, using its `placeholder`, and a Continue action that posts the value to `POST /api/provider-auth/flow/:flowId/input`. Continue SHALL be disabled while the field is empty unless the prompt is optional. The field SHALL be cleared after submit and SHALL NOT be re-populated from any later status read.
- `secret` — the same as `text`, but a password field with autocomplete off.
- `select` — the prompt's `message` and one action per option (label, optional description); choosing one posts the option `id` to the input endpoint.
- `device_code` — the device-code pane (see "Device code login flow").

A step that asks the user something SHALL NOT show a waiting spinner or "Waiting for authorization…". A spinner with one status line SHALL be shown only while the flow waits on something outside the dialog: the browser sign-in, a device code, or a progress message the login reported. A progress message SHALL be shown as that status line; an info message SHALL be shown without a spinner. A pane SHALL also offer a Cancel action next to the step's action that calls `DELETE /api/provider-auth/flow/:flowId`, stops polling, and returns the dialog to the picker. See mock `2026-12-11-package-provider-inputs` frames 9-11.

#### Scenario: Codex login-method choice
- **WHEN** an OpenAI Codex flow reports `pending: { kind: "select", options: [browser, device-code] }`
- **THEN** the pane SHALL show both options; choosing device-code SHALL subsequently render the device-code pane for the same flow

#### Scenario: Paste field submit
- **WHEN** the user pastes a redirect URL into the `manual_code` field and submits
- **THEN** the UI SHALL post it once, clear the field, and continue polling the same `flowId`

#### Scenario: Cancel mid-flow
- **WHEN** the user cancels a pending auth-code sign-in
- **THEN** the UI SHALL call the flow's cancel endpoint, stop polling, and return to the picker without listing the provider as connected

#### Scenario: Start failure is shown in the pane
- **WHEN** `POST /api/provider-auth/start` returns HTTP 500 or 504
- **THEN** the pane SHALL display the response's `error` and a "Try Again" button without starting a poll

#### Scenario: Secret prompt is a password field
- **WHEN** a flow reports `pending: { kind: "secret", message: "Enter API key" }`
- **THEN** the pane SHALL show a password field labelled "Enter API key" with autocomplete off

#### Scenario: A question shows no spinner
- **WHEN** a flow reports `pending: { kind: "secret", message: "API key" }` and no progress message
- **THEN** the pane SHALL show the field, Continue and Cancel, and SHALL NOT show a spinner or "Waiting for authorization…"

#### Scenario: Browser step waits with one status line
- **WHEN** a flow reports an `authUrl` and no pending prompt
- **THEN** the pane SHALL show the sign-in link action and one status line with a spinner saying it waits for the browser

#### Scenario: Progress is shown
- **WHEN** a flow reports the progress message "Checking the organisation…" and no pending prompt
- **THEN** the pane SHALL show "Checking the organisation…" as its status line with a spinner

#### Scenario: Info message has no spinner
- **WHEN** a flow reports an info message with links and no pending prompt
- **THEN** the pane SHALL show the message and links without a spinner

#### Scenario: Optional prompt can be left empty
- **WHEN** a flow reports an optional text prompt
- **THEN** Continue SHALL be enabled with the field empty, the pane SHALL show the hint "Optional. Leave empty to skip.", and Continue SHALL post an empty value

#### Scenario: Built-in sign-in gets the same steps
- **WHEN** an Anthropic sign-in reports a `manual_code` prompt
- **THEN** the pane SHALL show the paste field with Continue and Cancel and no spinner

### Requirement: Permanent-key OAuth credentials show no expiry

When a connected OAuth row carries `expires: null`, the UI SHALL NOT render an expiry countdown or "expired" state for that row; it SHALL present the row as connected with no expiry information.

#### Scenario: OpenRouter connected row
- **WHEN** the status response lists `openrouter` with `authenticated: true` and `expires: null`
- **THEN** the row SHALL show as connected and SHALL NOT display an expiry or "expired" label

### Requirement: Environment rows name pi's auth mechanism

An Environment-badged row with no `envVar` SHALL show the row's `authLabel` as its mechanism when present, and SHALL fall back to the generic ambient mechanism text only when `authLabel` is absent.

#### Scenario: Federation row names federation
- **WHEN** the `anthropic-api` status row reports `configured: true`, `source: "environment"`, `authLabel: "workload identity federation"` and no `envVar`
- **THEN** the row SHALL carry the **Environment** badge and the text "workload identity federation"
- **AND** SHALL NOT show "application default credentials"

### Requirement: OAuth rows distinguish subscription from account sign-in

This refines the Subscription badge of "Provider authentication section in Settings". An OAuth row SHALL carry the **Subscription** badge when its status row reports `subscription: true`, and an **Account** badge otherwise. The badge's status and actions (relative expiry, Sign out) are unchanged. A client SHALL treat a missing `subscription` field (older server) as `true`, so existing rows keep their badge.

#### Scenario: Subscription-backed provider
- **WHEN** the `anthropic` OAuth row reports `subscription: true`
- **THEN** its badge text SHALL be "Subscription"

#### Scenario: Non-subscription OAuth sign-in
- **WHEN** the `openrouter` OAuth row reports `subscription: false`
- **THEN** its badge text SHALL be "Account" and the Sign out action SHALL remain

#### Scenario: Older server
- **WHEN** an OAuth row carries no `subscription` field
- **THEN** its badge text SHALL be "Subscription"

### Requirement: Radius sign-in uses the generic panes

The Add-provider picker SHALL offer Radius under the same rules as every other OAuth provider (unconfigured and not cross-type suppressed) when the server's OAuth registry lists `radius`, and SHALL NOT offer a Radius OAuth entry otherwise. Radius sign-in SHALL be driven entirely by the generic sign-in panes ("Prompt-driven sign-in steps", "Device code login flow"); the client SHALL contain no Radius-specific sign-in pane or option filtering. Its server `flowType` hint is `auth_code` (like `openai-codex`, whose first step is also a method `select`), so the auth-code pane opens first and then renders the `select`. Its connected row SHALL carry the **Account** badge (pi reports `subscription: false`).

#### Scenario: Radius login-method choice
- **WHEN** the user picks Radius and the flow reports `pending: { kind: "select", options: [browser, device-code] }`
- **THEN** the pane SHALL show both options with pi's labels; choosing device-code SHALL render the device-code pane for the same flow

#### Scenario: Radius row badge
- **WHEN** the `radius` OAuth row reports `configured: true` and `subscription: false`
- **THEN** the row SHALL carry the "Account" badge and a Sign out action

#### Scenario: Radius hidden by a models.json override
- **WHEN** the server's registry omits `radius` (a `models.json` override is present)
- **THEN** the Add-provider picker SHALL NOT list a Radius OAuth entry

### Requirement: Post-sign-in Radius MCP offer

When a Radius sign-in flow completes, the providers section SHALL read `GET /api/provider-auth/radius/mcp`. When it reports `configured: false`, the section SHALL show an inline, dismissible offer (not a modal, and not inside the closed Add-provider dialog) asking whether to configure the Radius MCP server in the reported `mcp.json` path, naming the entry name it will write. Accepting SHALL call `POST /api/provider-auth/radius/mcp` once and show the outcome inline: success stating how many sessions were reloaded (the reported `reloaded` count) and, when non-zero, how many will reload once idle (the reported `deferred` count), or, on refusal, the translation of `err.<code>` for the response's domain-prefixed `code` (e.g. `err.provider_auth.radius_mcp_no_credential`; `write_refused` interpolates `vars.reason`), with keys present in every shipped locale, falling back to the server's `error` text for an unknown code. Declining or dismissing SHALL write nothing. The offer SHALL NOT appear when the read reports `configured: true`, when the read fails, or after any non-Radius sign-in. The offer SHALL be keyboard-operable and its accept/decline actions SHALL carry accessible names.

#### Scenario: Offer after first Radius sign-in
- **WHEN** a Radius flow completes and `GET /api/provider-auth/radius/mcp` reports `{ configured: false, name: "radius", path }`
- **THEN** the section SHALL show the offer naming `path` and `radius`

#### Scenario: Accepting configures and reports reload
- **WHEN** the user accepts the offer and the server answers `{ configured: true, written: true, reloaded: 3 }`
- **THEN** the section SHALL post exactly once and show a success message mentioning 3 reloaded sessions, and the offer SHALL disappear

#### Scenario: Accepting while a session is busy
- **WHEN** the user accepts the offer and the server answers `{ configured: true, written: true, reloaded: 2, deferred: 1 }`
- **THEN** the success message SHALL mention 2 reloaded sessions and 1 session that reloads once idle

#### Scenario: Declining writes nothing
- **WHEN** the user declines the offer
- **THEN** no `POST /api/provider-auth/radius/mcp` SHALL be sent and the offer SHALL disappear

#### Scenario: Already configured shows no offer
- **WHEN** a Radius flow completes and the read reports `configured: true`
- **THEN** no offer SHALL be shown

#### Scenario: Refusal is shown inline
- **WHEN** the user accepts and the server answers 409 with `{ code: "provider_auth.radius_mcp_write_refused", vars: { reason: "unparseable" }, error }`
- **THEN** the section SHALL show the translated `err.provider_auth.radius_mcp_write_refused` message inline and SHALL NOT claim success

#### Scenario: Non-Radius sign-in shows no offer
- **WHEN** an Anthropic sign-in flow completes
- **THEN** the section SHALL NOT read the Radius MCP endpoint and SHALL show no offer

### Requirement: Providers page names the Azure provider rename

When `GET /api/provider-auth/legacy-provider-ids` returns a non-empty `legacyProviderIds`, the provider authentication section SHALL show one notice above the provider rows. The notice SHALL state that pi now calls the provider `azure`, list each location where the old id `azure-openai-responses` was found, state pi's consequence (such sessions fall back to another model and do not reuse their prompt cache), and give pi's fix (rename the key or id to `azure`, or sign in again with `/login`). It SHALL use the warning style with a text label, not colour alone, and SHALL disappear after a refresh that returns an empty list. An older server without the route, or a malformed body, SHALL show no notice.

#### Scenario: Notice lists locations
- **WHEN** `legacyProviderIds` reports the old id in `auth.json` and `settings.json:defaultProvider`
- **THEN** the section SHALL show the rename notice naming both locations

#### Scenario: No notice when nothing is legacy
- **WHEN** `legacyProviderIds` is empty or absent
- **THEN** no rename notice SHALL be shown

### Requirement: Every connected row opens the provider dialog
Every row in the connected list SHALL offer **Edit**, whatever its kind: subscription, device-code or account
sign-in, API key, environment variable, host credentials, key command, custom endpoint, Radius. Edit SHALL open
the provider dialog titled `Edit <provider name>`. Its main pane SHALL show what the row's kind offers today:
for an OAuth sign-in the signed-in account, expiry when known, **Sign in again** and **Sign out**; for an
environment credential the variable or mechanism it comes from; for an API-key provider the settings form. The
footer SHALL hold **Cancel** and **Save**. **Save** SHALL be disabled until a main-pane field or the Advanced draft
changed. For a kind with nothing to edit in the main pane (OAuth sign-in, environment variable, host credentials,
key command, Radius), Save SHALL write only the Advanced changes. The row's existing Sign out / Remove controls
SHALL stay on the row.

#### Scenario: Subscription row opens the dialog
- **WHEN** the user activates Edit on the Anthropic (Claude Pro/Max) row
- **THEN** the dialog `Edit Anthropic (Claude Pro/Max)` SHALL show the signed-in subscription, Sign in again and Sign out

#### Scenario: Environment row opens the dialog
- **WHEN** the user activates Edit on Groq sourced from `GROQ_API_KEY`
- **THEN** the dialog SHALL name `GROQ_API_KEY` as the key's source

#### Scenario: Sign in again outlives the dialog
- **WHEN** the user starts Sign in again from the Edit dialog of an OAuth row and closes the dialog
- **THEN** the flow SHALL continue, owned by the providers section as an Add-provider flow is

#### Scenario: Save waits for a change
- **WHEN** the user opens Edit on any row and changes nothing
- **THEN** Save SHALL be disabled

#### Scenario: Subscription row saves only Advanced
- **WHEN** the user adds a header under Advanced → Endpoint in `Edit Anthropic (Claude Pro/Max)` and saves
- **THEN** the only write SHALL be `PUT /api/provider-overrides/anthropic`, and no credential write SHALL be made

#### Scenario: Custom endpoint row opens the dialog
- **WHEN** the user activates Edit on a custom endpoint row
- **THEN** the dialog SHALL show its Base URL and API key, and Save SHALL write through `PATCH /api/providers/:name`

### Requirement: Package providers have their own section
The Providers page SHALL list every package provider (origin `package` or `session`) in a "From packages" section below "Connected", whether or not it is set up. Each row SHALL show the provider name, a status pill and one meta line: for origin `package` the package source, key source and when the global load finished; for origin `session` the folder it was reported from. A set-up provider's pill SHALL show its model count and the row SHALL offer Edit. A provider that is not set up SHALL show a "Not set up" pill and a meta line saying what it needs (its unset variables and/or its sign-in), and SHALL NOT show a model count. It SHALL offer a **Needs setup** button when it has a way to be set up in the dashboard: a global entry with at least one auth method, or a session entry (Add key). A global entry with no method SHALL instead say which variables to set on the dashboard host. A row with a warning SHALL keep showing its warning ("Package row warnings") and SHALL offer neither Needs setup nor Edit. The section SHALL update when the server broadcasts `package_providers_changed`. See mock `2026-12-11-package-provider-inputs` frame 5.

#### Scenario: Environment-keyed package provider
- **GIVEN** the global load registered `acme-llm` from `npm:@acme/pi-provider` with key `$ACME_API_KEY`, `ACME_API_KEY` is set and the provider has 12 models
- **WHEN** the user opens Settings ▸ Providers
- **THEN** "From packages" SHALL show an `acme-llm` row with "12 models", Edit, and a meta line naming the package, `ACME_API_KEY` and the load time

#### Scenario: Provider reported by a folder's session
- **GIVEN** a live session in folder A reported provider `a-llm`
- **WHEN** the user opens Settings ▸ Providers
- **THEN** "From packages" SHALL show an `a-llm` row whose meta line names folder A

#### Scenario: Unset provider asks for setup
- **GIVEN** a package registered `acme-llm` with key `$ACME_API_KEY` and an OAuth sign-in, `ACME_API_KEY` is unset and nothing is stored
- **WHEN** the user opens Settings ▸ Providers
- **THEN** the `acme-llm` row SHALL show "Not set up", a meta line naming `ACME_API_KEY` or sign-in, and a Needs setup button, and no model count

#### Scenario: No method means host setup
- **GIVEN** a native package provider whose API-key auth has no login and whose check fails, with no OAuth
- **WHEN** the user opens Settings ▸ Providers
- **THEN** its row SHALL show "Not set up", name the variables to set on the dashboard host, and offer no Needs setup

#### Scenario: Warning row offers no setup
- **GIVEN** a package registration carries `name_taken`
- **WHEN** the user opens Settings ▸ Providers
- **THEN** its row SHALL show the warning and offer neither Needs setup nor Edit

#### Scenario: Setting up turns the row ready
- **GIVEN** the `acme-llm` row shows "Not set up"
- **WHEN** a key is saved for `acme-llm` from the provider dialog
- **THEN** the section SHALL re-read the list and the row SHALL show its model count and Edit

### Requirement: The From packages section shows the load state
While the global load state is `loading`, the section SHALL say package providers are loading. When it is `failed`, or `ready` with failed, timed-out or skipped packages, the section SHALL list each such package with its reason, below the rows that did load.

#### Scenario: Load still running
- **WHEN** the user opens Settings ▸ Providers while the load state is `loading`
- **THEN** the "From packages" section SHALL say that package providers are loading

#### Scenario: One package failed
- **GIVEN** the load state is `ready` and package `npm:@other/pi-provider` failed with an error
- **WHEN** the user opens Settings ▸ Providers
- **THEN** the section SHALL show the loaded rows and name `npm:@other/pi-provider` with its error

### Requirement: A package provider without a key can be given one
A global package provider SHALL be set up and edited in the provider dialog built-in providers use (see `provider-add-flow`): Needs setup opens the Add dialog for that provider; Edit on a set-up row opens the Edit dialog. Each auth method the provider offers SHALL be one row of the dialog, whatever key the package registered. A method SHALL run in the dashboard with the same panes as built-in sign-in (key pane, links, device codes, text, secret and select prompts, pasted codes, progress, Cancel). Success SHALL store the credential and refresh the provider's models. The dialog SHALL NOT tell the user to run `/login`. A session-reported provider keeps Add key (`PUT /api/provider-auth/api-key`) and its `/login <name>` hint.

#### Scenario: Add a key to a keyless package provider
- **GIVEN** a package registered `acme-llm` with key `$ACME_API_KEY`, the variable is unset, and `auth.json` has no `acme-llm` entry
- **WHEN** the user activates Needs setup, chooses "Acme LLM (API key)" and enters a key
- **THEN** the key field SHALL be a password field
- **AND** the key SHALL be stored under `acme-llm` and the `acme-llm/*` models SHALL be listed by `/api/models`

#### Scenario: Package with a sign-in method
- **GIVEN** a package registered `acme-llm` with an OAuth sign-in named "Acme" and no credential is stored
- **WHEN** the user activates Needs setup
- **THEN** the dialog SHALL offer the sign-in row and SHALL NOT mention `/login`

#### Scenario: Multi-step sign-in completes from Details
- **GIVEN** `acme-llm`'s sign-in asks to choose a method, then asks for a server address and a code
- **WHEN** the user chooses the sign-in row, chooses, and answers both prompts
- **THEN** the credential SHALL be stored under `acme-llm` and its row SHALL show it set up

#### Scenario: Cancel stores nothing
- **GIVEN** a package sign-in waiting on a prompt
- **WHEN** the user activates Cancel
- **THEN** no credential SHALL be stored and the row SHALL still show Needs setup

#### Scenario: Session provider keeps Add key
- **GIVEN** a live session in folder A reported `a-llm` with no key and no stored credential
- **WHEN** the user activates Needs setup on the `a-llm` row
- **THEN** it SHALL open the API-key pane, saving through `PUT /api/provider-auth/api-key`, and SHALL show no sign-in rows

#### Scenario: Other credential type must be removed first
- **GIVEN** `auth.json` holds an API key for `acme-llm`, which also offers "Sign in with Acme"
- **WHEN** the user opens the dialog for `acme-llm`
- **THEN** the sign-in row SHALL be unavailable with a note to remove the stored key first, and Remove key SHALL be offered

#### Scenario: Key source reads not set
- **GIVEN** a package registered `acme-llm` with key `$ACME_API_KEY` and the variable is unset
- **WHEN** the user opens the API-key pane of `acme-llm`
- **THEN** the pane SHALL name `ACME_API_KEY` as not set

### Requirement: Global package rows refresh their models
A row with origin `package`, no warning and set up SHALL offer Refresh models (a row that is not set up offers Needs setup instead), which requests a refresh of the global load. The row SHALL state the outcome the way other provider rows do: a refreshing pill while it runs; then the model-count pill with the new count and no further message; or a failed pill with the error inline while the previous models stay listed. Rows with origin `session` SHALL NOT offer Refresh models. See mock frames 3 and 4.

#### Scenario: Refresh adds models
- **GIVEN** the package's backend now offers `model-x` and `model-y` in addition to its previous models
- **WHEN** the user activates Refresh models on the `acme-llm` row
- **THEN** the row SHALL show "Refreshing" and then its model-count pill SHALL show the new count, with no message naming the new models

#### Scenario: Refresh fails
- **GIVEN** the package now throws while loading because its backend answers 401
- **WHEN** the user activates Refresh models
- **THEN** the row SHALL show the error inline and keep its previous model count

#### Scenario: Not set up row offers no refresh
- **GIVEN** the `acme-llm` row shows "Not set up"
- **WHEN** the user looks at the row
- **THEN** it SHALL offer Needs setup and SHALL NOT offer Refresh models

### Requirement: Package row warnings
When the server reports a package provider with `name_taken`, its row SHALL say which provider owns the name (built-in, `models.json`, saved endpoint or another package), that the dashboard keeps using the owner, and SHALL point to the owner's row when it is in "Connected". When it reports `command_value`, the row SHALL say the dashboard does not run commands for package providers, so sessions can use the provider but the dashboard cannot. See mock frame 7.

#### Scenario: Name taken by a saved endpoint
- **GIVEN** the server reports package provider `acme-llm` with `name_taken` by a saved endpoint `acme-llm`
- **WHEN** the user opens Settings ▸ Providers
- **THEN** the package row SHALL carry a warning naming the saved endpoint and stating that the dashboard uses it

#### Scenario: Command key
- **GIVEN** the server reports package provider `acme-llm` with `command_value`
- **WHEN** the user opens Settings ▸ Providers
- **THEN** the package row SHALL say that sessions can use it but the dashboard does not run its key command

### Requirement: Package operation result names the providers it changed
When the client receives `package_providers_changed` covering a package operation it started, the operation's result SHALL say which providers the package added or removed, with their model counts, and offer "Open Providers". An operation whose run changed no provider SHALL NOT mention providers. See mock frame 5.

#### Scenario: Install adds a provider
- **WHEN** installing `@acme/pi-provider` completes and `package_providers_changed` for that operation names `acme-llm` added with 12 models
- **THEN** the result SHALL say the package added `acme-llm` with 12 models and offer "Open Providers"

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

### Requirement: Package provider JSON
The provider dialog of a global package provider SHALL offer a JSON view with two panes, both using the dialog's JSON pane: the provider's registration (`GET /api/package-providers/:id/registration`), read-only, with the note that the package sets it; and the saved credential (`GET /api/package-providers/:id/credential`). The credential pane SHALL show the stored key and every variable value as the mask marker, never a secret; a masked value left unchanged SHALL keep the stored value. For an API-key credential the pane SHALL be editable (`{ "type": "api_key", "key", "env" }`) and saving SHALL use the package credential write with the same checks as the key pane: a variable removed from the JSON SHALL be removed, a masked value kept, a changed value set, and a removed key removed (refused while variables remain for an API-key method pi built); for an OAuth credential it SHALL show only the type and the variables, and only the variables SHALL be editable. See mock `2026-12-11-package-provider-inputs` frame 8.

#### Scenario: Registration is shown read-only
- **GIVEN** `acme-llm` registered key `$ACME_API_KEY`, headers `X-Acme-Team: $ACME_TEAM` and `X-Client: pi`, an OAuth login and a `refreshModels`
- **WHEN** the user opens JSON for `acme-llm`
- **THEN** the registration pane SHALL show `"apiKey": "$ACME_API_KEY"` and `"X-Acme-Team": "$ACME_TEAM"`, a masked `X-Client` value, the functions by name only, and no Save

#### Scenario: Credential is edited as JSON
- **GIVEN** `auth.json` holds `{ "type": "api_key", "key": "k1", "env": { "ACME_TEAM": "a" } }` for `acme-llm`
- **WHEN** the user opens JSON, replaces the masked `ACME_TEAM` value with `b`, leaves the masked key unchanged and saves
- **THEN** `auth.json` SHALL hold key `k1` and `env.ACME_TEAM` = `b`
- **AND** the pane SHALL never have shown `k1` or `a`

#### Scenario: Variables without a key are refused
- **GIVEN** `auth.json` has no `acme-llm` entry
- **WHEN** the user saves `{ "type": "api_key", "env": { "ACME_TEAM": "a" } }` in the credential pane
- **THEN** nothing SHALL be written and the pane SHALL say the key is required with variables

#### Scenario: Removing the key with variables in the JSON is refused
- **GIVEN** `auth.json` holds key `k1` and `env.ACME_TEAM` for `acme-llm`, whose API-key method pi built
- **WHEN** the user deletes the `key` line in the credential pane and saves
- **THEN** nothing SHALL be written and the pane SHALL say the key is required with variables

#### Scenario: Invalid JSON is not saved
- **WHEN** the user saves text that is not valid JSON in the credential pane
- **THEN** nothing SHALL be written and the pane SHALL show the parse error

#### Scenario: OAuth credential shows no token
- **GIVEN** `auth.json` holds an OAuth credential for `oauth-llm`
- **WHEN** the user opens JSON for `oauth-llm`
- **THEN** the credential pane SHALL show `"type": "oauth"` and its variables, and no access or refresh token

### Requirement: The API-key pane of a package provider collects its variables
The API-key pane of a package provider whose API-key method collects a key SHALL show the key field and offer every input variable the registration references (other than the key's own variable) as a variable to set, pre-listed in the pane's variables area; a variable whose name the dashboard reserves SHALL be shown as not settable here, with the reason. In the Add / Needs-setup pane the variables area SHALL stay inline, as it is today. In the provider dialog opened by Edit, the variables area SHALL be the **Variables** pane reached from the dialog's single Advanced section, listed above **View as JSON** where that row is offered (a session-reported package's Advanced holds Variables only), and the main pane SHALL NOT show a second Advanced section; the dialog SHALL never show more than one section labelled Advanced, it SHALL start collapsed, and the Variables row meta SHALL follow `provider-overrides` (`none`, `<N> set`, `check`). Variables SHALL be saved with the key in one package credential write. The pane SHALL say that variables are saved only together with a key, because a stored credential replaces the host's key variable. When the key's variable is set in the server's environment, the pane SHALL say so. A set-up provider whose only method is a sign-in SHALL offer its referenced variables in its Edit dialog under Advanced → Variables, saved onto its stored credential. See mock `2026-12-11-package-provider-inputs` frames 6-7 and mock `2026-12-14-provider-single-advanced`.

#### Scenario: Referenced variables are pre-listed
- **GIVEN** `acme-llm` references `$ACME_API_KEY` in its key and `$ACME_TEAM`, `${ACME_TIER}` in headers
- **WHEN** the user opens the API-key pane of `acme-llm`
- **THEN** the pane SHALL show the key field and offer `ACME_TEAM` and `ACME_TIER` as variables

#### Scenario: Key and variables saved together
- **WHEN** the user enters key `k1` and `ACME_TEAM=platform` and saves
- **THEN** `auth.json` SHALL hold `{ "type": "api_key", "key": "k1", "env": { "ACME_TEAM": "platform" } }` under `acme-llm`

#### Scenario: Variables alone cannot be saved
- **WHEN** the user enters `ACME_TEAM=platform` without a key and no key is stored
- **THEN** Save SHALL be unavailable and the pane SHALL say the key is required with variables

#### Scenario: Host key is named
- **GIVEN** `ACME_API_KEY` is set in the server's environment
- **WHEN** the user opens the API-key pane of `acme-llm`
- **THEN** the pane SHALL say that pi reads `ACME_API_KEY` from the environment

#### Scenario: Reserved variable is not settable
- **GIVEN** a registration references `$NODE_EXTRA_CA_CERTS` in a header
- **WHEN** the user opens its API-key pane
- **THEN** `NODE_EXTRA_CA_CERTS` SHALL be shown as reserved and not offered for input

#### Scenario: Variables for a sign-in-only provider
- **GIVEN** `oauth-llm` offers only a sign-in, is signed in, and its headers reference `$OAUTH_TEAM`
- **WHEN** the user opens Edit on `oauth-llm`, opens Advanced → Variables, sets `OAUTH_TEAM=t` and saves
- **THEN** the stored OAuth credential SHALL gain `env.OAUTH_TEAM = "t"`

#### Scenario: Package Edit dialog has one Advanced
- **GIVEN** `acme-llm` is set up with an API key and references `$ACME_TEAM`
- **WHEN** the user opens Edit on `acme-llm`
- **THEN** the dialog SHALL show exactly one section labelled Advanced, holding **Variables** then **View as JSON**

#### Scenario: Pre-listed blank variables are not counted
- **GIVEN** `acme-llm` is set up with a key, references `$ACME_TEAM` and `$ACME_TIER`, and stores neither
- **WHEN** the user opens Advanced in its Edit dialog
- **THEN** the Variables row meta SHALL read `none`

#### Scenario: Session-reported package holds Variables only
- **GIVEN** a session-reported package provider with a stored key
- **WHEN** the user opens Edit and then Advanced
- **THEN** Advanced SHALL hold **Variables** and no other row

#### Scenario: Saved-together note points at Variables
- **WHEN** the user opens Edit on a set-up `acme-llm` with an API key
- **THEN** the main pane note SHALL say the key and the variables under Advanced → Variables are saved together, not "below"
