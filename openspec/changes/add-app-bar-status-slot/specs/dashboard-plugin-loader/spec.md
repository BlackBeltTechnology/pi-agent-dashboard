# Spec Delta

## MODIFIED Requirements

### Requirement: Slot consumers SHALL accept BOTH refs-registry claims AND intent broadcasts

The slot consumer pattern (e.g. `ContentViewSlot`, `SessionCardActionBarSlot`, etc.) SHALL render both static refs-registry claims (`claim.Component` from the generated plugin-registry.tsx, or registered at runtime for an operator-trusted plugin) AND server-broadcast intent contributions from the IntentStore. The two pathways are coextensive. For slots with `multiplicity: "many"`, both are rendered, except `shell-headless` and `app-bar-status`, which render registry claims only. For `multiplicity: "one-active"` slots, intent broadcasts take precedence over legacy claims when both are present from the same plugin.

The primitive registry serves both callers: trusted plugin client code calls `useUiPrimitive` directly (`plugin-ui-primitive-registry`), and the shell-side IntentRenderer resolves intents through the same registry. This replaces the earlier rule from `add-plugin-ui-primitive-registry` and `plugin-intent-protocol` that the expected caller moves from plugin code to the IntentRenderer.

#### Scenario: Slot consumer renders both legacy claim and intent contribution

- **GIVEN** the legacy refs-registry has a claim for slot "session-card-action-bar" from plugin "automation"
- **AND** the IntentStore has an intent for slot "session-card-action-bar" from plugin "flows" (which has migrated)
- **WHEN** `SessionCardActionBarSlot` renders for the session
- **THEN** the slot consumer SHALL render both contributions: the legacy claim's React component AND the intent-driven IntentRenderer output
- **AND** the rendering order SHALL follow each contribution's pluginId priority

#### Scenario: Plugin that has fully migrated registers no refs-registry claims

- **GIVEN** plugin "flows" has migrated all 12 claims to intent broadcasts
- **WHEN** the plugin's manifest is scanned by the vite-plugin at build time
- **THEN** the plugin's manifest claims have empty `"claims": []` (or no longer include `component` fields)
- **AND** the legacy refs-registry path renders nothing for "flows" (it has no registered claims)
- **AND** the intent path renders everything for "flows" (driven by server broadcasts)

#### Scenario: Same plugin uses both paths on a one-active slot

- **GIVEN** plugin "goal" has a refs-registry claim and a broadcast intent for the same `one-active` slot and session
- **WHEN** the slot consumer renders
- **THEN** only the intent contribution SHALL render

#### Scenario: App-bar status ignores intents

- **WHEN** the IntentStore holds a contribution for slot `app-bar-status`
- **THEN** `AppBarStatusSlot` SHALL render the registry claims only
