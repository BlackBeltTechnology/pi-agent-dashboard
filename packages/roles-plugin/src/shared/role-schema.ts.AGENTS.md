# role-schema.ts — index

Pure, `node:fs`-free role-schema core shared by every role read surface (bridge `role-manager.ts`, roles-plugin `/api/roles` route, roles-plugin client). Exports `RoleConfig`/`RolePreset`, `DEFAULT_ROLE_NAMES`, `effectiveRoleNames(cfg)`, `overlayRoles(cfg)` (excludes a removed name even when assigned — an assignment never reintroduces it), `splitRef`/`joinRef` (last-colon model/level, first-slash provider, never throws), and the TOTAL `parseRoleConfig(raw)` (discards non-string/empty role values + structurally invalid preset entries, dedups preset names first-wins, coerces non-string `activePreset`→null). See change: add-roles-read-api.

Model-ref grammar + shared resolver (browser-safe): `THINKING_LEVELS` (off, minimal, low, medium, high, xhigh, max), `parseModelRef(value)` → `{kind:"direct",model,level?}` | `{kind:"role",role,level?}` | `{kind:"invalid",reason}` (a level is split only when canonical, so `vendor:free` stays direct; role name `^[A-Za-z0-9][A-Za-z0-9_-]*$`), `resolveModelRef(ref, cfg)` (pure; reads `cfg.roles` only — a preset load already materializes into `roles`; ref level > role-assignment level; unassigned/invalid → `unresolved` reason, never an empty model). Node-only disk reader is the separate `role-config-disk.ts`. See change: add-role-aware-model-refs.

`resolveDefaultModel(value, cfg)` → `{kind:"concrete",value}` | `{kind:"role",role,provider,id,level?}` | `{kind:"unresolved",role,reason}` (unknown / unassigned / no `provider/`). Thin wrapper over `resolveModelRef`. See change: default-model-follows-role.

Generic parts (`THINKING_LEVELS`, `ThinkingLevel`, `parseModelRef`, `splitRef`, `joinRef`, `RefParts`, `ParsedModelRef`) moved to `model-ref.ts`; re-exported here for existing importers. D8 importers repointed to `model-ref.js`. See change: extract-roles-from-core (task 2.1).

P7: moved (`git mv`) from `packages/shared/src/` into the roles plugin with its test (`__tests__/role-schema.test.ts`). See change: extract-roles-from-core (P7, D8).

Re-exports of the generic ref helpers (`parseModelRef`, `splitRef`, `joinRef`, `THINKING_LEVELS`, types) dropped — import `pi-dashboard-shared/model-ref.js`. `resolveModelRef` tests: `__tests__/resolve-model-ref.test.ts`.
