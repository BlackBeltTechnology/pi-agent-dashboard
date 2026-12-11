## MODIFIED Requirements

### Requirement: The pane branches on the provider's flow type

After selection the dialog SHALL present the pane the provider's `flowType` requires:

- `auth_code` — a browser sign-in action. Once the flow reports a pending prompt, the pane SHALL additionally render that prompt (paste field, text field, or choice list) while keeping the sign-in link visible.
- `device_code` — the user code and verification URL, plus the explicit "Open Registration Page" action, and (for GitHub Copilot) the GitHub Enterprise domain prompt before the flow starts. The same pane serves every device-code provider. `flowType` is a hint for which pane opens first; the pane SHALL follow whatever step the started flow actually reports.
- `api_key` — a key field, plus the provider's `envVar` name as a hint when the status row carries one. Exception: the API-key row of a package provider whose API-key login asks its own questions SHALL open the sign-in pane and follow the steps its flow reports.
- custom endpoint — name, base URL, api type, and key fields, plus a **Test** action.

The dialog SHALL validate before writing: an empty key SHALL NOT be submitted, and a blank or whitespace-only custom-endpoint name SHALL be rejected at the dialog with a visible message rather than at save time.

#### Scenario: Auth-code selection opens the sign-in pane

- **WHEN** the operator selects a provider whose `flowType` is `auth_code`
- **THEN** the pane SHALL offer a browser sign-in action
- **AND** SHALL NOT present a key field

#### Scenario: Auth-code pane grows a paste field when the flow asks for one

- **WHEN** the started flow reports `pending.kind: "manual_code"`
- **THEN** the pane SHALL show a paste field beneath the still-visible sign-in link
- **AND** SHALL NOT replace or hide the link

#### Scenario: Auth-code pane offers a method choice when the flow asks for one

- **WHEN** the started flow reports `pending.kind: "select"`
- **THEN** the pane SHALL present one action per option and SHALL start no browser action until one is chosen

#### Scenario: Empty key cannot be submitted

- **WHEN** the operator submits an api-key pane with an empty key
- **THEN** the dialog SHALL NOT issue a write
- **AND** SHALL indicate that a key is required

#### Scenario: API-key pane shows the env-var hint

- **WHEN** the operator selects a provider whose status row carries `envVar: "MISTRAL_API_KEY"`
- **THEN** the pane SHALL name that environment variable as an alternative to storing a key

#### Scenario: Blank custom-endpoint name is refused in the dialog

- **WHEN** the operator submits a custom endpoint whose name is empty or whitespace-only
- **THEN** the dialog SHALL render a visible validation message
- **AND** SHALL NOT issue a write

#### Scenario: Device-code pane requires an explicit browser action

- **WHEN** a device-code flow starts from the dialog
- **THEN** the pane SHALL display the user code and verification URL with an explicit "Open Registration Page" action
- **AND** SHALL NOT open a browser tab automatically

#### Scenario: Package API-key login with its own questions opens the sign-in pane
- **WHEN** the operator selects the API-key row of a package provider whose API-key method asks its own questions
- **THEN** the dialog SHALL start that method's sign-in and render its first prompt, not a key field

## ADDED Requirements

### Requirement: Package providers in the Add dialog
The Add dialog SHALL serve a global package provider the way it serves a built-in one. Each auth method the provider offers SHALL be one picker row, named the way built-in twins are: the sign-in method as `<id>` with the provider's name, the API-key method as `<id>-api` with "<name> (API key)". Needs setup on a package row SHALL open the dialog's picker listing only that provider's methods (no other provider, no Custom endpoint), or, with a single method, that method's pane directly. Choosing a row SHALL open:
- an API-key method that collects a key → the built-in API-key pane, saving through the package credential write (key and variables together, under the provider's own id);
- an API-key method that asks its own questions, or a sign-in method → the built-in sign-in pane, running the method through the package sign-in route.

A method whose credential type differs from a stored one SHALL be unavailable with the reason, as for built-in twins. The API-key row SHALL be labelled and grouped as an API key whether it collects a key or asks its own questions. Package providers SHALL NOT be added to the built-in sign-in registry.

#### Scenario: Two methods become twin rows
- **GIVEN** `acme-llm` offers an OAuth sign-in named "Acme" and an API-key method collecting a key
- **WHEN** the user activates Needs setup on `acme-llm`
- **THEN** the picker SHALL list "Acme LLM" and "Acme LLM (API key)" and no other provider

#### Scenario: Single method opens its pane
- **GIVEN** `beta-llm` offers only an API-key method collecting a key
- **WHEN** the user activates Needs setup on `beta-llm`
- **THEN** the dialog SHALL open the API-key pane for `beta-llm` without a picker

#### Scenario: API-key row saves under the provider id
- **WHEN** the user saves key `k1` on "Acme LLM (API key)"
- **THEN** the key SHALL be stored under `acme-llm`, not `acme-llm-api`

#### Scenario: Native API-key login runs its questions
- **GIVEN** a native package provider whose API-key login asks for a server URL and a key
- **WHEN** the user chooses its API-key row
- **THEN** the dialog SHALL open the sign-in pane and show the server URL prompt

#### Scenario: Sign-in row runs the package login
- **WHEN** the user chooses "Acme LLM"
- **THEN** the dialog SHALL start `POST /api/package-providers/acme-llm/sign-in` with method `oauth` and render the flow's steps

#### Scenario: Conflicting method is unavailable
- **GIVEN** `auth.json` holds an OAuth credential for `acme-llm`
- **WHEN** the picker lists `acme-llm`'s methods
- **THEN** "Acme LLM (API key)" SHALL be unavailable with a note to sign out first
