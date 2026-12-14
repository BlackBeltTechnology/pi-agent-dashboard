## MODIFIED Requirements

### Requirement: Advanced variables
On every method where pi passes the stored `env` (see "Extra variables only where pi applies them"), the Edit state and the Add pane SHALL offer a variables editor holding one `NAME=value` per line, where any variable can be added, changed or removed. In the Add pane the editor SHALL stay the inline Advanced section it is today (collapsed, and open from the start for a package provider). In the provider dialog opened by Edit, the editor SHALL be the **Variables** pane reached from the dialog's single Advanced section (see `provider-overrides` "Advanced panes in the provider dialog"), and the main pane SHALL NOT show a second Advanced section. A stored secret SHALL appear as its name followed by a fixed mask marker; a line still carrying the marker SHALL keep the stored value, a changed value SHALL replace it, and deleting the line SHALL remove it.

#### Scenario: Stored secret is replaceable, not readable
- **WHEN** the user opens Advanced → Variables in the Edit dialog of a row holding `MY_TOKEN`
- **THEN** it SHALL show a `MY_TOKEN` line with a masked value, and saving without touching that line SHALL NOT send `MY_TOKEN`

#### Scenario: One Advanced section in the Edit dialog
- **WHEN** the user opens Edit on `OpenAI (API Key)` (an uncatalogued provider, so its method passes `env`)
- **THEN** the dialog SHALL show exactly one section labelled Advanced
- **AND** that section SHALL hold a **Variables** row

#### Scenario: Add pane keeps the inline Advanced
- **WHEN** the user picks `OpenAI (API Key)` in the Add-provider dialog
- **THEN** the pane SHALL show a collapsed Advanced section holding the `NAME=value` editor
