# Tasks: Decouple Roles-Plugin Bridge & Client Wiring from Core

## 1. Bridge & Server Move
- [ ] 1.1 Move `packages/extension/src/role-manager.ts` and `roles:*` / `roles_list` handlers from `dispatch.ts` and `lifecycle.ts` into `packages/roles-plugin/src/bridge/`.
- [ ] 1.2 Remove `"roles"` from `DASHBOARD_NATIVE_COMMANDS` in `packages/extension/src/bridge-context.ts` (register native command filtering via bridge plugin hook).
- [ ] 1.3 Replace `roles_list` forwarding in `packages/server/src/event-wiring.ts` and `packages/shared/src/protocol.ts` with `roles-plugin`'s server `registerPiHandler` + plugin broadcast.

## 2. Client & Core @role Cleanup
- [ ] 2.1 Move `roles_list` handling out of `packages/client/src/hooks/useMessageHandler.ts` into `packages/roles-plugin`.
- [ ] 2.2 Migrate `roles.pick.*` i18n keys from `packages/client/src/lib/roles/useRolePick.ts` into `packages/roles-plugin/src/i18n.ts` (or core neutral keys).
- [ ] 2.3 Replace `Pick<RoleConfig, "roles">` string literals in `role-schema.ts`, `default-model-apply.ts`, `spawn-choice.ts`, and `pi-agent-settings.ts` with a typed `RoleMap` interface (or classify remaining schema-key literals as `keep`).

## 3. Gate & Verification
- [ ] 3.1 Remove all 28 roles `fix` rows from `scripts/plugin-boundary-allowlist.json`.
- [ ] 3.2 Run `roles-plugin`, `extension`, `server`, and `client` role tests, `pnpm run lint`, and `node scripts/check-plugin-boundary.mjs`.
