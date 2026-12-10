# Spec Delta

## MODIFIED Requirements

### Requirement: Prompt-driven sign-in steps

The sign-in pane SHALL render whatever step the flow status reports, in addition to any authorization link already shown (with its instructions) and any info links:

- `manual_code` and `text` — a single text field labelled with the prompt's `message`, using its `placeholder`, and a Submit action that posts the value to `POST /api/provider-auth/flow/:flowId/input`. The field SHALL be cleared after submit and SHALL NOT be re-populated from any later status read.
- `secret` — the same as `text`, but a password field with autocomplete off.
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

#### Scenario: Secret prompt is a password field
- **WHEN** a flow reports `pending: { kind: "secret", message: "Enter API key" }`
- **THEN** the pane SHALL show a password field labelled "Enter API key" with autocomplete off

### Requirement: A package provider without a key can be given one
Details of a global package provider SHALL show one sign-in button per auth method the provider offers (for example "Sign in with Acme" for its OAuth method, "API key" for its API-key method), whatever key the package registered. A button SHALL run that method's sign-in in the dashboard, with the same flow UI as built-in sign-in (links, device codes, text, secret and select prompts, pasted codes, progress, Cancel). Success SHALL store the credential and refresh the provider's models. Details of a global package provider SHALL NOT tell the user to run `/login`. A session-reported provider keeps Add key (`PUT /api/provider-auth/api-key`) and its `/login <name>` hint.

#### Scenario: Add a key to a keyless package provider
- **GIVEN** a package registered `acme-llm` with key `$ACME_API_KEY`, the variable is unset, and `auth.json` has no `acme-llm` entry
- **WHEN** the user opens Details, activates "API key" and enters a key
- **THEN** the key prompt SHALL be a password field
- **AND** the key SHALL be stored under `acme-llm` and the `acme-llm/*` models SHALL be listed by `/api/models`

#### Scenario: Package with a sign-in method
- **GIVEN** a package registered `acme-llm` with an OAuth sign-in named "Acme" and no credential is stored
- **WHEN** the user opens Details
- **THEN** it SHALL offer "Sign in with Acme" and SHALL NOT mention `/login`

#### Scenario: Multi-step sign-in completes from Details
- **GIVEN** `acme-llm`'s sign-in asks to choose a method, then asks for a server address and a code
- **WHEN** the user activates "Sign in with Acme", chooses, and answers both prompts
- **THEN** the credential SHALL be stored under `acme-llm` and Details SHALL show the provider as signed in with Sign out

#### Scenario: Cancel stores nothing
- **GIVEN** a package sign-in waiting on a prompt
- **WHEN** the user activates Cancel
- **THEN** no credential SHALL be stored and Details SHALL show the sign-in buttons again

#### Scenario: Session provider keeps Add key
- **GIVEN** a live session in folder A reported `a-llm` with no key and no stored credential
- **WHEN** the user opens Details on the `a-llm` row
- **THEN** it SHALL offer Add key and SHALL show no sign-in method buttons

#### Scenario: Other credential type must be removed first
- **GIVEN** `auth.json` holds an API key for `acme-llm`, which also offers "Sign in with Acme"
- **WHEN** the user opens Details
- **THEN** "Sign in with Acme" SHALL be disabled with a note to remove the stored key first, and Remove key SHALL be offered

#### Scenario: Key source reads not set
- **GIVEN** a package registered `acme-llm` with key `$ACME_API_KEY` and the variable is unset
- **WHEN** the user opens Details
- **THEN** the key source SHALL read `ACME_API_KEY (not set)`
