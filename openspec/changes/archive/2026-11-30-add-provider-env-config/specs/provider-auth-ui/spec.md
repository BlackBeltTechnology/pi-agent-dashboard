## MODIFIED Requirements

### Requirement: API key entry
Key entry SHALL occur in exactly two places: the Add-provider dialog for a provider that holds no credential, and the Edit state of an existing API-key row. The section SHALL NOT render a persistent key input on a row. Both places SHALL also offer the settings form, host-filled values and Advanced variables specified by the `provider-env-config` capability. The key input SHALL be shown only when the chosen sign-in method uses a key. On confirm the UI SHALL call `PUT /api/provider-auth/api-key` with the provider name, the key when one was entered, and an `env` patch naming only the variables the user set or removed, and SHALL render the stored key masked thereafter. A refusal from the server SHALL be rendered inline with the server's message, and SHALL NOT be reported as a success.

#### Scenario: Save new API key
- **WHEN** the user enters "sk-..." for OpenAI in the Add-provider dialog and confirms
- **THEN** the UI SHALL call the API and the provider SHALL appear in the connected list with a masked key

#### Scenario: Edit an existing key from its row
- **WHEN** the user activates Edit on an API-key row and submits a new key
- **THEN** the UI SHALL call the API and re-render the row with the new key masked
- **AND** the request SHALL NOT include `env` unless a setting was changed

#### Scenario: No key input on a row at rest
- **WHEN** the connected list renders
- **THEN** no row SHALL present a key text input until Edit is activated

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
