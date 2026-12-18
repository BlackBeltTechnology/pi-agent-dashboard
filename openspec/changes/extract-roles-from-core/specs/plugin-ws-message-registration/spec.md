## MODIFIED Requirements

### Requirement: Core shared protocol and IPC carry zero browser-plugin literals
`packages/shared/src/browser-protocol.ts`, `packages/shared/src/ws-message-tiers.ts`, `packages/server/src/identity/ws-message-scope.ts` and `packages/server/src/identity/ws-road-classification.ts` SHALL carry zero `browser-plugin` literals, and `packages/shared/src/browser-host-ipc.ts` SHALL no longer exist. The Electron IPC contract SHALL be owned by `packages/electron` (`src/lib/browser-host/contract.ts`); the plugin keeps a consumer-side type copy guarded by a type-level sync test. A core package SHALL NOT import `browser-plugin`. The `roles_list` frame type SHALL be registered by the roles plugin through the plugin WS message registration seam; core shared protocol SHALL carry no `roles_list` row.

#### Scenario: Plugin boundary gate sees zero browser-plugin fix rows
- **WHEN** `node scripts/check-plugin-boundary.mjs` runs on the repository
- **THEN** zero `pluginLiteralRows` entries SHALL remain for `browser-host-ipc.ts`, `ws-message-scope.ts` or `browser-protocol.ts`, including no `roles_list` row; no new core→plugin edge SHALL be added.

#### Scenario: roles_list is registered by the roles plugin
- **WHEN** the roles plugin loads
- **THEN** it SHALL register the `roles_list` frame type through the plugin WS message registration seam
- **AND** `packages/shared/src/browser-protocol.ts` SHALL contain no `roles_list` literal
