## MODIFIED Requirements

### Requirement: Single Add-provider entry point

Settings → Providers SHALL offer exactly one page-level affordance for adding a credential: an **Add provider** control rendered with the connected list. The control SHALL name the number of providers the picker would offer as **selectable**, so the operator learns the catalogue exists without the page rendering it, and the count does not promise entries the picker suppresses. Activating the control SHALL open a dialog. The page SHALL NOT render a per-provider row, key input, or login button for any provider that holds no credential. The only other add path SHALL be **Add another <provider name>** inside the provider dialog of a connected provider (see `provider-copies`), which adds a copy and never a provider the picker offers.

#### Scenario: Add control names the selectable count

- **WHEN** the status response holds 41 providers, 6 are configured, and 1 further entry is suppressed by the cross-type rule below
- **THEN** the page SHALL render one Add-provider control naming 34 available providers
- **AND** SHALL NOT render a row for any unconfigured provider

#### Scenario: Add control is present in the empty state

- **WHEN** no provider holds a credential
- **THEN** the empty state SHALL still render the Add-provider control

#### Scenario: Copies do not change the picker count

- **WHEN** a copy `google-vertex-global` exists
- **THEN** the Add-provider count and picker SHALL be the same as without it
