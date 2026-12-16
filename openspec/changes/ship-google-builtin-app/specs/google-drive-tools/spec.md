## MODIFIED Requirements

### Requirement: Drive file picking
At level "files", the plugin SHALL provide `gdrive_pick`. When the dashboard ships a file picker, `gdrive_pick` asks the user to pick Drive files in the dashboard with Google's file picker and returns the picked file ids, names and types; picked files become readable at level "files". The picker SHALL be available only for built-in accounts in a browser on the dashboard host; otherwise the tool SHALL fail with `picker_unavailable` and say why. While the dashboard ships no file picker, `gdrive_pick` SHALL fail at once with `picker_unavailable` without raising a prompt, the picker-token route SHALL refuse with `picker_unavailable`, and tool descriptions and the account card (including the Drive level label) SHALL NOT promise picking.

#### Scenario: User picks a spreadsheet
- **WHEN** the dashboard ships a file picker, the agent calls `gdrive_pick` and the user picks `Budget 2026` in the picker
- **THEN** the tool returns its file id and the agent can export it with `gdrive_export`

#### Scenario: Picker on a remote dashboard
- **WHEN** `gdrive_pick` runs while the dashboard is opened through a tunnel
- **THEN** the tool fails with `picker_unavailable` and explains that only app-created files are visible at level "files"

#### Scenario: No picker shipped
- **WHEN** `gdrive_pick` runs for a built-in account in a dashboard version that ships no file picker
- **THEN** the tool fails at once with `picker_unavailable`, no prompt appears, and the reason says only files the agent created are visible
