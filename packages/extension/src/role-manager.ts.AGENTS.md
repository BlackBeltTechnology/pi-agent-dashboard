# role-manager.ts — index

Manages session model roles. Registers six `roles:*` handlers… → see `role-manager.ts.AGENTS.md` Sole WRITER of the role slice; the pure schema helpers (`DEFAULT_ROLE_NAMES`, `effectiveRoleNames`, `overlayRoles`, types) + the normalizer now live in shared `role-schema.ts` and are imported back — `loadRoleConfig` keeps the file read but delegates normalization to `parseRoleConfig`; re-exports the shared names for existing importers. See change: add-roles-read-api.

`lookupRole` delegates to shared `resolveModelRef`; output contract unchanged (`{literal}` verbatim, assignment `:level` included). See change: add-role-aware-model-refs.

`roles:set` takes optional `preset`: another stored preset is written alone (live roles + `activePreset` untouched; active read at write time), unknown fails, absent = today's live + active-mirror path. `roles:preset-save` takes optional `fromPreset` (copy that preset; unknown source or existing name fails). Old bridges ignore both. See change: settings-hotfix (D3).
