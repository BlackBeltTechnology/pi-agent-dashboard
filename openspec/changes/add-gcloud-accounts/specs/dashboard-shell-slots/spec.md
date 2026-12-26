# Spec Delta

## ADDED Requirements

### Requirement: `provider-setup-action` slot
The slot taxonomy SHALL include `provider-setup-action`: a React-payload slot, predicate-irrelevant (`SlotPredicateInput` = `never`), through which a plugin offers the sign-in a provider's settings pane needs on the dashboard host. A claim SHALL declare `component` and `providerId`; at most one claim per provider SHALL render, the one with the best plugin priority. The component SHALL receive `{ providerId, onDone }`.

#### Scenario: Claimed provider
- **WHEN** an enabled plugin claims the slot for `google-vertex` and the user chose the Vertex method that uses a host login
- **THEN** the pane SHALL render the plugin's component

#### Scenario: Claim without a provider
- **WHEN** a manifest declares a `provider-setup-action` claim without `providerId`
- **THEN** the manifest validator SHALL report the claim and the plugin SHALL NOT be loaded

### Requirement: Provider setup action reports its result
When the component calls `onDone` with the account it signed in, the pane SHALL repeat its host detection and select that account.

#### Scenario: Another account signed in
- **WHEN** `work` is selected and the plugin's sign-in reports `ben.miller@northwind-rail.com`
- **THEN** the pane SHALL select `ben.miller@northwind-rail.com`

### Requirement: Provider setup action falls back
The pane SHALL render a `provider-setup-action` claim only while the chosen method uses a login of the dashboard host. With no claim from an enabled plugin, or when the component throws, the pane SHALL show its own fallback.

#### Scenario: Plugin turned off
- **WHEN** the plugin is turned off while the dashboard runs
- **THEN** the pane SHALL show its fallback without a server restart
