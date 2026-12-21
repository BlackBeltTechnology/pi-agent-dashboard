# model-resolver.ts — index

`resolveModel(model, {readRoles, defaultModel})`. `@role` → providers.json#roles; bare id passthrough; unresolved → defaultModel + error. `readRolesFromDisk`. See change: add-automation-plugin. Change: `resolveModel` now delegates to shared `resolveModelRef` (honors `@role:level`, ref level > role level); `readRolesFromDisk` removed. See change: add-role-aware-model-refs.

P4: `resolveModel(model, {aliases?, defaultModel})` expands `@` refs through `resolveAliasRef` over the `model.aliases` facade (no providers.json read); no provider → error starts with `No alias provider answered "@x".`. See change: extract-roles-from-core (P4).
