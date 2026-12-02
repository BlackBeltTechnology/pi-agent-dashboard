## MODIFIED Requirements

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

## ADDED Requirements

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
