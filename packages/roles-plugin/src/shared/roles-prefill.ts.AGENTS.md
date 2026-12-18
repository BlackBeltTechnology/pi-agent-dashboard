# roles-prefill.ts — index

Mailbox for `applyRolePreset`: `publishRolesPrefill(roles)` parks on `globalThis` + fires `ROLES_PREFILL_EVENT`; `takeRolesPrefill()` consumes. Roles editor stages it as UNSAVED pending picks. See change: add-welcome-tutorial.

P7: moved (`git mv`) from `packages/shared/src/` into the roles plugin with its test (`__tests__/roles-prefill.test.ts`). See change: extract-roles-from-core (P7, D8).
