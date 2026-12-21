# __tests__/role-tools.golden.test.ts — index

Task 1.8 goldens: `list_roles` (hydrated/unhydrated) + `update_roles` every action × 5 configs — tool JSON, confirm text, providers.json bytes/parsed/mode (fixture file chmod 0644 = develop umask 022). Surface `role-tools`. See change: extract-roles-from-core.

P7: moved from core `extension/src/__tests__/role-model-tools.golden.test.ts`; driver = PLUGIN-registered tools (`pluginRoleTools`: real bridge `activate(pi)` + `session_start` registry). Same case ids; only divergence-4 ids differ from develop. See change: extract-roles-from-core (P7).
