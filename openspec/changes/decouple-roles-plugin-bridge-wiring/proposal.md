# Proposal: Decouple Roles-Plugin Bridge & Client Wiring from Core

## Why

**28 plugin-boundary `fix` rows across 12 core files** hardcode `roles:*` event-bus names, `roles_list` WS frames, `roles.pick.*` i18n keys, and `"roles"` command/state plumbing:
- Bridge extension (16 rows): `bridge-handlers/dispatch.ts` (7), `role-manager.ts` (6), `bridge-handlers/lifecycle.ts` (2), `bridge-context.ts` (1)
- Client (5 rows): `lib/roles/useRolePick.ts` (3), `hooks/useMessageHandler.ts` (2)
- Server & Shared (7 rows): `shared/protocol.ts` (2), `server/event-wiring.ts` (1), plus 4 core `@role` resolution `Pick<RoleConfig, "roles">` rows (`default-model-apply.ts`, `spawn-choice.ts`, `pi-agent-settings.ts`, `role-schema.ts`).

The roles UI and REST API already live in `packages/roles-plugin`, but the bridge event dispatch and live `roles_list` WS fan-out remained in core.

## What Changes

- Move the `roles:*` pi.events handlers (`roles:get-all`, `roles:set`, `roles:remove`, `roles:preset-save`, `roles:preset-load`, `roles:preset-delete`) and `roles_list` bridge→server→client push into `packages/roles-plugin`'s bridge/server/client entries using the generic `plugin_pi_message` / `plugin_action` / `usePluginMessage` seams.
- Move `packages/client/src/lib/roles/useRolePick.ts`'s `roles.pick.*` translations into `packages/roles-plugin/src/i18n.ts` (or expose via a generic role-pick notification helper).
- Remove `roles_list` / `roles:` from `packages/shared/src/protocol.ts`, `packages/server/src/event-wiring.ts`, `packages/client/src/hooks/useMessageHandler.ts`, and `packages/extension/src/bridge-context.ts`.
- Review and classify the 4 core `@role` resolution `Pick<RoleConfig, "roles">` property-key rows (`default-model-apply.ts`, `spawn-choice.ts`, `pi-agent-settings.ts`, `role-schema.ts`) — either keep as core `@role` routing (`disposition: "keep"`) or drop the redundant `Pick` string literal by using a named `RoleMap` type alias.
- Remove all 28 rows from `scripts/plugin-boundary-allowlist.json`.

## Capabilities

### Modified Capabilities
- `plugin-core-boundary`: Core extension, server, shared, and client carry zero `roles-plugin` bridge/WS/i18n literals.

## Impact

- `packages/extension/src/{role-manager.ts,bridge-context.ts,default-model-apply.ts,bridge-handlers/dispatch.ts,bridge-handlers/lifecycle.ts}`
- `packages/roles-plugin/src/{bridge/,server/,client/}`
- `packages/client/src/{hooks/useMessageHandler.ts,lib/roles/useRolePick.ts}`
- `packages/server/src/{event-wiring.ts,browser-handlers/spawn-choice.ts,pi-agent-settings.ts}`
- `packages/shared/src/{protocol.ts,role-schema.ts}`
- `scripts/plugin-boundary-allowlist.json` (-28 `fix` rows)
- Compatibility: existing `providers.json` role config format and `/api/roles` REST routes stay unchanged. Rollback reverts the bridge/WS move.

## Discipline Skills

- `doubt-driven-review`: Verify that core `@role` model resolution at session spawn (`spawn-choice.ts`, `default-model-apply.ts`) still works when `roles-plugin` is disabled or absent.
- `review-code`: Cross-component refactor spanning bridge extension, server, client, shared, and `roles-plugin`.
