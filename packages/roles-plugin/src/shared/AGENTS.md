# DOX — packages/roles-plugin/src/shared

Files in this directory. One row per source file. Pure, Node-builtin-free modules shared by the bridge, server and client entries.

| File | Purpose |
|------|---------|
| `alias-resolver.ts` | The ONE `@` alias resolver behind all three seams. COPY of core `lookupRole` + the `provider-register.ts` `@` fallback (today's texts verbatim; parity-pinned until P7): `lookupRoleAlias(ref, roles)` (bare ref; canonical-level ref of an assigned role throws like the original), `expandRoleAlias(ref, roles)` → `AliasExpansion` (`literal` or `error` + `reason` + `available.roles`), `roleAliasDefaultRefs(purpose, roles)` (`naming` → `@naming,@fast`; `brief` → `@fast`; `completion-test` → assigned roles, `@fast` first), `ROLE_ALIAS_PREFIX`, `RoleMap`. See change: extract-roles-from-core (3.1). |
| `role-routes.ts` | Route path consts shared by server + client: `ROLES_API`, `ROLES_BATCH_ROUTE`, `ROLES_PRESET_ROUTE`, `ROLES_REMOVE_ROUTE`, `ROLES_FEED_ROUTE` (`/api/plugins/roles/…`). See change: extract-roles-from-core (P6). |
