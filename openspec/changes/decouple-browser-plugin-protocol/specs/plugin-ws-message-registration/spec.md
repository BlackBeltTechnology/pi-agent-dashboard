## ADDED Requirements

### Requirement: Plugins register WebSocket frame scopes and tiers
Core `packages/server/src/identity/ws-message-scope.ts` SHALL expose a registration API allowing server plugins to declare the scope and minimum tier of their browser→server WebSocket frame types.

#### Scenario: Registered plugin WS frame passes scope classification
- **WHEN** `browser-plugin` registers its `browser_host_*` and `browser_relay_*` frame scopes at plugin load
- **THEN** `ws-message-scope.ts` SHALL classify those frames identically to the prior static table.

#### Scenario: Unregistered WS frame fails closed
- **WHEN** a browser sends a WebSocket message whose `type` is neither a core frame nor registered by a loaded plugin
- **THEN** `ws-message-scope.ts` SHALL reject or classify it as denied (fail closed).

### Requirement: Core shared protocol and IPC carry zero browser-plugin literals
`packages/shared/src/browser-protocol.ts`, `packages/shared/src/browser-host-ipc.ts` (removed from `shared`), and `packages/server/src/identity/ws-message-scope.ts` SHALL carry zero `browser-plugin` literals.

#### Scenario: Plugin boundary gate sees zero browser-protocol/IPC fix rows
- **WHEN** `node scripts/check-plugin-boundary.mjs` runs on the repository
- **THEN** zero `pluginLiteralRows` entries SHALL remain for `browser-protocol.ts`, `browser-host-ipc.ts`, or `ws-message-scope.ts`.
