## MODIFIED Requirements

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

## REMOVED Requirements

### Requirement: Package rows open read-only Details
**Reason**: Replaced. A package provider is set up and edited in the provider dialog built-in providers use (Needs setup / Edit), with its registration shown read-only in the JSON pane.
**Migration**: The Details dialog's facts move to the dialog: the package, endpoint, API and key source to the API-key pane and the JSON pane; Sign out / Remove key to the Edit dialog's existing actions.

## ADDED Requirements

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
The API-key pane of a package provider whose API-key method collects a key SHALL show the key field and offer every input variable the registration references (other than the key's own variable) as a variable to set, pre-listed in the pane's variables area; a variable whose name the dashboard reserves SHALL be shown as not settable here, with the reason. Variables SHALL be saved with the key in one package credential write. The pane SHALL say that variables are saved only together with a key, because a stored credential replaces the host's key variable. When the key's variable is set in the server's environment, the pane SHALL say so. A set-up provider whose only method is a sign-in SHALL offer its referenced variables in its Edit dialog, saved onto its stored credential. See mock `2026-12-11-package-provider-inputs` frames 6-7.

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
- **WHEN** the user opens Edit on `oauth-llm`, sets `OAUTH_TEAM=t` and saves
- **THEN** the stored OAuth credential SHALL gain `env.OAUTH_TEAM = "t"`
