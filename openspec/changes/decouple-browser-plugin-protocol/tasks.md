# Tasks: Decouple Browser-Plugin WS Protocol & Electron IPC from Core

## 1. Plugin WS Scope & Tier Registration
- [ ] 1.1 Add `registerPluginWsMessageScope(pluginId, entries)` to `packages/server/src/identity/ws-message-scope.ts` (and tier lookup integration with `ws-message-tiers.ts`), keeping fail-closed default for unknown types.
- [ ] 1.2 Register all `browser_host_*` and `browser_relay_*` frame scopes/tiers from `packages/browser-plugin/src/server/index.ts`.
- [ ] 1.3 Remove the 10 hardcoded `browser_host_*` / `browser_relay_*` entries from `packages/server/src/identity/ws-message-scope.ts`.

## 2. Move Wire Protocol & Electron IPC Contracts
- [ ] 2.1 Move `browser_host_*` / `browser_relay_*` message interfaces out of `packages/shared/src/browser-protocol.ts` into `packages/browser-plugin/src/protocol.ts` and update `browser-plugin` imports.
- [ ] 2.2 Move `packages/shared/src/browser-host-ipc.ts` into `packages/browser-plugin` (or expose via generic Electron plugin IPC bridge) and update `packages/electron/src/lib/browser-host/*` and `preload-main.ts`.
- [ ] 2.3 Verify `ipc-trust.ts` sender-frame checks continue to cover every moved IPC channel.

## 3. Gate & Verification
- [ ] 3.1 Remove all 43 `browser-protocol.ts`, `browser-host-ipc.ts`, and `ws-message-scope.ts` rows from `scripts/plugin-boundary-allowlist.json`.
- [ ] 3.2 Run `browser-plugin`, `electron`, and `ws-message-scope` tests, `pnpm run lint`, and `node scripts/check-plugin-boundary.mjs`.
