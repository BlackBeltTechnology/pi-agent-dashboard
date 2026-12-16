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

## Resolved at apply (seams the plan assumed but core lacked)

Confirmed with the user before implementing (apply-phase finding: core had no server→bridge plugin-inbound seam, `roles:` is a reserved prefix `emitEventToSession` refuses, and core `@role` callers still import `lookupRole`).

- **Role-manager split.** Core `role-manager.ts` keeps `lookupRole` / `getModelRole` / `resolveNamingModel` / the deprecated `role:resolve-model` alias. Disk I/O + schema mutators move to `packages/shared/src/role-config-store.ts` (shared by core and the plugin bridge). The six `roles:*` handlers move to `roles-plugin/src/bridge/role-handlers.ts`.
- **Generic bridge seams** (`shared/src/dashboard-plugin/bridge-seams.ts`, all naming no plugin): `registerBridgeInboundHandler` (dispatch consults it for a type no core branch handled; throw contained), `DASHBOARD_SESSION_READY_CHANNEL` (emitted once the session registered), `registerDashboardNativeCommand` (the live set behind `DASHBOARD_NATIVE_COMMANDS`). Browser verbs `role_set` / `role_preset_*` / `role_remove` / `request_roles` keep their wire shape; the roles bridge entry serves them.
- **Push path.** Roles bridge → `dashboard:plugin-message` → `plugin_pi_message` → roles-plugin server `registerPiHandler("roles_list")` → global session-less frame via `broadcastToSubscribers`. The role watcher also broadcasts on a disk change (`update_roles`, hand edit).
- **Client.** `useRolesFeed` (plugin-local store fed by `usePluginMessage`, laid over plugin config) replaces core's `roles_list` / `models_list` config writes — a plugin may not write its own config from the client. It requests `request_roles` + `request_models` on mount; App no longer sends `request_roles`.
- **Kept boundary row.** `RESERVED_EVENT_PREFIXES` in `protocol.ts` still names `roles:` — it is the denylist that stops any plugin emitting a privileged `roles:*` listener; one `keep` row with that reason.
- **Two disk readers, one assumption.** The bridge push reads the pi host's role config; the server-side watcher broadcast reads the dashboard server host's. They are the same file on a local dashboard; on a remote-pi deployment a server-host change broadcasts the server's map (the read-only `GET /api/roles` already treats the server-host file as a role source). Both frames carry the same shape; the client treats the latest as current.
