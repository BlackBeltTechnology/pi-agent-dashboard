## ADDED Requirements

### Requirement: Plugins read their own section visibility
The plugin runtime SHALL let a plugin read, read-only, whether its own section of a kind (`pill`, `badge`, `actionbar`) is visible for a folder, resolved by the host's own `isPluginSectionVisible` (main spec "Visibility resolution order", legacy parent included), and whether Focus mode decided it. It SHALL NOT let a plugin read another plugin's sections or write any visibility value.

#### Scenario: Plugin route reads its hidden pill
- **WHEN** the folder override `pill-ticket-boardui` is hidden for `/work/judo-ng` and the ticket board's route asks for its pill visibility in that folder
- **THEN** it SHALL receive "hidden", and SHALL receive "visible" for a folder without an override while the global default shows the pill

#### Scenario: Legacy parent applies to badges
- **WHEN** `status` is hidden by folder override for `/work/judo-ng`, `badge-ticket-boardui` has no value of its own, and the plugin asks for its badge visibility there
- **THEN** it SHALL receive "hidden", as the host renders it

#### Scenario: Focus mode decides
- **WHEN** Focus mode is on with the built-in profile and the plugin asks for its pill visibility
- **THEN** it SHALL receive "hidden" with the reason "focus"

#### Scenario: No writes from plugins
- **WHEN** a plugin tries to change a section visibility through the runtime
- **THEN** no API SHALL exist for it, and the stored preferences SHALL be unchanged
