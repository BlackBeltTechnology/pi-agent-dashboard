# Design: Decouple Roles-Plugin Bridge & Client Wiring from Core

## Context

`packages/roles-plugin` owns the Roles settings UI and `/api/roles` routes, while core `packages/extension` still hosts `role-manager.ts` and dispatches `roles:*` / `roles_list` over the core bridge protocol.

## Goals / Non-Goals

- **Goals:** Move `roles:*` and `roles_list` transport into `packages/roles-plugin` using existing generic plugin bridge/WS channels; keep core `@role` resolution working with zero `roles-plugin` dependency.
- **Non-Goals:** Changing `providers.json` schema, changing `@role[:level]` syntax, or removing the `list_roles` / `update_roles` tools.

## Architecture

```mermaid
flowchart LR
  RB["roles-plugin bridge entry"] -->|plugin_pi_message| RS["roles-plugin server entry"]
  RS -->|broadcastPluginMessage| RC["roles-plugin client entry<br/>(usePluginMessage)"]
  CORE["Core spawn / default-model-apply"] -->|reads RoleMap type| CFG["providers.json"]
```

### Key Decisions

1. **Plugin-owned bridge contribution**: Move `role-manager.ts` and the `roles:*` dispatch handlers into `packages/roles-plugin/src/bridge/` (registered via the manifest `bridge` entry).
2. **Core `@role` stays independent**: Replace `Pick<RoleConfig, "roles">` with a dedicated `export type RoleMap = RoleConfig["roles"]` helper in `role-schema.ts` so `default-model-apply.ts`, `spawn-choice.ts`, and `pi-agent-settings.ts` never repeat the `"roles"` literal and continue functioning even if `roles-plugin` is disabled.
3. **Client store in plugin**: `roles_list` updates flow through `usePluginMessage` inside `roles-plugin`, and `useRolePick.ts` resolves i18n via the plugin catalog or generic core fallback strings.

## Migration & Rollback

- Keep `/api/roles` REST contract and `providers.json` unchanged.
- Rollback restores `role-manager.ts` and `roles_list` handling in core.
