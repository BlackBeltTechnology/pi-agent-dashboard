# Tasks: Decouple Browser-Plugin WS Protocol & Electron IPC from Core

## 1. Plugin WS Scope & Tier Registration
- [x] 1.1 Add `registerPluginWsMessageScope(pluginId, entries)` to `packages/server/src/identity/ws-message-scope.ts` (and tier lookup integration with `ws-message-tiers.ts`), keeping fail-closed default for unknown types. Reached by plugins via `ctx.registerWsMessageScope` (dashboard-plugin-runtime + `server.ts` wiring).
- [x] 1.2 Register all `browser_host_*` and `browser_relay_*` frame scopes/tiers from `packages/browser-plugin/src/server/index.ts` (`BROWSER_PLUGIN_WS_SCOPES`); `flows_open_ack` registered from `flows-plugin`.
- [x] 1.3 Remove the 10 hardcoded `browser_host_*` / `browser_relay_*` / `flows_open_ack` entries from `packages/server/src/identity/ws-message-scope.ts` (and the duplicates in `shared/ws-message-tiers.ts`, `server/identity/ws-road-classification.ts`).

## 2. Move Wire Protocol & Electron IPC Contracts
- [x] 2.1 Move `browser_host_*` / `browser_relay_*` message interfaces out of `packages/shared/src/browser-protocol.ts` into `packages/browser-plugin/src/protocol.ts` and update `browser-plugin` imports.
- [x] 2.2 Move `packages/shared/src/browser-host-ipc.ts` out of `shared`: Electron owns channels + types (`packages/electron/src/lib/browser-host/contract.ts`; core cannot import a plugin), the plugin keeps consumer-side types (`browser-plugin/src/browser-host-ipc.ts`) with a sync test; `packages/electron/src/lib/browser-host/*` and `preload-main.ts` updated.
- [x] 2.3 Verify `ipc-trust.ts` sender-frame checks continue to cover every moved IPC channel.

## 3. Gate & Verification
- [x] 3.1 Remove the 42 `browser-protocol.ts`, `browser-host-ipc.ts`, and `ws-message-scope.ts` rows from `scripts/plugin-boundary-allowlist.json` (the `roles_list` row in `browser-protocol.ts` belongs to the roles-plugin decoupling and stays).
- [x] 3.2 Run `browser-plugin`, `electron`, and `ws-message-scope` tests, `pnpm run lint`, and `node scripts/check-plugin-boundary.mjs`.
