# Tasks: Decouple Roles-Plugin Bridge & Client Wiring from Core

## 1. Bridge & Server Move
- [x] 1.1 Move the `roles:*` handlers from `packages/extension/src/role-manager.ts` into `packages/roles-plugin/src/bridge/role-handlers.ts`; core `role-manager.ts` keeps `@role` resolution (`lookupRole`, `resolveNamingModel`, `role:resolve-model` alias) over a shared `role-config-store.ts`. Dispatch/lifecycle role branches replaced by the generic bridge inbound registry + `dashboard:session-ready` channel (`bridge-seams.ts`).
- [x] 1.2 Remove `"roles"` from `DASHBOARD_NATIVE_COMMANDS`: the set is now the live shared set; the roles bridge entry registers `/roles` via `registerDashboardNativeCommand`.
- [x] 1.3 Replace `roles_list` forwarding in `packages/server/src/event-wiring.ts` and `packages/shared/src/{protocol,browser-protocol}.ts` with `roles-plugin`'s server `registerPiHandler("roles_list")` + `broadcastToSubscribers`; the watcher also broadcasts on disk change.

## 2. Client & Core @role Cleanup
- [x] 2.1 Move `roles_list` handling out of `useMessageHandler.ts` into `roles-plugin` (`useRolesFeed`, `usePluginMessage`); `models_list` no longer writes plugin config in core (the plugin reads it too); App no longer sends `request_roles` on connect.
- [x] 2.2 `roles.pick.*` i18n keys in `useRolePick.ts` renamed to core-neutral `rolePickNotice.*`.
- [x] 2.3 `Pick<RoleConfig, "roles">` string literals replaced by named `RoleMap` / `RoleSchemaView` interfaces in `role-schema.ts`, `default-model-apply.ts`, `spawn-choice.ts`, `pi-agent-settings.ts`.

## 3. Gate & Verification
- [x] 3.1 Removed the roles `fix` rows from `scripts/plugin-boundary-allowlist.json` (the reserved `roles:` namespace denylist in `protocol.ts` is kept as a justified `keep` row).
- [ ] 3.2 Run `roles-plugin`, `extension`, `server`, and `client` role tests, `pnpm run lint`, and `node scripts/check-plugin-boundary.mjs`.
