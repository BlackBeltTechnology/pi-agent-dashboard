## ADDED Requirements

### Requirement: Plugins read their own section visibility
The plugin runtime SHALL let a plugin read, read-only, whether its own section of a kind (`pill`, `badge`, `actionbar`) is visible for a folder, resolved exactly as the host resolves it (focus profile, then folder override, then global default). It SHALL NOT let a plugin read another plugin's sections or write any visibility value.

#### Scenario: Plugin route reads its hidden pill
- **WHEN** the folder override `pill-ticket-boardui` is hidden for `/work/judo-ng` and the ticket board's route asks for its pill visibility in that folder
- **THEN** it SHALL receive "hidden", and SHALL receive "visible" for a folder without an override while the global default shows the pill

#### Scenario: No writes from plugins
- **WHEN** a plugin tries to change a section visibility through the runtime
- **THEN** no API SHALL exist for it, and the stored preferences SHALL be unchanged
