## MODIFIED Requirements

### Requirement: A refused preview SHALL explain why no dialog appeared

A refusal notice SHALL render the prompt outcome the server reported, SHALL name
the directory exactly as the server named it, and SHALL NOT collapse distinct
outcomes into one message. It SHALL offer a re-request only for outcomes a
re-request can change, and it SHALL NOT create a grant.

#### Scenario: Prompting is off

- **GIVEN** a refusal whose prompt outcome is `off`
- **WHEN** the notice renders
- **THEN** it SHALL state that access prompts are off
- **AND** it SHALL NOT offer to ask again

#### Scenario: The host gate does not enforce

- **GIVEN** a refusal whose prompt outcome is `not-enforced`
- **WHEN** the notice renders
- **THEN** it SHALL state that prompts require the host gate to enforce
- **AND** it SHALL NOT state that prompts are off

#### Scenario: Too many questions are pending

- **GIVEN** a refusal whose prompt outcome is `throttled`
- **WHEN** the notice renders
- **THEN** it SHALL state that too many access questions are pending
- **AND** it SHALL NOT state that another question is open
- **AND** it SHALL NOT offer to ask again

#### Scenario: Another question is open

- **GIVEN** a refusal whose prompt outcome is `busy`
- **WHEN** the notice renders
- **THEN** it SHALL state that another access question is open
- **AND** it SHALL offer to ask again

#### Scenario: A one-time answer admitted a different file

- **GIVEN** a refusal whose prompt outcome is `allowed-elsewhere`
- **WHEN** the notice renders
- **THEN** it SHALL state that a one-time answer admitted another file in this directory
- **AND** it SHALL NOT state that access was refused by the operator

#### Scenario: An allowing answer did not admit the read

- **GIVEN** a refusal whose prompt outcome is `allowed-but-refused`
- **WHEN** the notice renders
- **THEN** it SHALL state that access was allowed but the file still could not be read

#### Scenario: An allowing answer found no file

- **GIVEN** a refusal whose prompt outcome is `allowed-but-missing`
- **WHEN** the notice renders
- **THEN** it SHALL state that access was allowed but there is no file at the path
- **AND** it SHALL NOT point to Settings → Access
- **AND** it SHALL NOT offer to ask again

#### Scenario: The route can never ask

- **GIVEN** a refusal whose prompt outcome is `cannot-ask`
- **WHEN** the notice renders
- **THEN** it SHALL NOT offer to ask again

#### Scenario: The directory can never be granted

- **GIVEN** a refusal whose prompt outcome is `ungrantable`
- **WHEN** the notice renders
- **THEN** it SHALL state that the directory cannot be granted
- **AND** it SHALL NOT offer to ask again

#### Scenario: No outcome was disclosed

- **GIVEN** a refusal body carrying remedy fields but no prompt outcome, for a request the client did not declare ineligible
- **WHEN** the notice renders
- **THEN** it SHALL report the refusal without a reason
- **AND** it SHALL NOT offer to ask again

#### Scenario: An outcome no ask can change suppresses the offer to ask

- **GIVEN** an auto-opened preview refused with a disclosed outcome of `off`, and a client that can carry a prompt capability
- **WHEN** the notice renders
- **THEN** it SHALL NOT offer to ask for access

#### Scenario: A refusal without remedy fields is reported as itself

- **WHEN** a preview request is refused without a denial identifier
- **THEN** the view SHALL show the server's error text
- **AND** it SHALL NOT mention prompting or granting

#### Scenario: A missing file is not a refusal

- **WHEN** a preview request returns not-found
- **THEN** the view SHALL report the file as not found

#### Scenario: The notice never grants

- **WHEN** any refusal notice renders
- **THEN** none of its controls SHALL create a grant
