# plugin-ws-message-registration Specification

## Purpose
TBD - created by archiving change decouple-browser-plugin-protocol. Update Purpose after archive.

## Requirements

### Requirement: Plugins register WebSocket frame scopes and tiers
Core `packages/server/src/identity/ws-message-scope.ts` SHALL expose a registration API (`registerPluginWsMessageScope(pluginId, entries)`, reached by plugins through `ctx.registerWsMessageScope`) allowing server plugins to declare the scope, minimum tier and host-policy access of their browser→server WebSocket frame types. Registration SHALL be atomic, SHALL refuse a core frame type or a type another plugin owns, and SHALL be idempotent for the same plugin.

#### Scenario: Registered plugin WS frame passes scope classification
- **WHEN** `browser-plugin` registers its `browser_host_*` and `browser_relay_*` frame scopes at plugin load
- **THEN** `ws-message-scope.ts` SHALL classify those frames identically to the prior static table.

#### Scenario: Unregistered WS frame fails closed
- **WHEN** a browser sends a WebSocket message whose `type` is neither a core frame nor registered by a loaded plugin
- **THEN** `ws-message-scope.ts` SHALL reject or classify it as denied (fail closed).

#### Scenario: Plugin frame scope and tier are declared, not hardcoded
- **WHEN** a plugin (`browser-plugin`, `flows-plugin`) activates
- **THEN** it SHALL declare each browser→server frame it handles via `ctx.registerWsMessageScope`, and `ws-message-tiers.ts` / `ws-road-classification.ts` SHALL resolve tier and road access from that declaration.

### Requirement: Core shared protocol and IPC carry zero browser-plugin literals
`packages/shared/src/browser-protocol.ts`, `packages/shared/src/ws-message-tiers.ts`, `packages/server/src/identity/ws-message-scope.ts` and `packages/server/src/identity/ws-road-classification.ts` SHALL carry zero `browser-plugin` literals, and `packages/shared/src/browser-host-ipc.ts` SHALL no longer exist. The Electron IPC contract SHALL be owned by `packages/electron` (`src/lib/browser-host/contract.ts`); the plugin keeps a consumer-side type copy guarded by a type-level sync test. A core package SHALL NOT import `browser-plugin`. The `roles_list` frame type SHALL be registered by the roles plugin through the plugin WS message registration seam; core shared protocol SHALL carry no `roles_list` row.

#### Scenario: Plugin boundary gate sees zero browser-plugin fix rows
- **WHEN** `node scripts/check-plugin-boundary.mjs` runs on the repository
- **THEN** zero `pluginLiteralRows` entries SHALL remain for `browser-host-ipc.ts`, `ws-message-scope.ts` or `browser-protocol.ts`, including no `roles_list` row; no new core→plugin edge SHALL be added.

#### Scenario: roles_list is registered by the roles plugin
- **WHEN** the roles plugin loads
- **THEN** it SHALL register the `roles_list` frame type through the plugin WS message registration seam
- **AND** `packages/shared/src/browser-protocol.ts` SHALL contain no `roles_list` literal
