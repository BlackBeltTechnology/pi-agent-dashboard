# Design: Decouple Browser-Plugin WS Protocol & Electron IPC from Core

## Context

`browser-plugin` owns the CDP browser relay and dedicated/embedded browser host, yet its 19 WS frame types live in `packages/shared/src/browser-protocol.ts`, its 14 Electron IPC channels live in `packages/shared/src/browser-host-ipc.ts`, and its 10 WS scope classifications live in `packages/server/src/identity/ws-message-scope.ts`.

## Goals / Non-Goals

- **Goals:** Zero `browser_host_*` / `browser_relay_*` / `browser-host:*` literals in core `shared` and `server`; wire-compatible WS frames and Electron IPC channels; fail-closed WS scope classification for unknown message types.
- **Non-Goals:** Redesigning the browser-relay CDP protocol or changing Electron's embedded browser UX (handled separately in `add-electron-local-agent-browser`).

## Architecture

```mermaid
flowchart LR
  BP["packages/browser-plugin"] -->|registers WS scopes + tiers| REG["Server PluginWsScopeRegistry"]
  REG --> SCOPE["ws-message-scope.ts<br/>(fail-closed default)"]
  BP -->|owns wire schemas| WS["Generic plugin WS frame<br/>pass-through"]
  BP -->|owns browser-host IPC contract| EL["packages/electron<br/>preload + browser-host"]
```

### Key Decisions

1. **Wire compatibility preserved**: Frame `type` strings (`browser_host_*`, `browser_relay_*`) do not change on the wire; only their TypeScript definitions move out of `packages/shared/src/browser-protocol.ts` into `packages/browser-plugin/src/protocol.ts`.
2. **Plugin WS scope/tier registry**: `ws-message-scope.ts` consults a `registerPluginWsScope(pluginId, type, scope, tier)` table populated when `browser-plugin` loads. Unregistered frame types remain rejected (fail closed).
3. **Electron IPC ownership**: `check-plugin-boundary.mjs` forbids core→plugin imports, so Electron cannot import the contract from `browser-plugin`. Electron owns the channel names + types (`packages/electron/src/lib/browser-host/contract.ts`, shared by preload and main); the plugin keeps only the consumer-side `BrowserHostBridge` API types (no channel names) in `src/browser-host-ipc.ts`, and `bridge-contract-sync.test.ts` asserts the two copies stay mutually assignable. A generic `plugin-ipc` preload bridge was rejected as a much larger redesign.
4. **Scope registration through the plugin context**: plugins call `ctx.registerWsMessageScope(entries)` (`{type, scope, tier, access?}`); the host wires it to `registerPluginWsMessageScope(pluginId, …)` in `ws-message-scope.ts`, which also feeds a plugin-tier overlay in `shared/ws-message-tiers.ts`. Core entries always win; unregistered types stay fail-closed (`operate`). `flows_open_ack` (flows-plugin) migrates the same way. `roles_list` stays in `browser-protocol.ts` (roles-plugin decoupling owns it).

## Migration & Rollback

- Land after `add-electron-local-agent-browser` (recorded in `dependencies.yaml`).
- Rollback restores `browser-host-ipc.ts` and the union members in `browser-protocol.ts` and `ws-message-scope.ts`.
