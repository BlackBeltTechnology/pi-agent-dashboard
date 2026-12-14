## MODIFIED Requirements

### Requirement: Add another provider
For a connected built-in provider whose sign-in is an API key and nothing else (a stored key, a key from an
environment variable, or a key command, with no other credential variable such as a resource name, project or
profile), the provider dialog's Advanced section SHALL offer the row **Add another <provider name>** below its
other rows (Endpoint, Models, Variables when the method takes variables, Edit as JSON; see `provider-overrides`). It SHALL open the same dialog in copy mode
with a required **Name** field and an API key field whose empty value means "use <provider name>'s key". The
primary action SHALL read **Add provider** and stay disabled until Name is valid. Copies of OAuth or multi-field
sign-ins SHALL NOT be offered.

#### Scenario: Copy offered for a key-only provider
- **WHEN** the user opens Advanced on Google Vertex AI signed in with an API key
- **THEN** the row **Add another Google Vertex AI** SHALL be shown after Endpoint, Models and Edit as JSON

#### Scenario: Copy offered for a key command
- **WHEN** the user opens Advanced on OpenAI whose key comes from a key command
- **THEN** the row **Add another OpenAI** SHALL be shown

#### Scenario: No copy for a subscription
- **WHEN** the user opens Advanced on Anthropic (Claude Pro/Max)
- **THEN** no **Add another** row SHALL be shown

#### Scenario: No copy when the sign-in needs more than a key
- **WHEN** the user opens Advanced on Azure OpenAI (key plus resource name) or Amazon Bedrock (AWS profile)
- **THEN** no **Add another** row SHALL be shown

#### Scenario: Copy row follows Variables
- **WHEN** the user opens Advanced on OpenAI (API Key) with a stored key
- **THEN** the row **Add another OpenAI (API Key)** SHALL be shown after Endpoint, Models, Variables and Edit as JSON
