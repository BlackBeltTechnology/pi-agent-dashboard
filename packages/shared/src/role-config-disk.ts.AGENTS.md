# role-config-disk.ts — index

Node-only `readRoleConfigFromDisk(home?)` + `providersJsonPath`; total — missing/garbled `providers.json` → empty RoleConfig. Split from role-schema (client bundles that). See change: add-role-aware-model-refs.

Sibling `role-config-store.ts` (node `fs`, also not client-safe): the WRITE side of the same role slice, shared by the bridge extension (`@role` resolution, `update_roles`) and the roles plugin bridge (`roles:*` handlers). `loadRoleConfig` (total, re-read per call, via `parseRoleConfig`), `saveRoleConfig` (atomic tmp+rename, preserves unrelated keys), `overlayDefaultRoles`, `addRoleName`, `removeRoleFromSchema`. Moved from the bridge `role-manager`; behaviour unchanged. See change: decouple-roles-plugin-bridge-wiring.
