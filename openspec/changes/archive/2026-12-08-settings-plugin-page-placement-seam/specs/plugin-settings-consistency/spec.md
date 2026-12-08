## MODIFIED Requirements

### Requirement: Add-on settings rail group

Add-on settings pages (every plugin whose settings placement is `addons`, the default) SHALL sit in their own collapsible rail group "Add-on settings", after System, showing its page count. Pages SHALL be sorted A–Z by plain label (for example Browser relay, Discord bridge, Grammar & spelling, Hermes memory, Provider quota, Self-improvement memory, Subagent inspector). The group SHALL start collapsed unless an add-on page is open. A page that needs setup SHALL show the "Needs setup" pill in the rail. Routes `/settings/plugins/<id>` stay.

#### Scenario: Group is labelled and sorted
- **WHEN** the user expands "Add-on settings"
- **THEN** its pages SHALL be listed A–Z
- **AND** "Hermes memory" SHALL show the "Needs setup" pill

#### Scenario: Group opens for an add-on page
- **WHEN** the user opens `/settings/plugins/grammar`
- **THEN** the "Add-on settings" group SHALL be expanded with "Grammar & spelling" active
