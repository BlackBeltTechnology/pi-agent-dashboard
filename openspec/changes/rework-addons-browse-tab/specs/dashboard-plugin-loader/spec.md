# Spec Delta

## MODIFIED Requirements

### Requirement: The Plugins tab SHALL surface missing requirements with one-click install via the existing installer

For each plugin row in the Plugins tab whose `missingRequirements` is non-empty, the UI SHALL render a warning pill per missing requirement. For unsatisfied `piExtensions` requirements where the missing name matches a `RECOMMENDED_EXTENSIONS.id`, the UI SHALL render an inline `[Install]` button that invokes the existing `usePackageOperations("global").install(source)` with the matching entry's `source` string.

Plugin requirement installs SHALL NOT use a dedicated install endpoint, install hook or browser-protocol message. They ride on `POST /api/packages/install` and the package queue messages every install uses (`package_progress`, `package_operation_complete`, and the shared `package_queue_state` from `package-operation-queue`).

For unsatisfied requirements with no matching recommended-extensions entry, the UI SHALL render a `[Install via Packages tab]` link pointing at `/settings?tab=packages`.

#### Scenario: Missing subagents extension renders inline Install button

- **WHEN** plugin `subagents` reports `missingRequirements = ["@blackbelt-technology/pi-dashboard-subagents"]` and `RECOMMENDED_EXTENSIONS` contains an entry with `id: "@blackbelt-technology/pi-dashboard-subagents"` and `source: "npm:@blackbelt-technology/pi-dashboard-subagents"`
- **THEN** the `subagents` row in the Plugins tab SHALL render a warning pill and an inline `[Install]` button; clicking the button SHALL invoke `usePackageOperations("global").install("npm:@blackbelt-technology/pi-dashboard-subagents")`.

#### Scenario: Missing requirement without a recommended-extensions match falls back to a link

- **WHEN** plugin `foo` reports `missingRequirements = ["bar-extension"]` and no `RECOMMENDED_EXTENSIONS` entry has `id: "bar-extension"`
- **THEN** the row SHALL render `[Install via Packages tab]` linking to `/settings?tab=packages` and SHALL NOT render an inline `[Install]` button.

#### Scenario: No new browser-protocol message types are introduced

- **WHEN** the build runs the protocol-completeness test
- **THEN** the `ServerToBrowserMessage` union SHALL contain no message variant dedicated to plugin requirements; plugin toggles ride on `plugin_config_update` and requirement installs ride on the shared package messages (`package_progress`, `package_operation_complete`, `package_queue_state`).
