# Proposal: Decouple Browser-Plugin WS Protocol & Electron IPC from Core

## Why

Three core files hardcode **43 `browser-plugin` protocol and Electron IPC literals**:
- `packages/shared/src/browser-protocol.ts` (**19 rows**: `browser_host_*`, `browser_relay_*`)
- `packages/shared/src/browser-host-ipc.ts` (**14 rows**: `browser-host:*` Electron IPC channels)
- `packages/server/src/identity/ws-message-scope.ts` (**10 rows**: `browser_host_*`, `browser_relay_*` scope classification)

This is the second-largest remaining block of plugin-boundary `fix` debt (**25% of remaining `fix` rows**). Core protocol unions and Electron preload/main IPC tables should not name a single plugin's private wire frames.

## What Changes

- Move `browser-host-ipc.ts` channel definitions and `browser_host_*` / `browser_relay_*` WS message schemas into `packages/browser-plugin/` (exported as a plugin contract subpath for Electron main/preload integration or bridged over a generic plugin IPC/WS envelope).
- Extend `ws-message-scope.ts` + `ws-message-tiers.ts` with a plugin-registered WS message scope/tier registry (`registerPluginWsMessages(pluginId, specs)`) so `browser-plugin` declares its own WS frame scopes and tiers instead of core hardcoding 10 `browser_host_*` / `browser_relay_*` literals.
- Remove all 43 `browser-protocol.ts`, `browser-host-ipc.ts`, and `ws-message-scope.ts` `fix` rows from `scripts/plugin-boundary-allowlist.json`.

## Capabilities

### New Capabilities
- `plugin-ws-message-registration`: Generic server-side registration for plugin-owned browser↔server WS frame scopes (`session-owned` / `host-wide` / `relay`) and minimum tiers.

### Modified Capabilities
- `plugin-core-boundary`: Core protocol (`browser-protocol.ts`), Electron IPC (`browser-host-ipc.ts`), and WS scope table (`ws-message-scope.ts`) carry zero `browser-plugin` literals.

## Impact

- `packages/shared/src/browser-protocol.ts`, `packages/shared/src/browser-host-ipc.ts`
- `packages/server/src/identity/ws-message-scope.ts`, `packages/shared/src/ws-message-tiers.ts`
- `packages/browser-plugin/src/`, `packages/electron/src/lib/browser-host/`, `packages/electron/src/preload-main.ts`
- `scripts/plugin-boundary-allowlist.json` (-43 `fix` rows)
- Compatibility: wire frame names (`browser_host_*`, `browser_relay_*`) and IPC channel names (`browser-host:*`) stay byte-identical on the wire so running Electron apps and browser tabs remain compatible during rollout. Rollback reverts the move.

## Discipline Skills

- `security-hardening`: `ws-message-scope.ts` and Electron IPC trust (`ipc-trust.ts`) are privilege boundaries; unregistered WS frame types MUST continue to fail closed, and Electron IPC sender-frame verification MUST remain intact.
- `doubt-driven-review`: Confirm Electron preload/main boundary (whether Electron imports a generic plugin IPC bridge or a scoped `browser-plugin` host adapter) before moving `browser-host-ipc.ts`.
- `review-code`: Touches shared protocol, server auth/scope gate, Electron preload, and `browser-plugin`.
