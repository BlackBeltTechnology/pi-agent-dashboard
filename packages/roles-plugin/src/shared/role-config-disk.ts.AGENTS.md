# role-config-disk.ts — index

Node-only `readRoleConfigFromDisk(home?)` + `providersJsonPath`; total — missing/garbled `providers.json` → empty RoleConfig. Split from role-schema (client bundles that). See change: add-role-aware-model-refs.

Sibling `role-config-store.ts` (node `fs`, also not client-safe): the WRITE side of the same role slice, shared by the bridge extension (`@role` resolution, `update_roles`) and the roles plugin bridge (`roles:*` handlers). `loadRoleConfig` (total, re-read per call, via `parseRoleConfig`), `saveRoleConfig` (atomic tmp+rename, preserves unrelated keys), `overlayDefaultRoles`, `addRoleName`, `removeRoleFromSchema`. Moved from the bridge `role-manager`; behaviour unchanged. See change: decouple-roles-plugin-bridge-wiring.

Hardened in place (P6, divergence 4): `saveRoleConfig` THROWS `CORRUPT_PROVIDERS_WRITE_ERROR` (no path, no content) on an unreadable / invalid-JSON / non-object file (file untouched, path+reason logged); write = tmp `open(…, "w", 0o600)`+fchmod → fsync → rename → fsync(dir) → live file 0600; bytes unchanged otherwise (no trailing newline). Read path stays total; parse log = path + reason class only. `applyRoleSlice(full, cfg)` export = the slice placement (shared with the roles plugin REST routes). See change: extract-roles-from-core.

P7: moved (`git mv`) from `packages/shared/src/` into the roles plugin with its test (`__tests__/role-config-disk.test.ts`). See change: extract-roles-from-core (P7, D8).
