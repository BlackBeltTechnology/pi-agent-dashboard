## MODIFIED Requirements

### Requirement: Shared OAuth flow view primitive
The client SHALL register a generic OAuth flow view as the UI primitive `ui:oauth-flow`. The view SHALL render the auth link, device code, paste field, select and text prompts, status and cancel control of a flow. The provider add dialog SHALL render the same view. A prompt step SHALL show its field (or options) with Continue and Cancel and no waiting spinner; a spinner and one status line SHALL appear only while the flow waits outside the view (browser sign-in, device code) or reports a progress message, which the status line shows. An optional prompt SHALL be submittable empty. Every consumer of the view (built-in providers, package providers, plugins) SHALL get the same behaviour.

#### Scenario: Plugin renders the flow view
- **WHEN** a plugin settings section looks up `ui:oauth-flow` and passes it a flow status
- **THEN** the auth link, paste field and cancel control render as in the provider dialog

#### Scenario: Plugin prompt shows no spinner
- **WHEN** a plugin passes `ui:oauth-flow` a status whose pending step is a text prompt
- **THEN** the view SHALL show the field with Continue and Cancel and no waiting spinner

#### Scenario: Progress message is the status line
- **WHEN** a status carries `message: "Checking…"` and no pending prompt
- **THEN** the view SHALL show one status line with a spinner reading "Checking…"
