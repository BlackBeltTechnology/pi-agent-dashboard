## MODIFIED Requirements

### Requirement: Advanced panes in the provider dialog
The provider dialog's main pane SHALL show a collapsed **Advanced** section on every connected provider. Advanced
SHALL hold three rows, each opening a pane in the same dialog: **Endpoint** (URL; Headers, one `Name: value` per
line), **Models** (one row per model; **Add model**), **Edit as JSON** (the whole block as text). When
`provider-copies` offers it, Advanced SHALL also hold the row **Add another <provider name>** below the three.
For a custom endpoint the Endpoint pane SHALL edit headers only; its URL stays in the main pane. Each pane SHALL
be titled `<provider name> - <pane>` (a model pane: `<provider name> - <model id>`) and SHALL have **Back**
returning one level up. When the block is not writable, the panes SHALL be read-only and show the reason
(`has_comments`, `legacy_shape`, `invalid_before`, `set_by_extension`) as a muted text line, not an info card.

#### Scenario: Navigate to a model and back
- **WHEN** the user opens Advanced, then Models, then `gemini-3-flash-preview`
- **THEN** the dialog title SHALL be `Google Vertex AI - gemini-3-flash-preview`
- **AND** Back SHALL show the Models pane, and Back again the main pane

#### Scenario: Copy row follows the three rows
- **WHEN** the user opens Advanced on Google Vertex AI signed in with an API key
- **THEN** Advanced SHALL show Endpoint, Models, Edit as JSON, then **Add another Google Vertex AI**

#### Scenario: Commented file makes Advanced read-only
- **WHEN** `models.json` holds a `//` comment and the user opens Advanced on a built-in provider
- **THEN** the panes SHALL be read-only and show the `has_comments` reason as a muted line, with no info card
