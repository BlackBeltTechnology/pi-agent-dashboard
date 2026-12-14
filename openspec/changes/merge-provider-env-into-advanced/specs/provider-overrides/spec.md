## MODIFIED Requirements

### Requirement: Advanced panes in the provider dialog
The provider dialog's main pane SHALL show a collapsed **Advanced** section on every connected provider other than a
package provider (whose Advanced is specified in `provider-auth-ui`), and the dialog SHALL never show more than one
section labelled Advanced. Advanced SHALL hold these rows, each opening a pane in the same dialog: **Endpoint** (URL; Headers, one `Name: value` per
line), **Models** (one row per model; **Add model**), **Edit as JSON** (the whole block as text). When the chosen
sign-in method takes variables (`provider-env-config` "Advanced variables"), Advanced SHALL also hold a
**Variables** row between Models and Edit as JSON, opening the **Variables** pane (the `NAME=value` editor), with
the row's meta naming how many variables the Variables pane would store (a kept masked value counts; for a package
provider a blank `NAME=` line is skipped and not counted): `none`, `<N> set`, or `check` when the pane holds an
invalid line or the server refused one of its variables. A refusal naming a variable SHALL bring the user to the
Variables pane with the refusal shown next to the field. When
`provider-copies` offers it, Advanced SHALL also hold the row **Add another <provider name>** below the others.
For a custom endpoint the Endpoint pane SHALL edit headers only; its URL stays in the main pane. Each pane SHALL
be titled `<provider name> - <pane>` (a model pane: `<provider name> - <model id>`) and SHALL have **Back**
returning one level up. Variables edits SHALL join the dialog's one draft and one Save. When the block is not
writable, the Endpoint, Models and JSON panes SHALL be read-only and show the reason
(`has_comments`, `legacy_shape`, `invalid_before`, `set_by_extension`) as a muted text line, not an info card; the
Variables pane SHALL stay editable, since variables are stored in `auth.json`, not in the block.

#### Scenario: Navigate to a model and back
- **WHEN** the user opens Advanced, then Models, then `gemini-3-flash-preview`
- **THEN** the dialog title SHALL be `Google Vertex AI - gemini-3-flash-preview`
- **AND** Back SHALL show the Models pane, and Back again the main pane

#### Scenario: Copy row follows the three rows
- **WHEN** the user opens Advanced on Google Vertex AI signed in with an API key
- **THEN** Advanced SHALL show Endpoint, Models, Edit as JSON, then **Add another Google Vertex AI**

#### Scenario: Commented file makes Advanced read-only
- **WHEN** `models.json` holds a `//` comment and the user opens Advanced on a built-in provider
- **THEN** the Endpoint, Models and JSON panes SHALL be read-only and show the `has_comments` reason as a muted line, with no info card

#### Scenario: Variables row and pane
- **GIVEN** `OpenAI (API Key)` stores `OPENAI_ORG_ID=org-platform`
- **WHEN** the user opens Advanced
- **THEN** Advanced SHALL show Endpoint, Models, **Variables** with meta `1 set`, Edit as JSON, then **Add another OpenAI (API Key)**
- **WHEN** the user opens Variables, adds `OPENAI_PROJECT_ID=proj_dashboard` and presses Back
- **THEN** the title SHALL have read `OpenAI (API Key) - Variables`, the Variables row SHALL read `2 set`, and Save SHALL be enabled

#### Scenario: Variables saved with the dialog's Save
- **WHEN** the user edits a variable in the Variables pane, returns to the main pane and presses Save
- **THEN** one `PUT /api/provider-auth/api-key` SHALL carry the `env` patch naming only that variable

#### Scenario: Variables stay editable when the block is read-only
- **WHEN** `models.json` holds a `//` comment and the user opens Advanced → Variables on `OpenAI (API Key)`
- **THEN** the Variables editor SHALL accept input while Endpoint, Models and JSON stay read-only

#### Scenario: Invalid line is flagged on the row
- **WHEN** the user types `1BAD=x` in the Variables pane and presses Back
- **THEN** the Variables row meta SHALL read `check` and Save SHALL be disabled

#### Scenario: A refused variable opens the Variables pane
- **GIVEN** the server refuses `NODE_OPTIONS` as reserved
- **WHEN** the user saves `NODE_OPTIONS=--inspect` from the Variables pane and the main pane's Save
- **THEN** the dialog SHALL show the Variables pane with the refusal next to the field, and the row meta SHALL read `check`
