# DOX — packages/roles-plugin/src/bridge

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `role-handlers.ts` | `registerRoleEventHandlers(events)` — the six `roles:*` pi.events handlers (`get-all`/`set`/`remove`/`preset-load`/`preset-save`/`preset-delete`) over the shared role-config store, plus the `ROLES_*_CHANNEL` constants. Moved from the bridge extension `role-manager`. See change: decouple-roles-plugin-bridge-wiring. |
| `index.ts` | Roles plugin bridge entry. Registers the `roles:*` handlers, serves `role_set`/`role_preset_*`/`role_remove`/`request_roles` through the shared bridge inbound registry (mutation success → `dashboard:plugin-message` `roles_list`), pushes the initial `roles_list` on `DASHBOARD_SESSION_READY_CHANNEL`, marks `/roles` dashboard-native. See change: decouple-roles-plugin-bridge-wiring. On `before_agent_start`, only when `selectedTools` includes `Agent`, probes `roles:get-all` and appends one `toolGuidelines.Agent` bullet (only when ≥1 assigned role): prefer `model:"@role"`, call `list_roles` to discover usable roles; lists no roles (no cap). See change: roles-discovery-via-list-roles. Exports `buildRoleGuideline`, `ROLES_GET_ALL_CHANNEL`. Errors swallowed. See change: add-plugin-bridge-contributions. Answers shared `DELEGATION_GUIDANCE_CHANNEL` probe with the `list_roles` bullet; names no tool; subagents bridge attaches it (C7). See change: externalize-flows-and-subagents. |
