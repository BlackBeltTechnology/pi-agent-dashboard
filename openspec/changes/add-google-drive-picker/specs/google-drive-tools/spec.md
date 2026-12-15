## MODIFIED Requirements

### Requirement: Drive file picking
At level "files", the plugin SHALL provide `gdrive_pick`, which asks the user to pick Drive files in the dashboard with Google's file picker and returns the picked file ids, names and types; picked files become readable at level "files". The picker SHALL be available only for built-in accounts in a browser on the dashboard host; otherwise the tool SHALL fail with `picker_unavailable` and say why. The picker SHALL load with the shipped built-in Picker API key and a leased access token; without a shipped key the tool SHALL fail with `picker_unavailable`. The dashboard SHALL show the pending pick as a picker card owned by the google plugin (choose / decline, then a summary of the picked files or the reason the picker is unavailable), never as a free-text input.

#### Scenario: User picks a spreadsheet
- **WHEN** the agent calls `gdrive_pick` and the user picks `Budget 2026` in the picker
- **THEN** the tool returns its file id and the agent can export it with `gdrive_export`

#### Scenario: Picker on a remote dashboard
- **WHEN** `gdrive_pick` runs while the dashboard is opened through a tunnel
- **THEN** the tool fails with `picker_unavailable` and explains that only app-created files are visible at level "files"

#### Scenario: Prompt shows a picker card
- **WHEN** a `gdrive_pick` prompt is pending in the dashboard
- **THEN** the session shows a card with "Choose files in Google Drive" and "Decline", and no free-text box

#### Scenario: No Picker API key shipped
- **WHEN** `gdrive_pick` runs for a built-in account on the dashboard host while no Picker API key is shipped
- **THEN** the tool fails with `picker_unavailable`
