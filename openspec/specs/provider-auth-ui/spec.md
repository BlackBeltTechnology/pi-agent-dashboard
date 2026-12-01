## Purpose

Provider Authentication settings UI: OAuth login rows, API-key rows, device-code flow, and detection of catalogue OAuth providers that lack a dashboard handler.

## Requirements

### Requirement: Provider authentication section in Settings
The Settings panel SHALL include a provider section that lists **only providers that hold a credential**, in one list. It SHALL NOT render the provider catalogue. Each row SHALL name the provider, carry a badge naming the credential's kind, show that kind's status, and offer that kind's actions:

| Badge | Row source | Status shown | Actions |
|---|---|---|---|
| Subscription | OAuth credential (`auth_code` / `device_code`) | relative expiry when known | Sign out |
| API key | stored api-key credential | masked key | Edit · Remove |
| Environment | `ambient`, or a credential whose source is the environment | the environment variable's name, or the ambient mechanism when no variable name is known | none (not removable from the dashboard) |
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

#### Scenario: Render API key provider with saved key
- **WHEN** `openrouter` is configured by a stored API key
- **THEN** its row SHALL carry an **API key** badge, a masked key, and Edit and Remove actions

#### Scenario: Render an Environment row
- **WHEN** `openai` is configured only by `OPENAI_API_KEY` in the environment
- **THEN** its row SHALL carry an **Environment** badge naming `OPENAI_API_KEY`
- **AND** SHALL NOT offer a Remove action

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
- **fallback** (`ready: false`, `fallback: true`): the api-key catalogue counts as available. The connected list and the empty state follow the normal rules: only providers that hold a credential are listed, and with none the "nothing configured" empty state renders. The section SHALL add an informational notice, scoped to the api-key portion, stating that the Add-provider picker offers pi's built-in providers and that providers added by extensions, plus environment-variable hints, appear once a pi session is running. The notice SHALL NOT use the warning severity.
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
- **THEN** the section SHALL render the "nothing configured" empty state and the informational fallback notice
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

The sign-in pane SHALL render whatever step the flow status reports, in addition to any authorization link already shown:

- `manual_code` and `text` — a single text field labelled with the prompt's `message`, using its `placeholder`, and a Submit action that posts the value to `POST /api/provider-auth/flow/:flowId/input`. The field SHALL be cleared after submit and SHALL NOT be re-populated from any later status read.
- `select` — the prompt's `message` and one action per option (label, optional description); choosing one posts the option `id` to the input endpoint.
- `device_code` — the device-code pane (see "Device code login flow").

A pane SHALL also offer a Cancel action that calls `DELETE /api/provider-auth/flow/:flowId`, stops polling, and returns the dialog to the picker.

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

When a Radius sign-in flow completes, the providers section SHALL read `GET /api/provider-auth/radius/mcp`. When it reports `configured: false`, the section SHALL show an inline, dismissible offer (not a modal, and not inside the closed Add-provider dialog) asking whether to configure the Radius MCP server in the reported `mcp.json` path, naming the entry name it will write. Accepting SHALL call `POST /api/provider-auth/radius/mcp` once and show the outcome inline: success stating how many sessions were reloaded (the reported `reloaded` count), or, on refusal, the translation of `err.<code>` for the response's domain-prefixed `code` (e.g. `err.provider_auth.radius_mcp_no_credential`; `write_refused` interpolates `vars.reason`), with keys present in every shipped locale, falling back to the server's `error` text for an unknown code. Declining or dismissing SHALL write nothing. The offer SHALL NOT appear when the read reports `configured: true`, when the read fails, or after any non-Radius sign-in. The offer SHALL be keyboard-operable and its accept/decline actions SHALL carry accessible names.

#### Scenario: Offer after first Radius sign-in
- **WHEN** a Radius flow completes and `GET /api/provider-auth/radius/mcp` reports `{ configured: false, name: "radius", path }`
- **THEN** the section SHALL show the offer naming `path` and `radius`

#### Scenario: Accepting configures and reports reload
- **WHEN** the user accepts the offer and the server answers `{ configured: true, written: true, reloaded: 3 }`
- **THEN** the section SHALL post exactly once and show a success message mentioning 3 reloaded sessions, and the offer SHALL disappear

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
