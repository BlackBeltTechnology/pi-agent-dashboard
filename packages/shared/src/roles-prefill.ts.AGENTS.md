# roles-prefill.ts — index

Mailbox for `applyRolePreset`: `publishRolesPrefill(roles)` parks on `globalThis` + fires `ROLES_PREFILL_EVENT`; `takeRolesPrefill()` consumes. Roles editor stages it as UNSAVED pending picks. See change: add-welcome-tutorial.
